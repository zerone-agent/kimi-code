import {
  dashboardUrl,
  taskCenterUrl,
  readTaskCenterTargetFromLocation,
  type TaskCenterTarget,
  readDashboardTargetFromLocation,
  isSessionAdminLocation,
  readSessionIdFromLocation,
  SESSION_ADMIN_PATH,
  sessionUrl,
  stripRcDevicePrefix,
  withRcQuery,
  type DashboardTarget,
  type SessionUrlMode,
} from '@moonshot-ai/app-core/lib';
import type { TaskSessionSource } from '@moonshot-ai/app-core/api';
import { routeBase } from './deps';
import type { ExtendedState } from './types';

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

export function showDashboard(rawState: ExtendedState, target: DashboardTarget | null): void {
  rawState.dashboardTarget = target;
  rawState.mainView = 'dashboard';
}

export function historyTaskSource(): TaskSessionSource | null | undefined {
  if (typeof window === 'undefined') return;
  const item: unknown = window.history?.state;
  if (!item || typeof item !== 'object' || !('taskSource' in item)) return;
  const source = item.taskSource;
  if (!source || typeof source !== 'object' || !('workspaceId' in source) || typeof source.workspaceId !== 'string' || !source.workspaceId ||
    !('sessionId' in source) || typeof source.sessionId !== 'string' || source.sessionId !== readSessionIdFromLocation(routeLocation()) ||
    !('expectedHostId' in source) || !(source.expectedHostId === null || (typeof source.expectedHostId === 'string' && source.expectedHostId.length > 0))) return null;
  return { sessionId: source.sessionId, workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
}

export function restoreTaskCenter(state: ExtendedState): boolean {
  const source = historyTaskSource();
  const target = source === undefined
    ? typeof window === 'undefined' ? undefined : readTaskCenterTargetFromLocation(routeLocation())
    : source && { workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
  if (target === undefined) return false;
  state.mainView = 'taskCenter';
  state.taskCenterTarget = target;
  return true;
}

export interface SessionRouteDeps {
  selectSession: (
    sessionId: string,
    opts?: { urlMode?: SessionUrlMode; skipTrack?: boolean },
  ) => Promise<void>;
  fetchSessionIntoList: (sessionId: string) => Promise<'ok' | 'not-found' | 'error'>;
  openTaskSession: (source: TaskSessionSource, compose: boolean, onConflict: () => void, mode: SessionUrlMode) => Promise<number | undefined>;
  invalidateNavigation: () => void;
  boundTaskSource: (sessionId?: string) => { source: TaskSessionSource; blocked: boolean } | undefined;
  setActiveSessionId: (id: string | undefined) => void;
}

export function createSessionRoute(rawState: ExtendedState, deps: SessionRouteDeps) {
  let routeGeneration = 0;
  function invalidateNavigation(): void {
    routeGeneration++;
    deps.invalidateNavigation();
  }

  function openTaskCenter(target: TaskCenterTarget, mode: SessionUrlMode = 'push'): void {
    invalidateNavigation();
    rawState.mainView = 'taskCenter';
    rawState.taskCenterTarget = target;
    writeUrl(taskCenterUrl(target), mode);
  }

  function openDashboard(...args: [] | [workspaceId: string, cardId: string]): void {
    invalidateNavigation();
    const target: DashboardTarget = args.length === 0
      ? { kind: 'overview' }
      : { kind: 'detail', workspaceId: args[0], cardId: args[1] };
    showDashboard(rawState, target);
    writeUrl(dashboardUrl(target), 'push');
  }

  function writeUrl(target: string, mode: SessionUrlMode, source?: TaskSessionSource): void {
    if (mode === 'none') return;
    if (typeof window === 'undefined' || !window.history) return;
    const samePage = routeLocation().pathname === target;
    if (samePage && !source) return;
    const state = source ? { taskSource: { ...source } } : null;
    const carried = withRcQuery(routePrefix() + target, window.location.search);
    try {
      if (mode === 'push' && !samePage) window.history.pushState(state, '', carried);
      else window.history.replaceState(state, '', carried);
    } catch {
    }
  }

  function writeSessionUrl(sessionId: string | undefined, mode: SessionUrlMode, source?: TaskSessionSource): void {
    if (rawState.mainView !== 'chat') return;
    const binding = deps.boundTaskSource(sessionId);
    if (binding?.blocked) {
      const { workspaceId, expectedHostId } = binding.source;
      openTaskCenter({ workspaceId, expectedHostId }, mode === 'none' ? 'replace' : mode);
      return;
    }
    writeUrl(sessionUrl(sessionId), mode, binding?.source ?? source);
  }

  function openTaskConversation(source: TaskSessionSource, compose: boolean, mode: SessionUrlMode = 'push') {
    const origin = rawState.taskCenterTarget ?? { workspaceId: source.workspaceId, expectedHostId: source.expectedHostId };
    return deps.openTaskSession(source, compose, () => {
      if (rawState.mainView === 'chat' && rawState.activeSessionId === source.sessionId) openTaskCenter(origin, 'replace');
    }, mode);
  }

  function openSessionAdmin(): void {
    if (rawState.mainView === 'sessionAdmin') return;
    invalidateNavigation();
    rawState.mainView = 'sessionAdmin';
    writeUrl(SESSION_ADMIN_PATH, 'push');
  }

  function closeSessionAdmin(opts?: { urlMode?: 'push' | 'replace' }): void {
    if (rawState.mainView !== 'sessionAdmin') return;
    rawState.mainView = 'chat';
    writeSessionUrl(rawState.activeSessionId, opts?.urlMode ?? 'push');
  }

  function onSessionRoutePopState(): void {
    invalidateNavigation();
    const generation = routeGeneration;
    if (restoreTaskCenter(rawState)) {
      const source = historyTaskSource();
      if (source !== undefined) deps.setActiveSessionId(undefined);
      if (source) void openTaskConversation(source, false, 'replace');
      return;
    }
    const dashboard = readDashboardTargetFromLocation(routeLocation());
    if (dashboard !== undefined) {
      showDashboard(rawState, dashboard);
      return;
    }
    if (isSessionAdminLocation(routeLocation())) {
      rawState.mainView = 'sessionAdmin';
      return;
    }
    const returningFromWorkspaceView = rawState.mainView === 'dashboard' || rawState.mainView === 'taskCenter';
    rawState.mainView = 'chat';
    const id = readSessionIdFromLocation(routeLocation());
    if (id === undefined) {
      deps.setActiveSessionId(undefined);
      return;
    }
    if (deps.boundTaskSource(id)) {
      writeSessionUrl(id, 'replace');
      if (rawState.mainView !== 'chat') return;
    }
    if (id === rawState.activeSessionId && !returningFromWorkspaceView) return;
    if (rawState.sessions.some((s) => s.id === id)) {
      void deps.selectSession(id, { urlMode: 'none', skipTrack: true });
      return;
    }
    void (async () => {
      const outcome = await deps.fetchSessionIntoList(id);
      if (generation !== routeGeneration || readSessionIdFromLocation(routeLocation()) !== id) return;
      if (outcome === 'ok') {
        await deps.selectSession(id, { urlMode: 'none', skipTrack: true });
        return;
      }
      const next = rawState.sessions[0];
      if (next) {
        await deps.selectSession(next.id, { urlMode: 'replace', skipTrack: true });
      } else {
        deps.setActiveSessionId(undefined);
        writeSessionUrl(undefined, 'replace');
      }
    })();
  }

  let sessionRouteBound = false;
  function bindSessionRoute(): void {
    if (sessionRouteBound || typeof window === 'undefined') return;
    sessionRouteBound = true;
    window.addEventListener('popstate', onSessionRoutePopState);
  }

  return {
    writeSessionUrl,
    openDashboard,
    openTaskCenter,
    openTaskConversation,
    openSessionAdmin,
    closeSessionAdmin,
    onSessionRoutePopState,
    bindSessionRoute,
  };
}
