import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { startServer, type RunningServer } from '../src';
import { authHeaders } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';

const session = {
  id: 'sesn_example',
  title: 'Research',
  status: 'idle',
  agent_id: 'agent_example',
  environment_id: 'env_example',
  metadata: { kimi_code_chat: '1' },
  updated_at: '2026-01-01T00:00:00Z',
};

const initialAgent = {
  id: 'agent_configurable', name: 'Research Agent', scope: 'project', version: '1', system: 'Example instructions',
  skills: [{ skill_id: 'skill_default', version: '1' }],
  plugins: [{ plugin_id: 'document-search', version: '1' }, { plugin_id: 'plg_project', version: 'latest' }],
};

describe('Hosted Chat', () => {
  let home: string;
  let server: RunningServer;
  let origin: string;
  let realFetch: typeof fetch;
  let sessionUpdatedAt: string;
  let historyCursor: string;
  let sessionStatus: 'idle' | 'running';
  let recordedEvents: Array<{ id: string; type: string; data: Record<string, unknown> }>;
  let openRecording: (cursor: string) => Response;
  const upstream: Array<{ path: string; method: string; headers: Headers; body?: unknown }> = [];

  beforeAll(async () => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT', undefined);
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_ON_START', '0');
    home = await mkdtemp(join(tmpdir(), 'kimi-hosted-chat-'));
    await startHostedServer();
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    realFetch = globalThis.fetch;
  });

  beforeEach(() => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT', undefined);
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    upstream.length = 0;
    sessionUpdatedAt = session.updated_at;
    historyCursor = 'cursor_example';
    sessionStatus = 'idle';
    recordedEvents = [
      { id: 'sevt_user', type: 'user.message', data: { content: [{ type: 'text', text: 'Analyze' }] } },
      { id: 'sevt_agent', type: 'agent.message', data: { content: [{ type: 'text', text: 'Done' }] } },
    ];
    openRecording = () => new Response(new ReadableStream<Uint8Array>());
    let agent = { ...initialAgent };
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== 'https://api.moonshot.cn') return realFetch(input, init);
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
      const headers = new Headers(init?.headers);
      upstream.push({ path: `${url.pathname}${url.search}`, method, headers, body });
      if (headers.get('authorization') === 'Bearer example-rejected') {
        return Response.json({ error: { message: 'Bad credential example-rejected' } }, { status: 401 });
      }
      if (url.pathname === '/v1/agents') return Response.json({ items: [{ id: 'agent_example', name: 'Research Agent' }] });
      if (url.pathname === '/v1/agents/agent_example') return Response.json({ ...initialAgent, id: 'agent_example', plugins: [] });
      if (url.pathname === '/v1/agents/agent_configurable' && method === 'GET') return Response.json(agent);
      if (url.pathname === '/v1/agents/agent_configurable' && method === 'PATCH') {
        agent = { ...agent, ...body as Partial<typeof initialAgent>, version: String(Number(agent.version) + 1) };
        return Response.json(agent);
      }
      if (url.pathname === '/v1/agents/agent_official' && method === 'GET') return Response.json({ ...initialAgent, id: 'agent_official', scope: 'official' });
      if (url.pathname === '/v1/environments') return Response.json({ items: [{ id: 'env_example', name: 'Cloud' }] });
      if (url.pathname === '/v1/skills') return Response.json({ items: [{ id: 'skill_extra', name: 'Analysis', description: 'Analyze data', status: 'active' }] });
      if (url.pathname === '/v1/plugins' && url.searchParams.get('scope') === 'official') return Response.json({ items: [{ id: 'document-search', scope: 'official' }] });
      if (url.pathname === '/v1/plugins') return Response.json({ items: [{ id: 'plg_extra', display_name: 'Search', description: 'Search data', status: 'active' }] });
      if (url.pathname === '/v1/sessions' && method === 'POST') return Response.json(session, { status: 201 });
      if (url.pathname === '/v1/sessions' && method === 'GET') return Response.json({ items: [session] });
      if (url.pathname === '/v1/sessions/sesn_example' && method === 'GET') return Response.json({ ...session, status: sessionStatus, updated_at: sessionUpdatedAt });
      if (url.pathname === '/v1/sessions/sesn_other' && method === 'GET') return Response.json({ ...session, id: 'sesn_other', metadata: {} });
      if (url.pathname === '/v1/sessions/sesn_example/events' && method === 'POST') return Response.json({ event_id: 'uevt_example' }, { status: 202 });
      if (url.pathname === '/v1/sessions/sesn_example/events' && method === 'GET') return Response.json({ items: recordedEvents, stream_cursor: historyCursor });
      if (url.pathname === '/v1/sessions/sesn_example/events/stream' && url.searchParams.get('include_deltas') !== 'true') {
        return openRecording(url.searchParams.get('cursor') ?? '');
      }
      if (url.pathname === '/v1/sessions/sesn_example/events/stream') return new Response('event: control\nid: cursor_example\ndata: {"cursor":"cursor_example"}\n\nid: cursor_next\nevent: agent.message\ndata: {"id":"sevt_next","type":"agent.message","data":{"content":[{"type":"text","text":"Next"}]}}\n\n', { headers: { 'content-type': 'text/event-stream' } });
      if (url.pathname === '/v1/files' && method === 'POST') return Response.json({ id: 'file_example' }, { status: 201 });
      if (url.pathname === '/v1/sessions/sesn_example/resources' && method === 'POST') return Response.json({ id: 'sres_example' }, { status: 201 });
      if (url.pathname === '/v1/sessions/sesn_example/filesystem' && method === 'GET') return Response.json({ items: [{ name: 'report.md', path: 'output/report.md', is_dir: false, size_bytes: 6 }] });
      if (url.pathname === '/v1/sessions/sesn_example/filesystem/raw' && method === 'GET') return new Response('Report', { headers: { 'content-type': 'text/plain' } });
      if (url.pathname === '/v1/artifacts' && method === 'GET') return Response.json({ items: [{ id: 'arti_example', session_id: 'sesn_example', name: 'final.md', path: '/workspace/final.md', mime_type: 'text/markdown', version: '2', size_bytes: 5, delivered_at: '2026-01-01T00:00:00Z' }] });
      if (url.pathname === '/v1/artifacts/arti_example' && method === 'GET') return Response.json({ id: 'arti_example', session_id: 'sesn_example', name: 'final.md', path: '/workspace/final.md', mime_type: 'text/markdown', version: '2', size_bytes: 5, delivered_at: '2026-01-01T00:00:00Z' });
      if (url.pathname === '/v1/artifacts/arti_other' && method === 'GET') return Response.json({ id: 'arti_other', session_id: 'sesn_other', name: 'other.md', path: '/workspace/other.md', mime_type: 'text/markdown', version: '1', size_bytes: 5, delivered_at: '2026-01-01T00:00:00Z' });
      if (url.pathname === '/v1/artifacts/arti_example/content' && method === 'GET') return new Response('Final', { headers: { 'content-type': 'text/markdown' } });
      return Response.json({ error: { message: 'Unexpected KHA request' } }, { status: 500 });
    });
  });

  afterAll(async () => {
    await server?.close();
    if (home) await rm(home, { recursive: true, force: true });
  });

  async function startHostedServer(): Promise<void> {
    server = await startServer({ hostIdentity: TEST_HOST_IDENTITY, host: '127.0.0.1', port: 0, homeDir: home, logLevel: 'silent' });
    origin = `http://${server.host}:${server.port}`;
  }

  async function call(path: string, method = 'GET', body?: unknown): Promise<Response> {
    return realFetch(`${origin}/api/v1/hosted-chat${path}`, {
      method,
      headers: authHeaders(server, body ? { 'content-type': 'application/json' } : {}),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function data<T>(response: Response): Promise<T> {
    const envelope = await response.json() as { data: T };
    return envelope.data;
  }

  it('provides Chat by default without an experimental flag', async () => {
    const config = await call('/config');
    expect(config.status).toBe(200);
    expect(await data(config)).toMatchObject({ configured: true, agents: [{ id: 'agent_example' }] });

    const meta = await realFetch(`${origin}/api/v1/meta`, { headers: authHeaders(server) });
    expect(meta.status).toBe(200);
    const metadata = await data<{ experimental_flags: Record<string, boolean>; experimental_features: Array<{ id: string }> }>(meta);
    expect(metadata.experimental_flags).not.toHaveProperty('hosted_chat');
    expect(metadata.experimental_features.some((feature) => feature.id === 'hosted_chat')).toBe(false);
  });

  it.each([undefined, '0'])('keeps Chat available with legacy config disabled and environment override %s', async (override) => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT', override);
    const updated = await realFetch(`${origin}/api/v1/config`, {
      method: 'POST',
      headers: authHeaders(server, { 'content-type': 'application/json' }),
      body: JSON.stringify({ experimental: { cli: { hosted_chat: false }, desktop: { hosted_chat: false } } }),
    });
    expect(updated.status).toBe(200);

    const config = await call('/config');
    expect(config.status).toBe(200);
    expect(await data(config)).toMatchObject({ configured: true, agents: [{ id: 'agent_example' }] });
    const sessions = await call('/sessions');
    expect(sessions.status).toBe(200);
    expect(await data(sessions)).toMatchObject({ items: [{ id: session.id }] });
  });

  it('creates a separate remote session, continues it, and restores real events', async () => {
    const config = await call('/config');
    expect(await data(config)).toMatchObject({ configured: true, agents: [{ id: 'agent_example' }] });

    const created = await call('/sessions', 'POST', { agent_id: 'agent_example', environment_id: 'env_example', title: 'Research' });
    expect((await data<{ id: string }>(created)).id).toBe(session.id);
    expect(upstream.find((entry) => entry.method === 'POST' && entry.path === '/v1/sessions')?.body).toEqual({
      agent_id: 'agent_example', environment_id: 'env_example', title: 'Research', metadata: { kimi_code_chat: '1' },
    });

    const sent = await call(`/sessions/${session.id}/messages`, 'POST', { text: 'Analyze', idempotency_key: '00000000-0000-4000-8000-000000000001' });
    expect((await data<{ event_id: string }>(sent)).event_id).toBe('uevt_example');
    expect(upstream.findLast((entry) => entry.path === '/v1/sessions/sesn_example/events' && entry.method === 'POST')?.headers.get('idempotency-key')).toBe('00000000-0000-4000-8000-000000000001');
    const history = await call(`/sessions/${session.id}/events`);
    expect(await data(history)).toMatchObject({ items: [{ type: 'user.message' }, { type: 'agent.message' }], stream_cursor: 'cursor_example' });
    const stopped = await call(`/sessions/${session.id}/interrupt`, 'POST', {});
    expect(stopped.status).toBe(200);
    expect(upstream.findLast((entry) => entry.path === '/v1/sessions/sesn_example/events' && entry.method === 'POST')?.body).toEqual({ events: [{ type: 'user.interrupt' }] });
    expect(upstream.every((entry) => entry.headers.get('authorization') === 'Bearer example-key' && entry.headers.get('kimi-api-version') === '2026-09-01-beta')).toBe(true);
  });

  it('streams from a recovery cursor and binds uploaded files to the owned Chat', async () => {
    const stream = await call(`/sessions/${session.id}/stream?cursor=cursor_example`);
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    expect(await stream.text()).toContain('sevt_next');
    expect(upstream.find((entry) => entry.path.startsWith('/v1/sessions/sesn_example/events/stream'))?.path).toContain('cursor=cursor_example');

    const form = new FormData();
    form.set('file', new File(['source'], 'source.txt', { type: 'text/plain' }));
    const upload = await realFetch(`${origin}/api/v1/hosted-chat/sessions/${session.id}/files`, {
      method: 'POST', headers: authHeaders(server), body: form,
    });
    expect(upload.status).toBe(200);
    expect(await data(upload)).toEqual({ id: 'file_example', name: 'source.txt' });
    expect(upstream.find((entry) => entry.path === '/v1/sessions/sesn_example/resources')?.body).toEqual({ type: 'file', file_id: 'file_example' });

    const files = await call(`/sessions/${session.id}/files`);
    expect((await data<{ items: Array<{ path: string }> }>(files)).items[0]?.path).toBe('output/report.md');
    const raw = await call(`/sessions/${session.id}/files/raw?path=output%2Freport.md`);
    expect(await raw.text()).toBe('Report');
    expect((await call('/sessions/sesn_other')).status).toBe(404);
  });

  it('lists durable artifacts and gates versioned content by session ownership', async () => {
    const artifacts = await call(`/sessions/${session.id}/artifacts`);
    expect((await data<{ items: Array<{ id: string }> }>(artifacts)).items[0]?.id).toBe('arti_example');
    const content = await call(`/sessions/${session.id}/artifacts/arti_example/content?version=2`);
    expect(await content.text()).toBe('Final');
    expect(upstream.findLast((entry) => entry.path.startsWith('/v1/artifacts/arti_example/content'))?.path).toContain('version=2');
    expect((await call(`/sessions/${session.id}/artifacts/arti_other/content`)).status).toBe(404);
  });

  it('adds selected authorized capabilities while preserving agent defaults', async () => {
    const created = await call('/sessions', 'POST', { agent_id: 'agent_example', environment_id: 'env_example', title: 'Research', skill_ids: ['skill_extra'], plugin_ids: ['plg_extra'] });
    expect(created.status).toBe(200);
    expect(upstream.findLast((entry) => entry.method === 'POST' && entry.path === '/v1/sessions')?.body).toMatchObject({
      agent_overrides: {
        skills: [{ skill_id: 'skill_default', version: '1' }, { skill_id: 'skill_extra' }],
        plugins: [{ plugin_id: 'plg_extra' }],
      },
    });
    const unavailable = await call('/sessions', 'POST', { agent_id: 'agent_example', environment_id: 'env_example', title: 'Research', skill_ids: ['skill_unknown'] });
    expect(unavailable.status).toBe(400);
  });

  it('loads and saves linked capabilities on the project agent with version checks', async () => {
    const path = '/agents/agent_configurable/capabilities';
    const loaded = { id: 'agent_configurable', editable: true, version: '1', skill_ids: ['skill_default'], plugin_ids: ['document-search', 'plg_project'] };
    expect(await data(await call(path))).toEqual(loaded);

    const saved = await call(path, 'PATCH', { version: '1', skill_ids: ['skill_default', 'skill_extra'], plugin_ids: ['document-search', 'plg_project', 'plg_extra'] });
    expect(saved.status).toBe(200);
    expect(await data(saved)).toEqual({ ...loaded, version: '2', skill_ids: ['skill_default', 'skill_extra'], plugin_ids: ['document-search', 'plg_project', 'plg_extra'] });
    expect(upstream.findLast((entry) => entry.method === 'PATCH')?.body).toEqual({
      version: '1',
      skills: [{ skill_id: 'skill_default', version: '1' }, { skill_id: 'skill_extra' }],
      plugins: [{ plugin_id: 'document-search' }, { plugin_id: 'plg_project', version: 'latest' }, { plugin_id: 'plg_extra' }],
    });

    expect((await call(path, 'PATCH', { version: '1', skill_ids: [] })).status).toBe(409);
    expect(upstream.filter((entry) => entry.method === 'PATCH')).toHaveLength(1);
    expect(await data(await call(path, 'PATCH', { version: '2', skill_ids: [] }))).toMatchObject({ version: '3', skill_ids: [], plugin_ids: ['document-search', 'plg_project', 'plg_extra'] });
    expect(upstream.findLast((entry) => entry.method === 'PATCH')?.body).toEqual({ version: '2', skills: [] });
  });

  it('shows official agent associations and rejects writes', async () => {
    const path = '/agents/agent_official/capabilities';
    expect(await data(await call(path))).toMatchObject({ editable: false, skill_ids: ['skill_default'], plugin_ids: ['document-search', 'plg_project'] });
    expect((await call(path, 'PATCH', { version: '1', skill_ids: [] })).status).toBe(403);
    expect(upstream.some((entry) => entry.method === 'PATCH')).toBe(false);
  });

  it('reopens history from local storage after restart and separates caches by key', async () => {
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-history');
    const historyPath = `/sessions/${session.id}/events`;
    expect(await data(await call('/sessions'))).toMatchObject({ items: [{ id: session.id }] });
    expect(await data(await call(historyPath))).toMatchObject({ session: { id: session.id }, stream_cursor: 'cursor_example' });
    expect(upstream.some((entry) => entry.path.startsWith('/v1/sessions/sesn_example/events?'))).toBe(true);

    await server.close();
    await startHostedServer();
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-history');
    upstream.length = 0;
    expect((await call('/sessions')).ok).toBe(true);
    expect(await data(await call(historyPath))).toMatchObject({ session: { id: session.id }, items: [{ id: 'sevt_user' }, { id: 'sevt_agent' }] });
    expect(upstream).toHaveLength(0);

    expect((await call(historyPath + '?refresh=1')).ok).toBe(true);
    expect(upstream.some((entry) => entry.path.startsWith('/v1/sessions/sesn_example/events?'))).toBe(true);

    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-other-history');
    upstream.length = 0;
    expect((await call(historyPath)).ok).toBe(true);
    expect(upstream.some((entry) => entry.path.startsWith('/v1/sessions/sesn_example/events?') && entry.headers.get('authorization') === 'Bearer example-other-history')).toBe(true);
  });

  it('records a turn without a browser and resumes at the saved cursor after a restart', async () => {
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-history-turn');
    const historyPath = `/sessions/${session.id}/events`;
    const connections: Array<{ cursor: string; controller: ReadableStreamDefaultController<Uint8Array> }> = [];
    openRecording = (cursor) => new Response(new ReadableStream<Uint8Array>({
      start: (controller) => { connections.push({ cursor, controller }); },
    }));
    const encoder = new TextEncoder();
    const frame = (cursor: string, id: string, type: string, data: Record<string, unknown>) =>
      `id: ${cursor}\r\nevent: ${type}\r\ndata: ${JSON.stringify({ id, type, data })}\r\n\r\n`;
    expect((await call(historyPath)).ok).toBe(true);
    expect((await call(`/sessions/${session.id}/messages`, 'POST', { text: 'Continue', idempotency_key: '00000000-0000-4000-8000-000000000002' })).ok).toBe(true);
    await vi.waitFor(() => expect(connections[0]?.cursor).toBe('cursor_example'));
    connections[0]!.controller.enqueue(encoder.encode(
      frame('cursor_user', 'sevt_continue', 'user.message', { content: 'Continue' })
      + frame('cursor_tool', 'sevt_tool', 'agent.tool_result', { tool_result: { content: [{ type: 'text', text: 'Source located' }] } })
      + frame('cursor_delta', 'sevt_delta', 'agent.delta', { kind: 'text', delta: 'Partial text' }),
    ));
    await vi.waitFor(async () => expect(await data(await call(historyPath))).toMatchObject({
      session: { status: 'running' }, stream_cursor: 'cursor_tool', items: [
        { id: 'sevt_user' }, { id: 'sevt_agent' }, { id: 'sevt_continue' }, { id: 'sevt_tool' },
      ],
    }));

    await server.close();
    upstream.length = 0;
    await startHostedServer();
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-history-turn');
    await vi.waitFor(() => expect(connections[1]?.cursor).toBe('cursor_tool'));
    expect(upstream.every((entry) => entry.path.includes('/events/stream'))).toBe(true);
    connections[1]!.controller.enqueue(encoder.encode(
      frame('cursor_tool', 'sevt_tool', 'agent.tool_result', {})
      + frame('cursor_answer', 'sevt_answer', 'agent.message', { content: 'Finished' })
      + frame('cursor_completed', 'sevt_idle', 'session.status', { status: 'idle' }),
    ));
    await vi.waitFor(async () => expect(await data(await call(historyPath))).toMatchObject({
      session: { status: 'idle' }, stream_cursor: 'cursor_completed', items: [
        { id: 'sevt_user' }, { id: 'sevt_agent' }, { id: 'sevt_continue' }, { id: 'sevt_tool' }, { id: 'sevt_answer' }, { id: 'sevt_idle' },
      ],
    }));
    expect(upstream.filter((entry) => entry.path.includes('/events/stream'))).toHaveLength(1);
  });

  it('re-reads KHA history once when the recording cursor is rejected', async () => {
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-history-expired');
    sessionStatus = 'running';
    const recoveryCursors: string[] = [];
    openRecording = (cursor) => {
      recoveryCursors.push(cursor);
      if (cursor === 'cursor_example') {
        historyCursor = 'cursor_rebuilt';
        recordedEvents.push({ id: 'sevt_rebuilt', type: 'user.message', data: { content: 'Recovered' } });
        return Response.json({ error: { message: 'Invalid cursor' } }, { status: 400 });
      }
      return new Response('id: cursor_done\nevent: session.status\ndata: {"id":"sevt_finished","type":"session.status","data":{"status":"idle"}}\n\n');
    };
    const historyPath = `/sessions/${session.id}/events`;
    expect((await call(historyPath)).ok).toBe(true);
    await vi.waitFor(async () => expect(await data(await call(historyPath))).toMatchObject({
      session: { status: 'idle' }, stream_cursor: 'cursor_done', items: [
        { id: 'sevt_user' }, { id: 'sevt_agent' }, { id: 'sevt_rebuilt' }, { id: 'sevt_finished' },
      ],
    }));
    expect(recoveryCursors).toEqual(['cursor_example', 'cursor_rebuilt']);
    expect(upstream.filter((entry) => entry.path.startsWith('/v1/sessions/sesn_example/events?'))).toHaveLength(2);
  });

  it('uses a locally saved KHA key for Chat after a restart and rejects an invalid replacement', async () => {
    expect(await data(await call('/credentials'))).toEqual({ source: 'environment' });
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', undefined);
    expect(await data(await call('/credentials'))).toEqual({ source: null });
    expect(await data(await call('/config'))).toMatchObject({ configured: false });
    expect((await call('/sessions')).status).toBe(503);

    const unauthenticated = await realFetch(`${origin}/api/v1/hosted-chat/credentials`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: 'example-saved' }),
    });
    expect(unauthenticated.status).toBe(401);
    expect(upstream).toHaveLength(0);

    const saved = await call('/credentials', 'PUT', { api_key: '  example-saved  ' });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    expect(await data(saved)).toEqual({ source: 'local' });
    const { mode } = await stat(join(home, 'credentials', 'kha-api-key'));
    expect(process.platform === 'win32' || (mode & 0o777) === 0o600).toBe(true);

    const rejected = await call('/credentials', 'PUT', { api_key: 'example-rejected' });
    expect(rejected.status).toBe(401);
    expect(await rejected.text()).not.toContain('example-rejected');
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    expect(await data(await call('/config'))).toMatchObject({ configured: true });
    expect(upstream.at(-1)?.headers.get('authorization')).toBe('Bearer example-saved');

    await server.close();
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', undefined);
    await startHostedServer();
    expect(await data(await call('/credentials'))).toEqual({ source: 'local' });
    expect(await data(await call('/sessions'))).toMatchObject({ items: [{ id: session.id }] });
    expect(upstream.at(-1)?.headers.get('authorization')).toBe('Bearer example-saved');
  });
});
