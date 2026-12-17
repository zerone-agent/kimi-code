import {
  dashboardUrl,
  HOSTED_CHAT_SECTIONS,
  hostedChatUrl,
  readHostedChatIdFromLocation,
  taskCenterUrl,
  readTaskCenterTargetFromLocation,
  type TaskCenterPage,
  readDashboardTargetFromLocation,
  isSessionAdminLocation,
  SESSION_ADMIN_PATH,
  mainViewPath,
  readSessionIdFromLocation,
  sessionUrl,
  stripRcDevicePrefix,
  withRcQuery,
  type DashboardTarget,
  type HostedChatSection,
  type SessionUrlMode,
  type StandaloneMainView,
} from '@moonshot-ai/app-core/lib';
import type { TaskSessionSource } from '@moonshot-ai/app-core/api';
import { v4 as randomUUID } from 'uuid';
import { createRouter, createWebHistory, parseQuery, type RouteLocationNormalized, type Router } from 'vue-router';
import { useWorkspaceViews } from '../composables/useWorkspaceViews';
import { filesStore } from '../stores/files';
import { hostsStore } from '../stores/hosts';
import { promptStore } from '../stores/prompt';
import { warningsStore } from '../stores/warnings';
import { workspacesStore } from '../stores/workspaces';
import { routeBase, t } from './deps';
import type { SidebarArea } from './types';
import { sessionShellStore } from '../stores/sessionShell';
import { sessionsStore } from '../stores/sessions';

type DraftEntry = 'newChat' | 'workspace';

interface DraftHistoryState {
  draftWorkspaceId?: string;
  draftEntry?: DraftEntry;
  draftKey?: string;
}

function currentDraftState(): DraftHistoryState | undefined {
  const { activeWorkspaceId } = useWorkspaceViews();
  const workspaceId = activeWorkspaceId.value;
  return typeof workspaceId === 'string'
    ? { draftWorkspaceId: workspaceId, draftEntry: promptStore().draftEntry, draftKey: randomUUID() }
    : undefined;
}

function landedDraftState(): DraftHistoryState {
  const state = window.history.state as DraftHistoryState | null | undefined;
  return {
    draftWorkspaceId: typeof state?.draftWorkspaceId === 'string' ? state.draftWorkspaceId : undefined,
    draftEntry: state?.draftEntry === 'newChat' || state?.draftEntry === 'workspace' ? state.draftEntry : undefined,
    draftKey: typeof state?.draftKey === 'string' ? state.draftKey : undefined,
  };
}

function routePrefix(): string {
  const { pathname, origin } = window.location;
  const base = routeBase();
  const prefix = base?.pathname.replace(/\/$/, '');
  if (base && base.origin === origin && prefix && (pathname === prefix || pathname.startsWith(prefix + '/'))) {
    return prefix;
  }
  const stripped = stripRcDevicePrefix(pathname);
  if (stripped === pathname) return '';
  return pathname.endsWith(stripped) ? pathname.slice(0, -stripped.length) : pathname;
}

export function routeLocation(): Pick<Location, 'pathname'> {
  return { pathname: window.location.pathname.slice(routePrefix().length) || '/' };
}

export function showDashboard(state: ReturnType<typeof sessionShellStore>, target: DashboardTarget | null): void {
  state.dashboardTarget = target;
  state.mainView = 'dashboard';
}

export function historyTaskSource(): TaskSessionSource | null | undefined {
  if (typeof window === 'undefined') return;
  const item: unknown = window.history?.state;
  if (!item || typeof item !== 'object' || !('taskSource' in item)) return;
  const source = item.taskSource;
  if (source === undefined) return;
  if (!source || typeof source !== 'object' || !('workspaceId' in source) || typeof source.workspaceId !== 'string' || !source.workspaceId ||
    !('sessionId' in source) || typeof source.sessionId !== 'string' || source.sessionId !== readSessionIdFromLocation(routeLocation()) ||
    !('expectedHostId' in source) || !(source.expectedHostId === null || (typeof source.expectedHostId === 'string' && source.expectedHostId.length > 0))) return null;
  return { sessionId: source.sessionId, workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
}

export function restoreTaskCenter(state: ReturnType<typeof sessionShellStore>): boolean {
  const source = historyTaskSource();
  const target = source === undefined
    ? typeof window === 'undefined' ? undefined : readTaskCenterTargetFromLocation(routeLocation())
    : source && { workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
  if (target === undefined) return false;
  state.mainView = 'taskCenter';
  state.taskCenterTarget = target;
  return true;
}

export function restoreHostedChat(state: ReturnType<typeof sessionShellStore>, location: Pick<Location, 'pathname'>): boolean {
  const target = readHostedChatIdFromLocation(location);
  if (target === undefined) return false;
  const section = HOSTED_CHAT_SECTIONS.find((candidate) => candidate === target);
  state.hostedChatId = section === undefined ? target ?? undefined : undefined;
  state.hostedChatSection = section;
  state.mainView = 'hostedChat';
  return true;
}

function onDraftPath(): boolean {
  if (typeof window === 'undefined') return false;
  const location = routeLocation();
  if (location.pathname === '/capabilities' || readHostedChatIdFromLocation(location) !== undefined) return false;
  return !isSessionAdminLocation(location) && readDashboardTargetFromLocation(location) === undefined && readTaskCenterTargetFromLocation(location) === undefined && readSessionIdFromLocation(location) === undefined;
}

export interface SessionRouteDeps {
  selectSession: (
    sessionId: string,
    opts?: { urlMode?: SessionUrlMode; skipTrack?: boolean },
  ) => Promise<void>;
  fetchSessionIntoList: (sessionId: string) => Promise<'ok' | 'not-found' | 'error'>;
  openTaskSession: (source: TaskSessionSource, compose: boolean, onConflict: () => void, mode: SessionUrlMode) => Promise<number | undefined>;
  boundTaskSource: (sessionId?: string) => { source: TaskSessionSource; blocked: boolean } | undefined;
  setActiveSessionId: (id: string | undefined) => void;
  beginNavigation: () => number;
  isCurrentNavigation: (navigation: number) => boolean;
}

export function createSessionRoute(deps: SessionRouteDeps) {
  let router: Router | undefined;
  let binding: Promise<void> | undefined;
  let listening = false;
  let stepNavigation = 0;
  let stepDelta = 0;
  const goneSessions = new Set<string>();

  function sessionRouter(): Router {
    if (router) return router;
    const r = createRouter({
      history: createWebHistory(routePrefix() || '/'),
      routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
    });
    r.options.history.listen((_to, _from, info) => {
      stepDelta = info.delta;
    });
    r.beforeEach(() => {
      if (listening) stepNavigation = deps.beginNavigation();
    });
    r.beforeResolve(async (to) => {
      if (!listening) return true;
      const id = readSessionIdFromLocation({ pathname: stripRcDevicePrefix(to.path) });
      if (readHostedChatIdFromLocation({ pathname: stripRcDevicePrefix(to.path) }) !== undefined) return true;
      if (id === undefined || historyTaskSource() !== undefined || deps.boundTaskSource(id) || sessionsStore().sessions.some((s) => s.id === id)) return true;
      if (goneSessions.delete(id)) return replaceWith(sessionsStore().sessions[0]?.id);
      const step = stepNavigation;
      if (stepDelta) {
        const reverted = new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
        void loadThenRetry(id, step, stepDelta, reverted);
        return false;
      }
      const outcome = await deps.fetchSessionIntoList(id);
      if (!deps.isCurrentNavigation(step) || outcome === 'ok') return true;
      warnLoadFailure(outcome);
      if (outcome === 'not-found') return replaceWith(sessionsStore().sessions[0]?.id);
      if (['dashboard', 'taskCenter', 'capabilities'].includes(sessionShellStore().mainView)) {
        return { ...replaceWith(undefined), path: routeLocation().pathname, state: undefined };
      }
      return sessionShellStore().mainView === 'sessionAdmin'
        ? { ...replaceWith(undefined), path: SESSION_ADMIN_PATH, state: undefined }
        : replaceWith(sessionsStore().activeSessionId);
    });
    r.afterEach((to, _from, failure) => {
      if (!listening || failure || !deps.isCurrentNavigation(stepNavigation)) return;
      applyLocation(to);
    });
    router = r;
    return r;
  }

  function replaceWith(sessionId: string | undefined) {
    return {
      path: sessionUrl(sessionId),
      query: parseQuery(withRcQuery('', window.location.search).slice(1)),
      state: sessionId === undefined ? { ...currentDraftState() } : undefined,
      replace: true,
    };
  }

  function warnLoadFailure(outcome: 'not-found' | 'error'): void {
    warningsStore().pushWarning({
      severity: 'warning',
      title: t(outcome === 'not-found' ? 'sessions.notFound' : 'sessions.openFailed'),
    });
  }

  async function loadThenRetry(id: string, step: number, delta: number, reverted: Promise<void>): Promise<void> {
    const [outcome] = await Promise.all([deps.fetchSessionIntoList(id), reverted]);
    if (!deps.isCurrentNavigation(step)) return;
    if (outcome !== 'ok') warnLoadFailure(outcome);
    if (outcome === 'error') return;
    if (outcome === 'not-found') goneSessions.add(id);
    sessionRouter().go(delta);
  }

  function applyLocation(to: RouteLocationNormalized): void {
    const location = { pathname: stripRcDevicePrefix(to.path) };
    if (location.pathname === '/capabilities') {
      sessionShellStore().mainView = 'capabilities';
      return;
    }
    if (restoreTaskCenter(sessionShellStore())) {
      const source = historyTaskSource();
      if (source !== undefined) deps.setActiveSessionId(undefined);
      if (source) void openTaskConversation(source, false, 'replace');
      return;
    }
    const dashboard = readDashboardTargetFromLocation(location);
    if (dashboard !== undefined) {
      showDashboard(sessionShellStore(), dashboard);
      return;
    }
    if (isSessionAdminLocation(location)) {
      sessionShellStore().mainView = 'sessionAdmin';
      return;
    }
    if (restoreHostedChat(sessionShellStore(), location)) return;
    const returningFromWorkspaceView = ['dashboard', 'taskCenter', 'capabilities', 'meetings', 'library'].includes(sessionShellStore().mainView);
    sessionShellStore().mainView = 'chat';
    const id = readSessionIdFromLocation(location);
    if (id === undefined) {
      restoreDraft();
      showDraft();
    } else {
      if (deps.boundTaskSource(id)) {
        writeSessionUrl(id, 'replace');
        if (sessionShellStore().mainView !== 'chat') return;
      }
      if (id !== sessionsStore().activeSessionId || returningFromWorkspaceView) {
        void deps.selectSession(id, { urlMode: 'none', skipTrack: true });
      }
    }
  }

  function showDraft(): void {
    deps.setActiveSessionId(undefined);
    sessionShellStore().sessionLoading = false;
    filesStore().clearFileDiff();
  }

  function openDraft(entry?: DraftEntry): void {
    if (entry !== undefined) promptStore().setDraftEntry(entry);
    sessionShellStore().mainView = 'chat';
    showDraft();
    writeSessionUrl(undefined, 'push');
  }

  function leaveToDraft(): void {
    showDraft();
    writeSessionUrl(undefined, 'replace');
  }

  async function leaveSession(): Promise<void> {
    const next = sessionsStore().sessions[0];
    if (next) await deps.selectSession(next.id, { urlMode: 'replace', skipTrack: true });
    else leaveToDraft();
  }

  function restoreDraft(): void {
    const { draftWorkspaceId, draftEntry } = landedDraftState();
    if (draftWorkspaceId === undefined) return;
    const { activeWorkspaceId, mergedWorkspaces } = useWorkspaceViews();
    if (draftWorkspaceId !== activeWorkspaceId.value) {
      const workspace = mergedWorkspaces.value.find((candidate) => candidate.id === draftWorkspaceId);
      if (workspace === undefined || hostsStore().blocked(workspace.hostId)) return;
      workspacesStore().selectWorkspace(draftWorkspaceId);
    }
    if (draftEntry !== undefined && draftEntry !== promptStore().draftEntry) promptStore().setDraftEntry(draftEntry);
  }

  function watchDraftEntry(): () => boolean {
    if (!onDraftPath()) return () => false;
    const key = landedDraftState().draftKey ?? keyDraftEntry();
    return () => onDraftPath() && landedDraftState().draftKey === key;
  }

  function keyDraftEntry(): string {
    const draftKey = randomUUID();
    const history = sessionRouter().options.history;
    history.replace(history.location, { draftKey });
    return draftKey;
  }

  function writeUrl(target: string, mode: SessionUrlMode, state?: DraftHistoryState & { taskSource?: TaskSessionSource }): void {
    if (mode === 'none') return;
    if (typeof window === 'undefined' || !window.history) return;
    deps.beginNavigation();
    const sameEntry = routeLocation().pathname === target;
    if (sameEntry && state === undefined) return;
    const history = sessionRouter().options.history;
    const url = withRcQuery(target, window.location.search);
    const entryState = {
      draftWorkspaceId: undefined,
      draftEntry: undefined,
      draftKey: undefined,
      ...state,
      taskSource: state?.taskSource && { ...state.taskSource },
    };
    if (mode === 'push' && !sameEntry) history.push(url, entryState);
    else history.replace(url, entryState);
  }

  function writeSessionUrl(sessionId: string | undefined, mode: SessionUrlMode, source?: TaskSessionSource): void {
    if (sessionShellStore().mainView !== 'chat') return;
    const binding = deps.boundTaskSource(sessionId);
    if (binding?.blocked) {
      const { workspaceId, expectedHostId } = binding.source;
      openTaskCenter({ workspaceId, expectedHostId }, mode === 'none' ? 'replace' : mode);
      return;
    }
    const taskSource = binding?.source ?? source;
    writeUrl(sessionUrl(sessionId), mode, sessionId === undefined ? currentDraftState() : taskSource && { taskSource });
  }

  function openTaskConversation(source: TaskSessionSource, compose: boolean, mode: SessionUrlMode = 'push') {
    const origin = sessionShellStore().taskCenterTarget ?? { workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
    return deps.openTaskSession(source, compose, () => {
      if (sessionShellStore().mainView === 'chat' && sessionsStore().activeSessionId === source.sessionId) openTaskCenter(origin, 'replace');
    }, mode);
  }

  function openTaskCenter(target: TaskCenterPage = { kind: 'overview' }, mode: SessionUrlMode = 'push'): void {
    if (mode === 'none') deps.beginNavigation();
    sessionShellStore().mainView = 'taskCenter';
    sessionShellStore().taskCenterTarget = target;
    writeUrl(taskCenterUrl(target), mode);
  }

  function openDashboard(...args: [] | [workspaceId: string, cardId: string]): void {
    const target: DashboardTarget = args.length === 0
      ? { kind: 'overview' }
      : { kind: 'detail', workspaceId: args[0], cardId: args[1] };
    showDashboard(sessionShellStore(), target);
    writeUrl(dashboardUrl(target), 'push');
  }

  function openMainView(view: StandaloneMainView): void {
    const path = mainViewPath(view);
    if (path === undefined) return;
    sessionShellStore().mainView = view;
    writeUrl(path, 'push');
  }

  function closeMainView(opts?: { urlMode?: 'push' | 'replace' }): void {
    if (sessionShellStore().mainView === 'chat') return;
    sessionShellStore().mainView = 'chat';
    writeSessionUrl(sessionsStore().activeSessionId, opts?.urlMode ?? 'push');
  }

  function openSessionAdmin(): void {
    openMainView('sessionAdmin');
  }

  function openHostedChat(id?: string): void {
    sessionShellStore().hostedChatId = id;
    sessionShellStore().hostedChatSection = undefined;
    sessionShellStore().mainView = 'hostedChat';
    writeUrl(hostedChatUrl(id), 'push');
  }

  function openHostedChatSection(section: HostedChatSection): void {
    sessionShellStore().hostedChatId = undefined;
    sessionShellStore().hostedChatSection = section;
    sessionShellStore().mainView = 'hostedChat';
    writeUrl(hostedChatUrl(section), 'push');
  }

  function switchSidebarArea(area: SidebarArea): void {
    if (area === 'chat') {
      if (sessionShellStore().mainView === 'hostedChat') return;
      const section = sessionShellStore().hostedChatSection;
      if (section) openHostedChatSection(section);
      else openHostedChat(sessionShellStore().hostedChatId);
      return;
    }
    if (sessionShellStore().mainView !== 'hostedChat') return;
    sessionShellStore().mainView = 'chat';
    writeSessionUrl(sessionsStore().activeSessionId, 'push');
  }

  function openMeetings(): void {
    sessionShellStore().dashboardTarget = null;
    sessionShellStore().mainView = 'meetings';
  }

  function openLibrary(): void {
    sessionShellStore().dashboardTarget = null;
    sessionShellStore().mainView = 'library';
  }

  function openCapabilities(): void {
    sessionShellStore().mainView = 'capabilities';
    writeUrl('/capabilities', 'push');
  }

  function closeSessionAdmin(opts?: { urlMode?: 'push' | 'replace' }): void {
    if (sessionShellStore().mainView !== 'sessionAdmin') return;
    closeMainView(opts);
  }

  function bindSessionRoute(): Promise<void> {
    if (typeof window === 'undefined' || !window.history) return Promise.resolve();
    binding ??= (async () => {
      const r = sessionRouter();
      await r.replace(r.options.history.location).catch(() => undefined);
      listening = true;
    })();
    return binding;
  }

  return {
    writeSessionUrl,
    openDashboard,
    openHostedChat,
    openHostedChatSection,
    switchSidebarArea,
    openCapabilities,
    openTaskCenter,
    openTaskConversation,
    openDraft,
    leaveToDraft,
    leaveSession,
    watchDraftEntry,
    openMainView,
    closeMainView,
    openSessionAdmin,
    closeSessionAdmin,
    openMeetings,
    openLibrary,
    bindSessionRoute,
    sessionRouter,
  };
}
