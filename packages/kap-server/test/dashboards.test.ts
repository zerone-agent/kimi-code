import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTestHome } from '@moonshot-ai/testkit/fixtures';
import { CronAdd, ensureMainAgent, IAgentLifecycleService, IEventDispatcher, IProjectService, IProjectTrustStore, ISessionManager, ISessionContext, MAIN_AGENT_ID } from '@moonshot-ai/agent-core-v2';
import { IFlagService } from '@moonshot-ai/agent-core-v2/app/flag/flag';
import { createDashboardWidget, type Dashboard } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboard';
import { call, say } from '@moonshot-ai/testkit/model';
import { kapFixtures, type KapFixtures } from '@moonshot-ai/testkit/vitest';
import { expect, it, test as base, vi } from 'vitest';
import { startServer, type RunningServer } from '../src/start';
import { authHeaders } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';
import { PRODUCT_DEFAULT_READ_MODEL, settleSessionIndexReadModel } from './helpers/readModel';

it('serves editable presets, rejects stale clients and requires workspace-backed conversation grants', async () => {
  const home = await createTestHome('dashboard-routes');
  const server = await startServer({ host: '127.0.0.1', port: 0, hostIdentity: TEST_HOST_IDENTITY, homeDir: home.home, logLevel: 'silent' });
  try {
    const base = `http://127.0.0.1:${server.port}/api/v1`;
    const headers = authHeaders(server);
    const get = async <T>(path: string) => (await fetch(base + path, { headers })).json() as Promise<{ code: number; data: T }>;
    const post = async <T>(path: string, body: unknown) => (await fetch(base + path, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).json() as Promise<{ code: number; data: T }>;
    const initial = await get<{ items: Dashboard[] }>('/dashboards');
    expect(initial.code).toBe(0);
    expect(initial.data.items).toHaveLength(1);
    const board = initial.data.items[0]!;
    expect(board).toMatchObject({ title: '证券观察', preset: { id: 'securities' } });
    const path = `/dashboards/${board.id}`;
    board.title = 'My research';
    board.widgets[1]!.config.symbols = [];
    const saved = await post<Dashboard>(path, { expected_revision: 0, dashboard: board });
    expect(saved.code).toBe(0);
    expect(saved.data.revision).toBe(1);
    expect((await post(path, { expected_revision: 0, dashboard: board })).code).toBe(40947);
    expect((await get<Dashboard>(path)).data.title).toBe('My research');
    const invalid = structuredClone(saved.data);
    invalid.placements[0]!.widget_id = randomUUID();
    expect((await post(path, { expected_revision: 1, dashboard: invalid })).code).toBe(40001);
    const project = await server.core.accessor.get(IProjectService).create({ root: home.workspace });
    const session = await server.core.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: home.workspace, ensureMainAgent: false });
    const bound = { ...saved.data, execution_workspace_id: project.id };
    expect((await post(path, { expected_revision: 1, dashboard: bound })).code).toBe(0);
    const grant = { session_id: session.accessor.get(ISessionContext).sessionId, workspace_id: project.id, target: { widget_id: bound.widgets[0]!.id, widget_revision: bound.widgets[0]!.revision } };
    const trust = server.core.accessor.get(IProjectTrustStore).forProject(project);
    await trust.untrust();
    expect((await post(`${path}:grant`, grant)).code).toBe(40304);
    await trust.trust();
    expect((await post(`${path}:grant`, grant)).code).toBe(0);
    expect((await post(`${path}:delete`, { expected_revision: 1 })).code).toBe(40947);
    expect((await post(`${path}:delete`, { expected_revision: 2 })).code).toBe(0);
    expect((await get<{ items: Dashboard[] }>('/dashboards')).data.items).toEqual([]);
    expect((await get(path)).code).toBe(40425);
  } finally {
    await server.close();
    await home.remove();
  }
});

it('isolates project dashboards and global boards with private bindings by caller visibility', async () => {
  const home = await createTestHome('dashboard-visibility');
  const server = await startServer({ host: '127.0.0.1', port: 0, hostIdentity: TEST_HOST_IDENTITY, homeDir: home.home, logLevel: 'silent' });
  try {
    server.core.accessor.get(IFlagService).setConfigOverrides({ custom_dashboard: false });
    const project = await server.core.accessor.get(IProjectService).create({ root: home.workspace, clientKind: 'vscode' });
    const request = async <T>(client: string, path: string, body?: object) => {
      const response = await fetch(`http://127.0.0.1:${server.port}/api/v1${path}`, {
        method: body ? 'POST' : 'GET',
        headers: authHeaders(server, { 'x-kimi-caller-client-kind': client, 'content-type': 'application/json' }),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return response.json() as Promise<{ code: number; data: T }>;
    };
    const created = await request<Dashboard>('vscode', '/dashboards', { title: 'Private workspace', preset: false, workspace_id: project.id });
    expect(created.code).toBe(0);
    const path = `/dashboards/${created.data.id}`;
    const visible = await request<{ items: Dashboard[] }>('desktop', '/dashboards');
    expect(visible.data.items).toHaveLength(1);
    expect(visible.data.items[0]).toMatchObject({ title: '证券观察', preset: { id: 'securities' } });
    expect(visible.data.items.map(item => item.id)).not.toContain(created.data.id);
    expect((await request('desktop', path)).code).toBe(40425);
    expect((await request('desktop', path, { dashboard: created.data, expected_revision: 0 })).code).toBe(40425);
    expect((await request('desktop', `${path}:delete`, { expected_revision: 0 })).code).toBe(40425);
    expect((await request<Dashboard>('vscode', path)).data).toEqual(created.data);
    const global = await request<Dashboard>('vscode', '/dashboards', { title: 'Private source', preset: false });
    const widget = createDashboardWidget('html', 'Private file');
    widget.config.html = '<p>Private report</p>';
    widget.config.data_slots = [{ id: 'report', kind: 'file', workspace_id: project.id, path: 'report.json' }];
    global.data.widgets.push(widget);
    const saved = await request<Dashboard>('vscode', `/dashboards/${global.data.id}`, { dashboard: global.data, expected_revision: 0 });
    expect(saved.code).toBe(0);
    expect((await request('desktop', `/dashboards/${global.data.id}`)).code).toBe(40425);
  } finally { await server.close(); await home.remove(); }
});

const editTest = base.extend<KapFixtures<RunningServer>>(kapFixtures({
  startServer,
  env: PRODUCT_DEFAULT_READ_MODEL,
  serverOptions: { clientKind: 'desktop' },
}));

editTest('edits the granted existing widget through a model tool call and rejects a different conversation', { timeout: 30000 }, async ({ kap, model }) => {
  const session = await kap.createSession();
  const project = await kap.server.core.accessor.get(IProjectService).get(session.workspace_id);
  await kap.server.core.accessor.get(IProjectTrustStore).forProject(project!).trust();
  const created = await kap.rest.post<Dashboard>('/api/v1/dashboards', { title: 'Research', preset: false, workspace_id: session.workspace_id });
  const widget = createDashboardWidget('note', 'Notes');
  widget.config.text = 'Before';
  created.widgets.push(widget);
  const path = `/api/v1/dashboards/${created.id}`;
  const board = await kap.rest.post<Dashboard>(path, { expected_revision: 0, dashboard: created });
  await kap.rest.post(`${path}:grant`, { session_id: session.id, workspace_id: session.workspace_id, target: { widget_id: widget.id, widget_revision: board.widgets[0]!.revision } });
  model.script(call('EditDashboard', { dashboard_id: board.id, widget_id: widget.id, action: 'update_widget', expected_revision: board.revision, config: { text: 'After' } }), say('Updated the selected card.'));
  await kap.prompt(session.id, 'Update the selected note.', { permissionMode: 'yolo' });
  await kap.waitIdle(session.id);
  const saved = await kap.rest.get<Dashboard>(path);
  expect(saved.revision).toBe(board.revision + 1);
  expect(saved.widgets).toHaveLength(1);
  expect(saved.widgets[0]).toMatchObject({ id: widget.id, revision: board.widgets[0]!.revision + 1, config: { text: 'After' }, previous: { config: { text: 'Before' } } });
  const unrelated = await kap.createSession();
  model.script(call('EditDashboard', { dashboard_id: board.id, widget_id: widget.id, action: 'update_widget', expected_revision: saved.revision, config: { text: 'Unauthorized' } }), say('No dashboard access.'));
  await kap.prompt(unrelated.id, 'Try editing the other conversation card.', { permissionMode: 'yolo' });
  await kap.waitIdle(unrelated.id);
  expect(await kap.rest.get<Dashboard>(path)).toEqual(saved);
  expect(model.requests('main').at(-1)?.texts('tool').join('\n')).toContain('no permission');
});

editTest('applies conversational chart changes and rollback after watchlist and range overrides', { timeout: 30000 }, async ({ kap, model }) => {
  const session = await kap.createSession();
  const project = await kap.server.core.accessor.get(IProjectService).get(session.workspace_id);
  await kap.server.core.accessor.get(IProjectTrustStore).forProject(project!).trust();
  const created = await kap.rest.post<Dashboard>('/api/v1/dashboards', { title: 'Chart research', preset: true, workspace_id: session.workspace_id });
  const chart = created.widgets.find(widget => widget.kind === 'candles')!;
  const placement = created.placements.find(item => item.widget_id === chart.id)!;
  placement.view = { symbol: 'usAAPL', period: '60' };
  const path = `/api/v1/dashboards/${created.id}`;
  let board = await kap.rest.post<Dashboard>(path, { expected_revision: 0, dashboard: created });
  await kap.rest.post(`${path}:grant`, { session_id: session.id, workspace_id: session.workspace_id, target: { widget_id: chart.id, widget_revision: chart.revision } });
  model.script(call('EditDashboard', { dashboard_id: board.id, widget_id: chart.id, action: 'update_widget', expected_revision: board.revision, config: { symbols: ['sh600519'], period: '150' } }), say('Applied the chart settings.'));
  await kap.prompt(session.id, 'Return to the configured security and 150 days.', { permissionMode: 'yolo' });
  await kap.waitIdle(session.id);
  board = await kap.rest.get<Dashboard>(path);
  expect(board.placements.find(item => item.id === placement.id)!.view).toEqual({});
  model.script(call('EditDashboard', { dashboard_id: board.id, widget_id: chart.id, action: 'update_widget', expected_revision: board.revision, config: { symbols: ['sz300750'], period: '300' } }), say('Updated the selected chart.'));
  await kap.prompt(session.id, 'Change the selected chart to the requested security and 300 days.', { permissionMode: 'yolo' });
  await kap.waitIdle(session.id);
  const saved = await kap.rest.get<Dashboard>(path);
  expect(saved.widgets.find(widget => widget.id === chart.id)!.config).toMatchObject({ symbols: ['sz300750'], period: '300' });
  expect(saved.placements.find(item => item.id === placement.id)!.view).toEqual({});
  expect(saved.widgets.filter(widget => widget.id !== chart.id)).toEqual(board.widgets.filter(widget => widget.id !== chart.id));
  saved.placements.find(item => item.id === placement.id)!.view = { symbol: 'usAAPL', period: '60' };
  const selected = await kap.rest.post<Dashboard>(path, { expected_revision: saved.revision, dashboard: saved });
  model.script(call('EditDashboard', { dashboard_id: board.id, widget_id: chart.id, action: 'rollback_widget', expected_revision: selected.revision }), say('Restored the selected chart.'));
  await kap.prompt(session.id, 'Restore the previous chart configuration.', { permissionMode: 'yolo' });
  await kap.waitIdle(session.id);
  const restored = await kap.rest.get<Dashboard>(path);
  expect(restored.widgets.find(widget => widget.id === chart.id)!.config).toMatchObject({ symbols: ['sh600519'], period: '150' });
  expect(restored.placements.find(item => item.id === placement.id)!.view).toEqual({});
});

editTest('advertises dashboard tools without an experimental flag', async ({ kap, model }) => {
  vi.stubEnv('KIMI_CODE_EXPERIMENTAL_CUSTOM_DASHBOARD', '0');
  const session = await kap.createSession();
  model.script(say('Hello.'));
  await kap.prompt(session.id, 'Hello');
  await kap.waitIdle(session.id);
  expect(model.requests('main')[0]?.tools).toContain('EditDashboard');
});

const cliTest = base.extend<KapFixtures<RunningServer>>(kapFixtures({
  startServer,
  env: PRODUCT_DEFAULT_READ_MODEL,
}));

cliTest('keeps EditDashboard out of ordinary CLI model requests', async ({ kap, model }) => {
  const session = await kap.createSession();
  model.script(say('Hello.'));
  await kap.prompt(session.id, 'Hello');
  await kap.waitIdle(session.id);
  expect(model.requests('main')[0]?.tools).not.toContain('EditDashboard');
});

it('authorizes exact file and task bindings over KAP and returns idempotent task run identities', { timeout: 30000 }, async () => {
  for (const [key, value] of Object.entries(PRODUCT_DEFAULT_READ_MODEL)) vi.stubEnv(key, value);
  vi.stubEnv('KIMI_CRON_MANUAL_TICK', '1');
  const home = await createTestHome('dashboard-binding-routes');
  const server = await startServer({ host: '127.0.0.1', port: 0, hostIdentity: TEST_HOST_IDENTITY, homeDir: home.home, logLevel: 'silent' });
  try {
    const project = await server.core.accessor.get(IProjectService).create({ root: home.workspace });
    const trust = server.core.accessor.get(IProjectTrustStore).forProject(project);
    await trust.trust();
    await writeFile(join(home.workspace, 'report.json'), '{"count":3}');
    const session = await server.core.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: home.workspace, sessionId: 'bound-session', clientKind: 'cli' });
    await ensureMainAgent(session);
    const dispatcher = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID)!.accessor.get(IEventDispatcher);
    await dispatcher.dispatch(new CronAdd({ task: { id: 'abcd0123', cron: '0 0 1 1 *', prompt: 'Produce the selected report', createdAt: Date.now() } }));
    await dispatcher.flush();
    await settleSessionIndexReadModel(server);
    const url = `http://127.0.0.1:${server.port}/api/v1`;
    const post = async <T = unknown>(path: string, body: object) => {
      const response = await fetch(url + path, {
        method: 'POST', headers: authHeaders(server, { 'content-type': 'application/json', 'x-kimi-caller-client-kind': 'cli' }), body: JSON.stringify(body),
      });
      expect(response.status).toBe(200);
      return response.json() as Promise<{ code: number; data: T }>;
    };
    const created = await post<Dashboard>('/dashboards', { title: 'Bound reports', preset: false });
    expect(created.code).toBe(0);
    const widget = createDashboardWidget('html', 'Report');
    widget.config.html = '<p>Report</p>';
    widget.config.data_slots = [
      { id: 'report', kind: 'file', workspace_id: project.id, path: 'report.json' },
      { id: 'refresh', kind: 'task', workspace_id: project.id, session_id: 'bound-session', task_id: 'abcd0123' },
    ];
    created.data.widgets.push(widget);
    const path = `/dashboards/${created.data.id}`;
    const saved = await post<Dashboard>(path, { expected_revision: 0, dashboard: created.data });
    expect(saved.code).toBe(0);
    const slot = `${path}/widgets/${widget.id}/slots/`;
    expect((await post(slot + 'report:read', {})).code).toBe(40304);
    expect((await post(slot + 'report:authorize', { expected_revision: saved.data.revision })).code).toBe(0);
    expect(await post(slot + 'report:read', {})).toMatchObject({ code: 0, data: { kind: 'file', file: {
      path: 'report.json', content: '{"count":3}', encoding: 'utf-8', is_binary: false, truncated: false,
    } } });
    expect((await post(slot + 'report:submit', { idempotency_key: 'wrong-kind', expected_widget_revision: saved.data.widgets[0]!.revision })).code).toBe(40001);
    expect((await post(slot + 'refresh:submit', { idempotency_key: 'before-authorize', expected_widget_revision: saved.data.widgets[0]!.revision })).code).toBe(40304);
    expect((await post(slot + 'refresh:authorize', { expected_revision: saved.data.revision })).code).toBe(0);
    expect((await post(slot + 'refresh:submit', { idempotency_key: 'missing-confirmation' })).code).toBe(40001);
    expect((await post(slot + 'refresh:submit', { idempotency_key: 'wrong-confirmation', expected_widget_revision: saved.data.widgets[0]!.revision + 1 })).code).toBe(40947);
    const [first, duplicate] = await Promise.all([
      post<{ run_id: string }>(slot + 'refresh:submit', { idempotency_key: 'example-request', expected_widget_revision: saved.data.widgets[0]!.revision }),
      post<{ run_id: string }>(slot + 'refresh:submit', { idempotency_key: 'example-request', expected_widget_revision: saved.data.widgets[0]!.revision }),
    ]);
    expect(first).toMatchObject({ code: 0, data: { run_id: expect.any(String) } });
    expect(duplicate).toEqual(expect.objectContaining({ code: 0, data: first.data }));
    expect(Object.keys(first.data)).toEqual(['run_id']);
    expect(await post(slot + 'refresh:read', {})).toMatchObject({ code: 0, data: { kind: 'task', task: {
      workspace_id: project.id, session_id: 'bound-session', task_id: 'abcd0123', latest_execution: { execution_id: first.data.run_id },
    } } });
    await trust.untrust();
    expect((await post(slot + 'report:read', {})).code).toBe(40304);
    expect((await post(slot + 'refresh:submit', { idempotency_key: 'revoked', expected_widget_revision: saved.data.widgets[0]!.revision })).code).toBe(40304);
  } finally {
    await server.close();
    await home.remove();
  }
});
