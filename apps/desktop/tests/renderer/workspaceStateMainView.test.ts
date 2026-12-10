import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { computed, createSSRApp, h, ref } from 'vue';

import { renderToString } from 'vue/server-renderer';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import MobileTopBar from '../../../../packages/app-components/src/mobile/MobileTopBar.vue';
import { DaemonApiError, type AppSession } from '@moonshot-ai/app-core/api';
import { sessionsStore, setWorkspacesHooks, workspacesStore } from '@moonshot-ai/app-client/stores';
import {
  getClientApi, resetKimiClientDeps,
  setKimiClientDeps, initClientApi, resetClientApi,
} from '@moonshot-ai/app-client/client';
import { createFakeKimiWebApi, createWorkspaceRig } from '@moonshot-ai/app-client/testing';


beforeEach(() => {
  sessionsStore().setSessions([]);
  sessionsStore().setActiveSessionId(undefined);
  setKimiClientDeps({ t: (key) => key });
});
afterEach(() => {
  setWorkspacesHooks(null);
  resetClientApi();
  resetKimiClientDeps();
});

function stubWindow(initialPath: string) {
  let current = initialPath;
  const entries: string[] = [initialPath];
  const states = new Map<string, unknown>();
  const win = {
    location: {
      get pathname() {
        return new URL(current, 'https://example.test').pathname;
      },
      get search() { return new URL(current, 'https://example.test').search; },
      origin: 'https://example.test',
    },
    history: {
      get state() { return states.get(current); },
      pushState: (state: unknown, _title: string, url: string) => {
        states.set(url, state);
        entries.push(url);
        current = url;
      },
      replaceState: (state: unknown, _title: string, url: string) => {
        states.set(url, state);
        entries[entries.length - 1] = url;
        current = url;
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  vi.stubGlobal('window', win);
  return {
    entries,
    path: () => current,
    land: (path: string) => {
      current = path;
    },
  };
}

function pooledSession(id: string, ws = 'ws1') {
  return {
    id,
    title: `title-${id}`,
    createdAt: new Date(1_700_000_000_000).toISOString(),
    updatedAt: new Date(1_700_000_000_000).toISOString(),
    workspaceId: ws,
    cwd: `/repo/${ws}`,
    archived: false,
    busy: false,
    model: 'kimi',
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      totalCostUsd: 0,
      contextTokens: 0,
      contextLimit: 0,
      turnCount: 0,
    },
    messageCount: 0,
  };
}

interface SetupOptions {
  initialPath?: string;
  sessions?: Array<ReturnType<typeof pooledSession>>;
  activeSessionId?: string;
}

function createState({ initialPath = '/', sessions = [], activeSessionId }: SetupOptions = {}) {
  const win = stubWindow(initialPath);
  const listSessions = vi.fn().mockResolvedValue({ items: sessions, hasMore: false });
  initClientApi(createFakeKimiWebApi({
    getAuth: vi.fn().mockResolvedValue({ modelsReady: true, providersCount: 0, managedProvider: null }),
    getHealth: vi.fn().mockResolvedValue(null),
    getMeta: vi.fn().mockResolvedValue(null),
    getConfig: vi.fn().mockRejectedValue(new Error('no config')),
    listWorkspaces: vi.fn().mockResolvedValue([]),
    getFsHome: vi.fn().mockResolvedValue({ home: '', recentRoots: [] }),
    listSessions,
    getSession: vi.fn().mockRejectedValue(new Error('not found')),
    connectEvents: vi.fn(() => ({
      subscribeConversation: vi.fn(),
      unsubscribeConversation: vi.fn(),
      health: () => ({ connected: false, open: false, stale: false }),
      close: vi.fn(),
    })),
  } as never));

  const rawState = {
    mainView: 'chat' as 'chat' | 'sessionAdmin',
    get sessions() {
      return sessionsStore().sessions;
    },
    set sessions(next: AppSession[]) {
      sessionsStore().setSessions(next);
    },
    get activeSessionId() {
      return sessionsStore().activeSessionId;
    },
    set activeSessionId(next: string | undefined) {
      sessionsStore().setActiveSessionId(next);
    },
    activeWorkspaceId: sessions.length > 0 ? 'ws1' : null,
    sessionLoading: false,
    loading: false,
    goalBySession: {} as Record<string, unknown>,
    workspaces: [] as Array<Record<string, unknown>>,
    sessionsHasMoreByWorkspace: {} as Record<string, boolean>,
    sessionsCursorByWorkspace: {} as Record<string, string | undefined>,
    sessionsInitialCountByWorkspace: {} as Record<string, number>,
    sessionsFullyLoaded: false,
    flatSessionsSeeded: false,
    flatSessionsNextPageToken: null as string | null,
    flatSessionsHasMore: true,
    gitStatusBySession: {} as Record<string, unknown>,
    config: null,
    serverVersion: '',
    availableOpenInApps: [] as string[],
    dangerousBypassAuth: false,
    experimentalFlags: {} as Record<string, boolean>,
    backend: 'v1',
  };
  sessionsStore().setSessions([...sessions]);
  sessionsStore().setActiveSessionId(activeSessionId);
  const deps = {
    sideChat: { clearSideChatForSession: vi.fn() },
    modelProvider: {
      loadModels: vi.fn().mockResolvedValue(undefined),
      loadProviders: vi.fn().mockResolvedValue(undefined),
      skillsBySession: { value: {} as Record<string, unknown> },
      loadSkillsForSession: vi.fn().mockResolvedValue(undefined),
    },
    pushOperationFailure: vi.fn(),
    notify: vi.fn(),
    activity: computed(() => ({})),
    setSessions: (next: typeof rawState.sessions) => {
      rawState.sessions = next;
    },
    updateSession: vi.fn(),
    upsertSessionSorted: (s: (typeof rawState.sessions)[number]) => {
      rawState.sessions = [s, ...rawState.sessions.filter((x) => x.id !== s.id)];
    },
    appendSession: (s: (typeof rawState.sessions)[number]) => {
      rawState.sessions = [...rawState.sessions, s];
    },
    forgetSession: (id: string) => {
      rawState.sessions = rawState.sessions.filter((s) => s.id !== id);
    },
    unpinSessions: vi.fn(),
    setActiveSessionId: (id: string | undefined) => {
      rawState.activeSessionId = id;
    },
    updateSessionMessages: vi.fn(),
    nextOptimisticMsgId: vi.fn().mockReturnValue('tmp'),
    noteSessionWatermark: vi.fn(),
    refreshMainTranscript: vi.fn().mockResolvedValue(undefined),
    hasLoadedMessages: () => false,
    markSessionStatusSettled: vi.fn(),
    persistSessionProfile: vi.fn().mockResolvedValue(true),
    mergedWorkspaces: computed(() => []),
    workspacesView: computed(() => []),
    workspaceIdForSession: (s: { workspaceId?: string; cwd: string }) => s.workspaceId ?? s.cwd,
    saveActiveWorkspaceToStorage: vi.fn(),
    saveHiddenWorkspacesToStorage: vi.fn(),
    initialized: ref(false),
    bootStage: ref('auth'),
    bootRetries: ref(0),
    connectIssue: ref<string | null>(null),
    selectedDiffPath: ref<string | null>(null),
    fileDiffLines: ref<unknown[]>([]),
    fileDiffLoading: ref(false),
    fileDiffTexts: ref(null),
    fileDiffEmptyFile: ref(false),
  };
  const ws = createWorkspaceRig(rawState as never, deps as never);
  setWorkspacesHooks({
    selectSession: ws.selectSession,
    writeSessionUrl: ws.writeSessionUrl,
    setMainView: view => { rawState.mainView = view; },
    setSessionLoading: loading => { rawState.sessionLoading = loading; },
    setActiveSessionId: deps.setActiveSessionId,
  });
  return { rawState, win, ws };
}

describe('mainView ↔ URL binding (session admin page)', () => {
  beforeEach(() => {
  });

  it('restores a remote dashboard on boot and keeps rc query parameters on navigation', async () => {
    const initialPath = '/devices/device-a/workspaces/other/dashboard?rc=1&from=test';
    const { rawState, win, ws } = createState({ initialPath, sessions: [pooledSession('old')] });
    await ws.load();
    expect(rawState.mainView).toBe('dashboard');
    expect(rawState.activeSessionId).toBeUndefined();
    ws.openDashboard('other', 'card');
    expect(win.path()).toBe('/devices/device-a/dashboard/workspaces/other/cards/card?rc=1&from=test');
    win.land(initialPath);
    ws.onSessionRoutePopState();
    expect(rawState.mainView).toBe('dashboard');
    expect(win.entries).toHaveLength(2);
  });

  it('ignores a late session selection and a late popstate lookup after opening a dashboard', async () => {
    const { rawState, win, ws } = createState();
    const session = pooledSession('late');
    let finish!: (value: AppSession) => void;
    const pending = new Promise<AppSession>(resolve => { finish = resolve; });
    vi.spyOn(getClientApi(), 'getSession').mockReturnValue(pending);
    const selected = ws.selectSession('late');
    win.land('/sessions/late');
    ws.onSessionRoutePopState();
    ws.openDashboard();
    finish(session);
    await selected;
    expect(rawState.mainView).toBe('dashboard');
    expect(rawState.activeSessionId).toBeUndefined();
    expect(win.path()).toBe('/dashboard');
  });

  it('opens the overview without any projects and restores it as a deep link', async () => {
    const { rawState, win, ws } = createState();
    workspacesStore().applyWorkspaceList([], Date.now());
    ws.openDashboard();
    expect(win.path()).toBe('/dashboard');
    expect(rawState.mainView).toBe('dashboard');
    expect(rawState).toHaveProperty('dashboardTarget', { kind: 'overview' });
    const deepLink = createState({ initialPath: '/dashboard' });
    await deepLink.ws.load();
    expect(deepLink.rawState.mainView).toBe('dashboard');
    expect(deepLink.rawState).toHaveProperty('dashboardTarget', { kind: 'overview' });
  });

  it('preserves the same-origin relay prefix through detail, overview and chat navigation', async () => {
    const prefix = '/relay/devices/a';
    setKimiClientDeps({ t: key => key, routeBase: () => new URL(`https://example.test${prefix}/`) });
    const { win, ws } = createState({ initialPath: `${prefix}/sessions/s1?rc=1`, sessions: [pooledSession('s1')] });
    ws.openDashboard('other', 'card');
    expect(win.path()).toBe(`${prefix}/dashboard/workspaces/other/cards/card?rc=1`);
    ws.openDashboard();
    expect(win.path()).toBe(`${prefix}/dashboard?rc=1`);
    await ws.selectSession('s1');
    expect(win.path()).toBe(`${prefix}/sessions/s1?rc=1`);
  });

  it.each([
    ['https://example.test/relay/devices/a', 'dashboard'],
    ['https://other.test/relay/devices/a', 'chat'],
    ['https://example.test/relay/devices/ab', 'chat'],
  ])('matches only the configured same-origin relay path %s', (url, view) => {
    setKimiClientDeps({ t: key => key, routeBase: () => new URL(url) });
    const { rawState, ws } = createState({ initialPath: '/relay/devices/a/workspaces/explicit/dashboard' });
    ws.onSessionRoutePopState();
    expect(rawState.mainView).toBe(view);
  });

  it.each(['same', 'another'])('restores the mobile workspace label when history selects %s from a dashboard', async (id) => {
    const { rawState, win, ws } = createState({ sessions: [pooledSession('same', 'A'), pooledSession('another', 'C')], activeSessionId: 'same' });
    const store = workspacesStore();
    store.applyWorkspaceList(['A', 'B', 'C'].map(key => ({ id: key, root: '/repo/' + key, name: 'Project ' + key, kind: 'managed', sessionCount: 0, additionalDirs: [] })), Date.now());
    store.selectWorkspace('A');
    ws.openDashboard('B', 'quote');
    expect(store.visibleWorkspace?.id).toBe('A');
    ws.openDashboard();
    expect(store.visibleWorkspace?.id).toBe('A');
    win.land('/sessions/' + id);
    ws.onSessionRoutePopState();
    expect(rawState.mainView).toBe('chat');
    expect(rawState.activeSessionId).toBe(id);
    const label = id === 'same' ? 'Project A' : 'Project C';
    expect(store.visibleWorkspace?.name).toBe(label);
    const top = createSSRApp({ render: () => h(MobileTopBar, { workspace: store.visibleWorkspace, sessionTitle: 'title-' + id }) });
    top.use(createKimiI18n({ locale: 'en' }));
    const html = await renderToString(top);
    expect(html).toContain(label);
    expect(html).toContain('title-' + id);
    expect(html).not.toContain('Project B');
  });

  it('opens a dashboard for its explicit workspace and preserves the selected session', () => {
    const { rawState, ws } = createState({ sessions: [pooledSession('old')], activeSessionId: 'old' });
    ws.openDashboard('other', 'card');
    expect(rawState.mainView).toBe('dashboard');
    expect(rawState.activeSessionId).toBe('old');
    expect(window.location.pathname).toBe('/dashboard/workspaces/other/cards/card');
  });

  it('openSessionAdmin flips the main view and pushes /admin/sessions; idempotent', () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1')],
      activeSessionId: 's1',
    });

    ws.openSessionAdmin();

    expect(rawState.mainView).toBe('sessionAdmin');
    expect(win.path()).toBe('/admin/sessions');
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions']);

    ws.openSessionAdmin();
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions']);
  });

  it('closeSessionAdmin returns to the chat view and restores the session URL', () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1')],
      activeSessionId: 's1',
    });
    ws.openSessionAdmin();

    ws.closeSessionAdmin();

    expect(rawState.mainView).toBe('chat');
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions', '/sessions/s1']);

    ws.closeSessionAdmin();
    expect(win.entries).toHaveLength(3);
  });

  it("closeSessionAdmin falls back to '/' when no session is active", () => {
    const { rawState, win, ws } = createState();
    ws.openSessionAdmin();

    ws.closeSessionAdmin();

    expect(rawState.mainView).toBe('chat');
    expect(win.path()).toBe('/');
  });

  it('suspends session-URL writes while the admin page is open', () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1'), pooledSession('s2')],
      activeSessionId: 's1',
    });
    ws.openSessionAdmin();

    ws.writeSessionUrl('s2', 'replace');
    ws.writeSessionUrl(undefined, 'push');
    expect(win.path()).toBe('/admin/sessions');
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions']);

    rawState.activeSessionId = 's2';
    ws.closeSessionAdmin();
    expect(win.path()).toBe('/sessions/s2');
  });

  it('selectSession (user navigation) leaves the admin page and pushes the session URL', async () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1'), pooledSession('s2')],
      activeSessionId: 's1',
    });
    ws.openSessionAdmin();

    await ws.selectSession('s2');

    expect(rawState.mainView).toBe('chat');
    expect(rawState.activeSessionId).toBe('s2');
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions', '/sessions/s2']);
  });

  it("selectSession with urlMode 'none'/'replace' keeps the admin page open", async () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1'), pooledSession('s2')],
      activeSessionId: 's1',
    });
    ws.openSessionAdmin();

    await ws.selectSession('s2', { urlMode: 'none', skipTrack: true });
    expect(rawState.mainView).toBe('sessionAdmin');
    expect(rawState.activeSessionId).toBe('s2');
    expect(win.path()).toBe('/admin/sessions');

    await ws.selectSession('s1', { urlMode: 'replace', skipTrack: true });
    expect(rawState.mainView).toBe('sessionAdmin');
    expect(rawState.activeSessionId).toBe('s1');
    expect(win.entries).toEqual(['/sessions/s1', '/admin/sessions']);
  });

  it('popstate into /admin/sessions flips the main view, session untouched', () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s1',
      sessions: [pooledSession('s1')],
      activeSessionId: 's1',
    });
    ws.bindSessionRoute();

    win.land('/admin/sessions');
    ws.onSessionRoutePopState();

    expect(rawState.mainView).toBe('sessionAdmin');
    expect(rawState.activeSessionId).toBe('s1');
  });

  it('popstate out of the admin page restores the chat view and selects the landed session', async () => {
    const { rawState, win, ws } = createState({
      sessions: [pooledSession('s1'), pooledSession('s2')],
      activeSessionId: 's1',
    });
    win.land('/admin/sessions');
    rawState.mainView = 'sessionAdmin';

    win.land('/sessions/s2');
    ws.onSessionRoutePopState();
    await vi.waitFor(() => expect(rawState.activeSessionId).toBe('s2'));

    expect(rawState.mainView).toBe('chat');
  });

  it("popstate out of the admin page to '/' clears the active session", () => {
    const { rawState, win, ws } = createState({
      sessions: [pooledSession('s1')],
      activeSessionId: 's1',
    });
    win.land('/admin/sessions');
    rawState.mainView = 'sessionAdmin';

    win.land('/');
    ws.onSessionRoutePopState();

    expect(rawState.mainView).toBe('chat');
    expect(rawState.activeSessionId).toBeUndefined();
  });

  it('load() deep link /admin/sessions: opens the admin page, auto-selects in the background, keeps the URL', async () => {
    const { rawState, win, ws } = createState({
      initialPath: '/admin/sessions',
      sessions: [pooledSession('s1'), pooledSession('s2')],
    });

    await ws.load();

    expect(rawState.mainView).toBe('sessionAdmin');
    expect(rawState.activeSessionId).toBe('s1');
    expect(win.path()).toBe('/admin/sessions');
    expect(win.entries).toEqual(['/admin/sessions']);
  });

  it('load() deep link /sessions/<id> still opens that session (regression)', async () => {
    const { rawState, win, ws } = createState({
      initialPath: '/sessions/s2',
      sessions: [pooledSession('s1'), pooledSession('s2')],
    });

    await ws.load();

    expect(rawState.mainView).toBe('chat');
    expect(rawState.activeSessionId).toBe('s2');
    expect(win.path()).toBe('/sessions/s2');
    expect(win.entries).toEqual(['/sessions/s2']);
  });

  it("load() '/' auto-selects the most-recent session with a URL replace (regression)", async () => {
    const { rawState, win, ws } = createState({
      initialPath: '/',
      sessions: [pooledSession('s1'), pooledSession('s2')],
    });

    await ws.load();

    expect(rawState.mainView).toBe('chat');
    expect(rawState.activeSessionId).toBe('s1');
    expect(win.entries).toEqual(['/sessions/s1']);
  });
});

it('restores task details on boot and preserves relay prefix on navigation and popstate', async () => {
  const prefix = '/devices/device-a';
  const initialPath = prefix + '/workspaces/ws/tasks/s/t?rc=1';
  const { rawState, win, ws } = createState({ initialPath, sessions: [pooledSession('old')] });
  await ws.load();
  expect(rawState.mainView).toBe('taskCenter');
  expect(rawState.activeSessionId).toBeUndefined();
  ws.openTaskCenter({ workspaceId: 'ws', sessionId: 's', taskId: 't', executionId: 'run' });
  expect(win.path()).toBe(prefix + '/workspaces/ws/tasks/s/t/run?rc=1');
  win.land(initialPath);
  ws.onSessionRoutePopState();
  expect(rawState).toHaveProperty('taskCenterTarget', { workspaceId: 'ws', sessionId: 's', taskId: 't' });
  win.land(prefix + '/workspaces/ws/tasks/s');
  ws.onSessionRoutePopState();
  expect(rawState.mainView).toBe('taskCenter');
  expect(rawState).toHaveProperty('taskCenterTarget', null);
});

it('keeps a task deep link when boot discovers the previous chat has been deleted', async () => {
  const path = '/workspaces/other/tasks';
  const { rawState, win, ws } = createState({ initialPath: path, sessions: [pooledSession('available')], activeSessionId: 'gone' });
  vi.spyOn(getClientApi(), 'getSession').mockRejectedValue(new DaemonApiError({ code: 40401, msg: 'Session not found', requestId: 'example' }));
  await ws.load();
  expect(rawState.mainView).toBe('taskCenter');
  expect(rawState.activeSessionId).toBeUndefined();
  expect(win.entries).toEqual([path]);
  await ws.selectSession('available');
  ws.openTaskCenter({ workspaceId: 'other' });
  win.land('/sessions/available');
  ws.onSessionRoutePopState();
  expect(rawState.mainView).toBe('chat');
  expect(rawState.activeSessionId).toBe('available');
});

it.each(['ssh/a', null])('restores the selected task host from history (%s)', async expectedHostId => {
  const { rawState, win, ws } = createState({ initialPath: '/?rc=1' });
  const target = { workspaceId: 'work', sessionId: 'source', taskId: 'task', expectedHostId };
  ws.openTaskCenter(target);
  const pinned = win.path();
  ws.openTaskCenter({ workspaceId: 'another' });
  win.land(pinned);
  ws.onSessionRoutePopState();
  expect(rawState).toHaveProperty('taskCenterTarget', target);
});

it.each(['reload', 'history'])('checks the stored task conversation source before reopening a same-ID chat (%s)', async mode => {
  const source = { workspaceId: 'ws1', sessionId: 'shared', expectedHostId: 'dev' };
  const path = '/sessions/shared';
  const { rawState, win, ws } = createState({ initialPath: path, sessions: [pooledSession('shared')] });
  window.history.replaceState({ taskSource: source }, '', path);
  if (mode === 'reload') await ws.load();
  else {
    ws.openTaskCenter({ workspaceId: 'other' });
    win.land(path);
    ws.onSessionRoutePopState();
  }
  expect(rawState.mainView).toBe('taskCenter');
  expect(rawState.activeSessionId).toBeUndefined();
  expect(getClientApi().getSession).not.toHaveBeenCalledWith('shared', expect.anything());
});

it.each(['reload', 'history'])('records and revalidates the source when reopening the original task conversation (%s)', async mode => {
  const row = pooledSession('shared');
  const source = { workspaceId: row.workspaceId, sessionId: row.id, expectedHostId: null };
  const { rawState, ws, win } = createState({ sessions: [row, pooledSession('ordinary')] });
  const prepareTaskSource = vi.fn(async () => vi.fn(() => vi.fn()));
  Object.assign(getClientApi(), { prepareTaskSource });
  ws.openTaskCenter({ workspaceId: row.workspaceId, expectedHostId: null });
  await ws.openTaskConversation(source, true);
  expect(rawState.activeSessionId).toBe(row.id);
  expect(window.history.state).toEqual({ taskSource: source });
  ws.openSessionAdmin();
  ws.closeSessionAdmin();
  expect(window.history.state).toEqual({ taskSource: source });
  ws.openTaskCenter({ workspaceId: row.workspaceId, expectedHostId: null });
  workspacesStore().openWorkspace(row.workspaceId);
  expect(window.history.state).toEqual({ taskSource: source });
  if (mode === 'reload') await ws.load();
  else {
    const chat = win.path();
    ws.openTaskCenter({ workspaceId: row.workspaceId, expectedHostId: null });
    win.land(chat);
    ws.onSessionRoutePopState();
  }
  await vi.waitFor(() => expect(rawState.mainView).toBe('chat'));
  expect(prepareTaskSource.mock.calls).toEqual([[source], [source]]);
  expect(window.history.state).toEqual({ taskSource: source });
  await ws.selectSession('ordinary');
  expect(win.path()).toBe('/sessions/ordinary');
  expect(window.history.state).toBeNull();
});

it('keeps a damaged task source history marker out of chat on boot', async () => {
  const { rawState, ws } = createState({ initialPath: '/sessions/shared', sessions: [pooledSession('shared')] });
  window.history.replaceState({ taskSource: { sessionId: 'shared', workspaceId: 'ws1' } }, '', '/sessions/shared');
  await ws.load();
  expect(rawState.mainView).toBe('taskCenter');
  expect(rawState).toHaveProperty('taskCenterTarget', null);
  expect(rawState.activeSessionId).toBeUndefined();
});

it('keeps a blocked chat out of the active workspace and session manager return paths', async () => {
  const row = pooledSession('shared');
  const source = { workspaceId: row.workspaceId, sessionId: row.id, expectedHostId: null };
  const { rawState, ws, win } = createState({ sessions: [row] });
  const bind = vi.fn((_notify: () => void) => vi.fn());
  Object.assign(getClientApi(), { prepareTaskSource: async () => bind });
  ws.openTaskCenter({ workspaceId: row.workspaceId, expectedHostId: null });
  await ws.openTaskConversation(source, false);
  ws.openSessionAdmin();
  bind.mock.calls[0]![0]();
  ws.closeSessionAdmin();
  expect(rawState.mainView).toBe('taskCenter');
  expect(win.path()).toBe('/workspaces/ws1/local/tasks');
  workspacesStore().openWorkspace(row.workspaceId);
  expect(rawState.mainView).toBe('taskCenter');
  expect(win.path()).toBe('/workspaces/ws1/local/tasks');
});
