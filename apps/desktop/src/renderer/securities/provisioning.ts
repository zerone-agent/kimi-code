import { FS_ALREADY_EXISTS_CODE, isDaemonApiError, type AppSession, type AppWorkspace, type KimiWebApi } from '@moonshot-ai/app-core/api';
import { attachmentDraftStorageKey, draftAttachmentsStorageKey, draftSnapshotStorageKey, draftStorageKey, isWindowsPath, resolveLocalPath, workspaceRootKey } from '@moonshot-ai/app-core/lib';
import type { Role } from './state';

export const provisionKey = 'kimi-securities-workbench-provision-v1';

export function workbenchRootKey(root: string): string {
  return isWindowsPath(root) ? workspaceRootKey(root) : root;
}

export interface PendingProvision {
  id: string;
  role: Role;
  blank?: boolean;
  name: string;
  stage: 'directory' | 'project' | 'session' | 'session-pending' | 'ready';
  root?: string;
  workspaceId?: string;
  advisorProjectReady?: boolean;
  sessionId?: string;
  legacyDeskId?: string;
  legacySessionId?: string;
}

export interface ProvisionPort {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  api: Pick<KimiWebApi, 'getFsHome' | 'mkdirFs' | 'addWorkspace' | 'createSession' | 'listSessions' | 'getSession'>;
  onWorkspace: (workspace: AppWorkspace) => void;
  onSession: (session: AppSession) => void;
}

export function readPendingProvision(storage: ProvisionPort['storage']): PendingProvision | null {
  const value = storage.getItem(provisionKey);
  if (!value) return null;
  const record = JSON.parse(value) as PendingProvision;
  if (!record.id || !record.name || !record.role || !record.stage) throw new Error('工作台创建记录无效，请先检查浏览器存储，原记录已保留。');
  return record;
}

function persist(storage: ProvisionPort['storage'], record: PendingProvision): void {
  storage.setItem(provisionKey, JSON.stringify(record));
}

async function ensureDirectory(api: ProvisionPort['api'], path: string): Promise<void> {
  try {
    await api.mkdirFs(path);
  } catch (error) {
    if (!isDaemonApiError(error) || error.code !== FS_ALREADY_EXISTS_CODE) throw error;
  }
}

export async function provisionWorkbench(port: ProvisionPort, input: { id: string; role: Role; name: string; blank?: boolean; legacyDeskId?: string; legacySessionId?: string }): Promise<PendingProvision> {
  let record = readPendingProvision(port.storage);
  if (!record) {
    record = { ...input, stage: 'directory' };
    persist(port.storage, record);
  } else if (record.id !== input.id) {
    throw new Error('存在尚未完成的工作台创建，请先恢复原操作。');
  }
  if (record.stage === 'directory') {
    const { home } = await port.api.getFsHome();
    if (!home) throw new Error('无法获取服务器用户主目录。');
    const base = resolveLocalPath(home, 'Kimi证券工作台');
    const root = resolveLocalPath(base, record.id);
    record.root = root;
    persist(port.storage, record);
    await ensureDirectory(port.api, base);
    await ensureDirectory(port.api, root);
    record.stage = 'project';
    persist(port.storage, record);
  }
  if (record.stage === 'project') {
    if (!record.root) throw new Error('工作台创建记录缺少目录。');
    const workspace = await port.api.addWorkspace({ root: record.root, name: record.name, idempotencyKey: record.id, securitiesWorkbenchRole: record.role });
    if (workbenchRootKey(workspace.root) !== workbenchRootKey(record.root)) throw new Error('创建的项目目录与预期不一致，已保留项目供检查。');
    record.root = workspace.root;
    record.workspaceId = workspace.id;
    record.advisorProjectReady = workspace.securitiesWorkbenchRole === 'advisor';
    port.onWorkspace(workspace);
    record.stage = 'session';
    persist(port.storage, record);
  }
  if (record.stage === 'session') {
    if (!record.workspaceId || !record.root) throw new Error('工作台创建记录缺少项目。');
    record.stage = 'session-pending';
    persist(port.storage, record);
    const session = await port.api.createSession({ workspaceId: record.workspaceId, cwd: record.root, metadata: { workbench_creation_id: record.id, securities_workbench: { version: 1, role: record.role, ...(record.blank ? { blank: true } : {}) } } });
    if (session.workspaceId !== record.workspaceId) throw new Error('新会话项目与工作台不一致，已保留会话供检查。');
    record.sessionId = session.id;
    port.onSession(session);
    record.stage = 'ready';
    persist(port.storage, record);
  } else if (record.stage === 'session-pending') {
    if (!record.workspaceId) throw new Error('工作台创建记录缺少项目。');
    const page = await port.api.listSessions({ workspaceId: record.workspaceId, archived: 'all' });
    const matches = page.items.filter((session) => session.workspaceId === record!.workspaceId && (session.workbenchCreationId === record!.id || session.title === `工作台初始对话 ${record!.id}`));
    if (page.nextPageToken || matches.length !== 1) throw new Error('初始会话创建结果尚不明确，请保留记录并检查项目会话，暂不重复创建。');
    const session = matches[0]!;
    record.sessionId = session.id;
    port.onSession(session);
    record.stage = 'ready';
    persist(port.storage, record);
  } else if (record.stage === 'ready' && record.sessionId) {
    const session = await port.api.getSession(record.sessionId);
    if (session.workspaceId !== record.workspaceId) throw new Error('已创建会话的项目与工作台不一致。');
    port.onSession(session);
  }
  return record;
}

export async function resolveLegacyWorkbench(
  api: Pick<KimiWebApi, 'getSession' | 'listWorkspaces'>,
  sessionIds: string[],
): Promise<AppWorkspace> {
  if (!sessionIds.length) throw new Error('旧工作台尚未关联项目，原草稿已保留，请先完成工作台项目绑定。');
  const originals = await Promise.all(sessionIds.map((id) => api.getSession(id)));
  const workspaceIds = new Set(originals.map((item) => item.workspaceId));
  if (workspaceIds.size !== 1 || !originals[0]?.workspaceId) throw new Error('旧工作台会话属于不同项目或项目不可确定，原会话和草稿已保留，请先核对。');
  const available = await api.listWorkspaces();
  const workspace = available.find((item) => item.id === originals[0]?.workspaceId);
  if (!workspace) throw new Error('旧工作台所属项目不可用，原会话和草稿已保留。');
  return workspace;
}

export function copyWorkbenchDraft(storage: Pick<Storage, 'getItem' | 'setItem'>, localSessionId: string, kimiSessionId: string, legacyText = ''): void {
  const source = `securities:${localSessionId}`;
  for (const key of [draftStorageKey, attachmentDraftStorageKey, draftAttachmentsStorageKey, draftSnapshotStorageKey]) {
    const original = storage.getItem(key(source));
    if (original === null) continue;
    const target = storage.getItem(key(kimiSessionId));
    if (target !== null && target !== original) throw new Error('新会话已有不同的输入缓存，原草稿已保留，请先核对。');
    if (target === null) storage.setItem(key(kimiSessionId), original);
  }
  if (legacyText && storage.getItem(draftStorageKey(source)) === null && storage.getItem(draftSnapshotStorageKey(source)) === null && storage.getItem(draftStorageKey(kimiSessionId)) === null && storage.getItem(draftSnapshotStorageKey(kimiSessionId)) === null) {
    storage.setItem(draftStorageKey(kimiSessionId), legacyText);
  }
}
