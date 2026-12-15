import { ref, watch, type Ref } from 'vue';
import { z } from 'zod';
import type { AppSession, AppWorkspace, KimiWebApi } from '@moonshot-ai/app-core/api';
import { resolveLocalPath } from '@moonshot-ai/app-core/lib';
import { workbenchRootKey } from './provisioning';
import { makeId, makeSession, normalizeWorkbenchNames, openSession, securities, setWorkbenchArchived, type Desk, type Role } from './state';

const sessionOptions = z.object({
  customer: z.string(),
  name: z.string(),
  archived: z.boolean(),
  isGeneralHome: z.boolean().optional(),
  workbenchAuthoring: z.boolean().optional(),
  runtimeWorkbenchId: z.string().optional(),
});
const profileSchema = z.object({
  version: z.literal(1),
  role: z.enum(['research', 'advisor', 'banking', 'sales']),
  name: z.string().trim().min(1).optional(),
  heatmap: z.boolean().optional(),
  archived: z.boolean().optional(),
  blank: z.boolean().optional(),
  defaultAt: z.number().nonnegative().optional(),
  sessions: z.record(z.string(), sessionOptions).optional(),
});

type Profile = z.infer<typeof profileSchema>;
export interface WorkbenchBinding {
  workspaceId: string;
  creationId: string;
  anchorId: string;
  pending?: Profile;
}

type CatalogApi = Pick<KimiWebApi, 'getFsHome' | 'listWorkspaces' | 'listSessions' | 'getSession' | 'updateSession' | 'migrateAdvisorWorkbench'>;

const legacyRoles = new Map<string, Role>([
  ['证券分析师工作台', 'research'],
  ['投资顾问工作台', 'advisor'],
  ['投行项目经理工作台', 'banking'],
  ['投行项目人员工作台', 'banking'],
  ['机构销售工作台', 'sales'],
]);

function readProfile(session: AppSession): Profile | undefined {
  const value = session.metadata?.securities_workbench;
  if (value === undefined) return undefined;
  const result = profileSchema.safeParse(value);
  if (!result.success) throw new Error('工作台配置版本或内容异常，已保留原数据。');
  return result.data;
}

function mergeProfile(current: Profile | undefined, changes: Profile): Profile {
  const profile = { ...current, ...changes };
  if (changes.sessions) profile.sessions = { ...current?.sessions, ...changes.sessions };
  return profile;
}

async function saveProfile(api: CatalogApi, binding: WorkbenchBinding, changes: Profile): Promise<Profile> {
  const anchor = await api.getSession(binding.anchorId);
  if (anchor.workspaceId !== binding.workspaceId || anchor.workbenchCreationId !== binding.creationId) {
    throw new Error('工作台与初始会话的绑定已变化，请刷新核对。');
  }
  const current = readProfile(anchor);
  if (current && current.role !== changes.role) throw new Error('工作台岗位已变化，请刷新核对。');
  const profile = mergeProfile(current, changes);
  const result = await api.updateSession(anchor.id, {
    metadata: { ...anchor.metadata, securities_workbench: profile },
  });
  const saved = readProfile(result.session);
  if (!saved || saved.role !== changes.role || result.session.workbenchCreationId !== binding.creationId) {
    throw new Error('服务器未确认工作台配置，请刷新重试。');
  }
  return saved;
}

async function projectSessions(api: CatalogApi, workspaceId: string): Promise<AppSession[]> {
  const sessions: AppSession[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api.listSessions({ workspaceId, localOnly: true, archived: 'all', pageToken });
    sessions.push(...page.items.filter(item => item.workspaceId === workspaceId && !item.parentSessionId && !item.hostId));
    if (page.hasMore && (!page.nextPageToken || page.nextPageToken === pageToken)) {
      throw new Error('工作台会话列表不完整，请刷新重试。');
    }
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken);
  return sessions;
}

interface RestoredProject {
  workspace: AppWorkspace;
  binding: WorkbenchBinding;
  sessions: AppSession[];
  profile: Profile;
  migrationError?: string;
}

async function readProject(api: CatalogApi, workspace: AppWorkspace, base: string): Promise<RestoredProject | undefined> {
  const sessions = await projectSessions(api, workspace.id);
  const rootKey = workbenchRootKey(workspace.root);
  const anchors = sessions.filter(item => item.workbenchCreationId &&
    !/[\\/]/.test(item.workbenchCreationId) &&
    workbenchRootKey(resolveLocalPath(base, item.workbenchCreationId)) === rootKey);
  const anchor = anchors[0];
  if (anchors.length !== 1 || !anchor?.workbenchCreationId) return;
  const binding = { workspaceId: workspace.id, creationId: anchor.workbenchCreationId, anchorId: anchor.id };
  let profile = readProfile(anchor);
  const existing = securities.desks.find(desk => desk.workspaceId === workspace.id && desk.workspaceRoot && workbenchRootKey(desk.workspaceRoot) === rootKey &&
    desk.sessions.some(item => item.kimiSessionId === anchor.id));
  const pending = existing?.binding?.pending;
  if (pending && existing.binding?.anchorId === anchor.id) {
    profile = await saveProfile(api, binding, profileSchema.parse(pending));
  } else if (!profile) {
    const role = existing?.role ?? legacyRoles.get(workspace.name);
    if (!role) return;
    profile = { version: 1, role };
    if (existing) {
      profile.name = existing.name;
      profile.heatmap = existing.heatmap;
      profile.sessions = sessionSettings(existing);
      if (existing.id === securities.defaultDeskId) profile.defaultAt = Date.now();
    }
    profile = await saveProfile(api, binding, profile);
  }
  if (profile.role === 'advisor' && workspace.securitiesWorkbenchRole === undefined && !profile.blank) {
    try {
      const migrated = await api.migrateAdvisorWorkbench(workspace.id, anchor.id);
      if (migrated.securitiesWorkbenchRole !== 'advisor' || migrated.id !== binding.workspaceId) {
        throw new Error('服务器未确认投顾工作台迁移。');
      }
      workspace = migrated;
    } catch {
      return { workspace, binding, sessions, profile, migrationError: '投顾工作台迁移未完成，已保留原工作台，请刷新重试。' };
    }
  }
  return { workspace, binding, sessions, profile };
}

function restoreProject({ workspace, binding, sessions, profile }: RestoredProject): Desk {
  let desk = securities.desks.find(item => item.workspaceId === workspace.id);
  if (desk?.workspaceRoot && workbenchRootKey(desk.workspaceRoot) !== workbenchRootKey(workspace.root)) throw new Error('工作台目录不匹配。');
  if (!desk) {
    desk = {
      id: makeId(), workspaceId: workspace.id, workspaceRoot: workspace.root,
      name: workspace.name, role: profile.role, heatmap: true, sessions: [], shared: [],
    };
    securities.desks.push(desk);
    securities.expanded.push(desk.id);
  }
  desk.workspaceRoot = workspace.root;
  desk.binding = binding;
  desk.advisorProjectReady = workspace.securitiesWorkbenchRole === 'advisor';
  desk.name = profile.name ?? desk.name;
  if (profile.archived !== undefined) setWorkbenchArchived(desk, profile.archived);
  if (profile.blank !== undefined) desk.blank = profile.blank;
  desk.role = profile.role;
  desk.heatmap = profile.heatmap ?? desk.heatmap;
  for (const remote of sessions) {
    const settings = profile.sessions?.[remote.id];
    let local = desk.sessions.find(item => item.kimiSessionId === remote.id);
    if (!local) {
      if (remote.id !== binding.anchorId && !settings) continue;
      local = makeSession(desk, settings?.customer ?? '');
      if (desk.role === 'advisor') local.isGeneralHome = remote.id === binding.anchorId;
      local.kimiSessionId = remote.id;
      local.updated = Date.parse(remote.updatedAt) || Date.now();
      desk.sessions.push(local);
    }
    if (settings) {
      local.name = settings.name;
      local.customer = settings.customer;
      local.archived = settings.archived;
      local.isGeneralHome = settings.isGeneralHome;
      local.workbenchAuthoring = settings.workbenchAuthoring ?? local.workbenchAuthoring;
      local.runtimeWorkbenchId = settings.runtimeWorkbenchId ?? local.runtimeWorkbenchId;
    }
    if (remote.archived) local.archived = true;
  }
  return desk;
}

function sessionSettings(desk: Desk): NonNullable<Profile['sessions']> {
  const settings: NonNullable<Profile['sessions']> = {};
  for (const item of desk.sessions) {
    if (item.kimiSessionId) {
      settings[item.kimiSessionId] = {
        customer: item.customer, name: item.name, archived: item.archived, isGeneralHome: item.isGeneralHome,
        workbenchAuthoring: item.workbenchAuthoring, runtimeWorkbenchId: item.runtimeWorkbenchId,
      };
    }
  }
  return settings;
}

export async function restoreWorkbenches(
  api: CatalogApi,
  current: () => boolean,
  warn: (message: string) => void,
  canOpenDefault: () => boolean = () => true,
): Promise<void> {
  const [{ home }, projects] = await Promise.all([api.getFsHome(), api.listWorkspaces()]);
  if (!current()) return;
  if (!home) throw new Error('无法获取工作台目录。');
  const base = resolveLocalPath(home, 'Kimi证券工作台');
  const prefix = workbenchRootKey(base) + '/';
  const workspaces = projects.filter(item => !item.hostId && item.kind === 'managed' && workbenchRootKey(item.root).startsWith(prefix));
  const results = await Promise.allSettled(workspaces.map(item => readProject(api, item, base)));
  if (!current()) return;
  let preferred: Desk | undefined;
  let newest = 0;
  for (const result of results) {
    if (result.status === 'rejected') {
      warn('有工作台配置读取或保存失败，请刷新重试。');
      continue;
    }
    if (!result.value) continue;
    const desk = restoreProject(result.value);
    if (result.value.migrationError) warn(result.value.migrationError);
    const timestamp = result.value.profile.defaultAt ?? 0;
    if (!desk.archived && timestamp > newest) {
      preferred = desk;
      newest = timestamp;
    }
  }
  normalizeWorkbenchNames(securities.desks);
  if (preferred) {
    securities.defaultDeskId = preferred.id;
    if (!securities.active && !securities.sessionId && window.location.pathname === '/' && canOpenDefault()) {
      const session = preferred.sessions.filter(item => !item.archived && !item.workbenchAuthoring).toSorted((a, b) => b.updated - a.updated)[0];
      if (session) openSession(preferred, session);
    }
  }
}

function settingsSnapshot() {
  return securities.desks.flatMap(desk => desk.binding ? [{
    binding: desk.binding, role: desk.role, name: desk.name, heatmap: desk.heatmap,
    archived: Boolean(desk.archived), isDefault: securities.defaultDeskId === desk.id, sessions: sessionSettings(desk),
  }] : []);
}

export function useWorkbenchPersistence(
  api: CatalogApi,
  connected: Ref<boolean>,
  warn: (message: string) => void,
  canOpenDefault?: () => boolean,
): Ref<boolean> {
  const catalogReady = ref(false);
  let restoring = false;
  let writes = Promise.resolve();
  watch(connected, async (ready, _, onCleanup) => {
    if (!ready) { catalogReady.value = false; return; }
    let current = true;
    onCleanup(() => { current = false; });
    restoring = true;
    try {
      await writes;
      let incomplete = false;
      await restoreWorkbenches(api, () => current, message => {
        incomplete = true;
        warn(message);
      }, canOpenDefault);
      if (current) catalogReady.value = !incomplete;
    } catch {
      warn('工作台列表恢复失败，已保留本机记录，请刷新重试。');
    } finally {
      if (current) restoring = false;
    }
  }, { immediate: true });

  watch(settingsSnapshot, (next, previous) => {
    if (restoring) return;
    for (const item of next) {
      const prior = previous.find(row => row.binding.anchorId === item.binding.anchorId);
      if (!prior) continue;
      const changes: Profile = { version: 1, role: item.role };
      if (item.name !== prior.name) changes.name = item.name;
      if (item.archived !== prior.archived) changes.archived = item.archived;
      if (item.heatmap !== prior.heatmap) changes.heatmap = item.heatmap;
      if (item.isDefault && !prior.isDefault) changes.defaultAt = Date.now();
      const sessions = Object.entries(item.sessions).filter(([id, value]) =>
        JSON.stringify(value) !== JSON.stringify(prior.sessions[id]));
      if (sessions.length) changes.sessions = Object.fromEntries(sessions);
      if (!changes.name && changes.archived === undefined && changes.heatmap === undefined && !changes.defaultAt && !changes.sessions) continue;
      const binding = item.binding;
      binding.pending = mergeProfile(binding.pending, changes);
      writes = writes.then(async () => {
        const pending = binding.pending;
        if (!pending || !connected.value) return;
        await saveProfile(api, binding, pending);
        if (binding.pending === pending) delete binding.pending;
      }).catch(() => {
        warn('工作台设置已暂存，重新连接或刷新后将重试同步。');
      });
    }
  });
  return catalogReady;
}
