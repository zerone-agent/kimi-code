import { reactive, ref, watch, type InjectionKey, type Ref } from 'vue';
import type { AppAdvisorTaskBinding } from '@moonshot-ai/app-core/api';
import type { WorkbenchBinding } from './persistence';
import { v4 as randomUUID } from 'uuid';
import { readSessionIdFromLocation, stripRcDevicePrefix, safeRemove } from '@moonshot-ai/app-core/lib';

export type Role = 'research' | 'advisor' | 'banking' | 'sales';
export const roleNames: Record<Role, string> = { research: '证券分析师', advisor: '投资顾问', banking: '投行项目人员', sales: '机构销售' };
export type Tab = `custom:${string}` | 'industry' | 'market' | 'customers' | 'followups' | 'custom-workbench' | 'advisor-todos' | 'project' | 'reports' | 'shared' | 'evidence' | 'artifacts';
export type DemoMode = 'normal' | 'failure' | 'partial' | 'question';
export interface Material {
  id: string;
  name: string;
  version: string;
  kind: '公告' | '行情' | '纪要' | '文件' | '稿件';
  provenance?: 'demo' | 'user' | 'model' | 'market';
  content: string;
  customer?: string;
  security?: string;
  artifactId?: string;
  quotedDraftId?: string;
  localDraft?: boolean;
  revision?: number;
  paragraph?: number;
  paragraphText?: string;
  selectionStart?: number;
  selectionEnd?: number;
  originSessionId?: string;
  originMessageId?: string;
  sources?: Material[];
}
export interface Suggestion {
  draftId?: string;
  original: string;
  replacement: string;
  paragraph: number;
}
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  materials: Material[];
  attachments?: string[];
  skills?: string[];
  artifact?: string;
  draftId?: string;
  artifacts?: { name: string; draftId: string }[];
  suggestion?: Suggestion;
  continuation?: Material[];
  question?: string;
  retry?: QueuedPrompt;
  demoProgress?: 'completed' | 'failed' | 'waiting' | 'stopped';
}
export interface Draft {
  id: string;
  sourceKind?: 'model';
  name: string;
  content: string;
  created: number;
  originMessageId?: string;
  originSessionId?: string;
  draftOrigin?: string;
  draftBase?: number;
  savedRevision?: number;
  editorPosition?: { start: number; end: number; scroll: number; panel: number };
  fromShared?: boolean;
  sources?: Material[];
}
export interface QueuedPrompt {
  id: string;
  text: string;
  materials: Material[];
  attachments: string[];
  skills: string[];
  mode: DemoMode;
}
export interface WorkbenchView {
  source: Material | null;
  returnTab: Tab;
  announcement: string;
  announcementSource?: Material | null;
  panelHidden: boolean;
  stock: string;
  date: string;
  period: string;
  compare: boolean;
  compareFirst: string;
  compareSecond: string;
  compareThird?: string;
  compareStart: string;
  compareEnd: string;
  position: number;
  announcementScroll: number;
  artifactSearch: string;
}
export interface Session {
  id: string;
  kimiSessionId?: string;
  name: string;
  customer: string;
  isGeneralHome?: boolean;
  advisorDraftTask?: AppAdvisorTaskBinding;
  input: string;
  materials: Material[];
  materialCatalog?: Material[];
  attachments: string[];
  skills: string[];
  messages: Message[];
  draft: string;
  drafts: Draft[];
  activeDraftId?: string;
  artifactMode?: 'list' | 'edit';
  artifactListScroll?: number;
  evidencePage?: number;
  artifactPage?: number;
  workbenchAuthoring?: boolean;
  layoutRevision?: number;
  runtimeWorkbenchId?: string;
  tab: Tab;
  archived: boolean;
  updated: number;
  status: 'idle' | 'loading' | 'failed' | 'waiting';
  demoMode: DemoMode;
  activeSkills?: string[];
  error?: string;
  draftOrigin?: string;
  draftBase?: number;
  undoDraft?: string;
  undoDraftId?: string;
  queue: QueuedPrompt[];
  queuePaused: boolean;
  view?: WorkbenchView;
}
export interface Desk {
  advisorProjectReady?: boolean;
  customWorkbenchSource?: { project_id: string; revision: number };
  blank?: boolean;
  archived?: boolean;
  binding?: WorkbenchBinding;
  id: string;
  role: Role;
  name: string;
  workspaceId?: string;
  workspaceRoot?: string;
  sessions: Session[];
  shared: Material[];
  heatmap: boolean;
}
interface WorkbenchState {
  active: boolean;
  builder?: boolean;
  selecting: boolean;
  deskId: string;
  sessionId: string;
  desks: Desk[];
  expanded: string[];
  defaultDeskId?: string;
}

const storageKey = 'kimi-securities-workbench-demo-v1';
const tabStateKey = 'kimi-securities-workbench-tab-v1';
export const storageError = ref('');
function availableWorkbenchName(name: string, used: ReadonlySet<string>): string {
  if (!used.has(name)) return name;
  const base = name.replace(/(?:（\d+）|\(\d+\))$/, '').trimEnd();
  let number = 2;
  while (used.has(`${base}（${number}）`)) number++;
  return `${base}（${number}）`;
}

export function normalizeWorkbenchNames(desks: Desk[]): void {
  const reserved = new Set(desks.map(desk => desk.name.trim()));
  const seen = new Set<string>();
  for (const desk of desks) {
    const name = desk.name.trim();
    desk.name = seen.has(name) ? availableWorkbenchName(name, reserved) : name;
    seen.add(desk.name);
    reserved.add(desk.name);
  }
}

export function preferredWorkbench(desks: readonly Desk[], defaultId?: string): Desk | undefined {
  const available = desks.filter(desk => !desk.archived && desk.workspaceId);
  return available.find(desk => desk.id === defaultId) ?? available.find(desk => desk.blank) ?? available[0];
}

export function nextWorkbenchName(name: string): string {
  return availableWorkbenchName(name.trim(), new Set(securities.desks.map(desk => desk.name)));
}

export function isWorkbenchNameTaken(name: string, deskId: string): boolean {
  return securities.desks.some(desk => desk.id !== deskId && desk.name === name.trim());
}

function load(): WorkbenchState {
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      const restored = JSON.parse(stored) as WorkbenchState;
      normalizeWorkbenchNames(restored.desks);
      for (const desk of restored.desks) {
        if (desk.role === 'advisor' && !desk.sessions.some((session) => session.isGeneralHome)) {
          const original = desk.sessions
            .filter((session) => !session.customer && session.name === '通用会话')
            .at(-1);
          if (original) original.isGeneralHome = true;
        }
        for (const session of desk.sessions) {
          if (session.status === 'loading') {
            session.status = 'idle';
            session.queuePaused = true;
          }
          session.queue ??= [];
          session.queuePaused ??= false;
          session.drafts ??= [];
          session.demoMode ??= 'normal';
        }
      }
      try {
        const tab = JSON.parse(sessionStorage.getItem(tabStateKey) ?? 'null') as Pick<WorkbenchState, 'active' | 'selecting' | 'deskId' | 'sessionId' | 'builder'> | null;
        const desk = restored.desks.find((item) => item.id === tab?.deskId && !item.archived);
        const session = desk?.sessions.find((item) => item.id === tab?.sessionId);
        const pathname = stripRcDevicePrefix(window.location.pathname);
        const routeSessionId = readSessionIdFromLocation({ pathname });
        const matchesRoute = session?.kimiSessionId ? routeSessionId === session.kimiSessionId : pathname === '/';
        if (tab?.active && ((tab.selecting && pathname === '/') || (session && matchesRoute))) {
          return { ...restored, ...tab, builder: tab.builder ?? session?.workbenchAuthoring ?? false };
        }
      } catch {
      }
      const pathname = stripRcDevicePrefix(window.location.pathname);
      let hasTabState = false;
      try { hasTabState = sessionStorage.getItem(tabStateKey) !== null; } catch { hasTabState = true; }
      const defaultDesk = restored.desks.find((desk) => desk.id === restored.defaultDeskId && !desk.archived);
      const defaultSession = defaultDesk?.sessions.filter((session) => !session.archived && !session.workbenchAuthoring).toSorted((a, b) => b.updated - a.updated)[0];
      if (!hasTabState && pathname === '/' && defaultDesk && defaultSession) {
        return { ...restored, active: true, selecting: false, builder: false, deskId: defaultDesk.id, sessionId: defaultSession.id };
      }
      return { ...restored, active: false, selecting: false, builder: false };
    }
  } catch {
    safeRemove(storageKey);
    storageError.value = '无法读取已保存的工作台，请检查浏览器存储设置。';
  }
  return {
    active: false,
    selecting: false,
    deskId: '',
    sessionId: '',
    desks: [],
    expanded: [],
  };
}
export const securities = reactive(load());
watch(securities, (value) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
    storageError.value = '';
  } catch {
    storageError.value = '工作台改动尚未保存，仅保留在当前页面，刷新后会丢失。请检查浏览器存储空间或设置。';
  }
}, {
  deep: true,
});
watch(
  () => [securities.active, securities.selecting, securities.deskId, securities.sessionId, securities.builder] as const,
  ([active, selecting, deskId, sessionId, builder]) => {
    try {
      sessionStorage.setItem(tabStateKey, JSON.stringify({ active, selecting, deskId, sessionId, builder }));
    } catch {
    }
  },
  { flush: 'sync', immediate: securities.active },
);
export function clearUnboundWorkbenchSessions(): void {
  securities.desks = securities.desks
    .map((desk) => ({ ...desk, sessions: desk.sessions.filter((session) => Boolean(session.kimiSessionId)) }))
    .filter((desk) => desk.sessions.length > 0);
  securities.expanded = securities.expanded.filter((id) => securities.desks.some((desk) => desk.id === id));
  if (!activeSession()) {
    securities.active = false;
    securities.selecting = false;
    securities.builder = false;
    securities.deskId = '';
    securities.sessionId = '';
  }
}
export function makeId(): string {
  return randomUUID();
}
export function setWorkbenchArchived(desk: Desk, archived: boolean): void {
  desk.archived = archived;
  if (archived && securities.deskId === desk.id) {
    securities.deskId = '';
    securities.sessionId = '';
    securities.selecting = securities.active;
  }
}
export const WorkbenchModeKey: InjectionKey<Readonly<Ref<((edit: boolean) => boolean) | null>>> = Symbol('WorkbenchMode');

export function activeDesk(): Desk | undefined {
  return securities.desks.find((desk) => desk.id === securities.deskId && !desk.archived);
}
export function activeSession(): Session | undefined {
  return activeDesk()?.sessions.find((session) => session.id === securities.sessionId);
}
export function restoreWorkbenchConversation(kimiSessionId: string): void {
  if (securities.active) return;
  const desk = securities.desks.find(item => !item.archived && item.sessions.some(session => !session.archived && session.kimiSessionId === kimiSessionId));
  const session = desk?.sessions.find(item => !item.archived && item.kimiSessionId === kimiSessionId);
  if (desk && session) openSession(desk, session);
}

export function findWorkbenchSession(kimiSessionId: string): Session | undefined {
  return securities.desks.flatMap((desk) => desk.sessions).find((session) => session.kimiSessionId === kimiSessionId);
}
export function bindKimiSession(session: Session, kimiSessionId: string): boolean {
  const target = securities.desks.flatMap((desk) => desk.sessions).find((item) => item.id === session.id);
  if (!target || !kimiSessionId || (target.kimiSessionId && target.kimiSessionId !== kimiSessionId)) return false;
  const existing = findWorkbenchSession(kimiSessionId);
  if (existing && existing.id !== target.id) return false;
  target.kimiSessionId = kimiSessionId;
  return true;
}
export function makeSession(desk: Desk, customer = ''): Session {
  const isGeneralHome =
    desk.role === 'advisor' && !customer && !desk.sessions.some((item) => item.isGeneralHome);
  const session: Session = {
    id: makeId(),
    name: customer ? `${customer}的会话` : isGeneralHome ? '通用会话' : '新对话',
    customer,
    ...(isGeneralHome ? { isGeneralHome: true } : {}),
    input: '',
    materials: [],
    attachments: [],
    skills: [],
    messages: [],
    draft: '',
    drafts: [],
    tab: desk.role === 'research' ? 'industry' : desk.role === 'advisor' ? (desk.advisorProjectReady ? 'followups' : 'customers') : desk.role === 'banking' ? 'project' : 'reports',
    archived: false,
    updated: Date.now(),
    status: 'idle',
    demoMode: 'normal',
    queue: [],
    queuePaused: false,
  };
  return session;
}
export function newSession(desk: Desk, customer = ''): Session {
  const session = makeSession(desk, customer);
  desk.sessions.unshift(session);
  openSession(desk, session);
  return session;
}
export function workbenchSessionTitle(session: Session, title?: string): string {
  if (session.name !== '新对话' || !title) return session.name;
  const skill = title.match(/^\[?技能 · ([^\s\]]+)/)?.[1];
  if (!skill) return title;
  return session.drafts.find(draft => draft.name.startsWith(skill + ' · '))?.name ?? skill;
}

export function openSession(desk: Desk, session: Session): void {
  securities.active = true;
  securities.selecting = false;
  securities.builder = session.workbenchAuthoring === true;
  securities.deskId = desk.id;
  securities.sessionId = session.id;
  session.updated = Date.now();
  if (!securities.expanded.includes(desk.id)) securities.expanded.push(desk.id);
}
export function openWorkbenchBuilder(desk: Desk, session: Session): void {
  openSession(desk, session);
  securities.builder = true;
}

export function createDesk(role: Role, name: string, binding?: { workspaceId: string; workspaceRoot: string; sessionId: string; creationId?: string; advisorProjectReady?: boolean }): Desk {
  const desk: Desk = {
    id: makeId(),
    role,
    name: nextWorkbenchName(name.trim() || `${roleNames[role]}工作台`),
    ...(binding ? { workspaceId: binding.workspaceId, workspaceRoot: binding.workspaceRoot, ...(binding.advisorProjectReady ? { advisorProjectReady: true } : {}) } : {}),
    sessions: [],
    shared: [],
    heatmap: true,
  };
  securities.desks.push(desk);
  const session = newSession(desk);
  if (binding) session.kimiSessionId = binding.sessionId;
  if (binding?.creationId) {
    desk.binding = { workspaceId: binding.workspaceId, creationId: binding.creationId, anchorId: binding.sessionId };
  }
  return desk;
}
export function selectCustomer(desk: Desk, customer: string): void {
  const session = desk.sessions
    .filter((item) => item.customer === customer && !item.archived)
    .toSorted((a, b) => b.updated - a.updated)[0];
  if (session) openSession(desk, session);
  else newSession(desk, customer);
}
