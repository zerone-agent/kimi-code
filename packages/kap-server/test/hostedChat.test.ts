import { mkdtemp, rm } from 'node:fs/promises';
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

describe('Hosted Chat', () => {
  let home: string;
  let server: RunningServer;
  let origin: string;
  let realFetch: typeof fetch;
  const upstream: Array<{ path: string; method: string; headers: Headers; body?: unknown }> = [];

  beforeAll(async () => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT', '1');
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_ON_START', '0');
    home = await mkdtemp(join(tmpdir(), 'kimi-hosted-chat-'));
    server = await startServer({ hostIdentity: TEST_HOST_IDENTITY, host: '127.0.0.1', port: 0, homeDir: home, logLevel: 'silent' });
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    origin = `http://${server.host}:${server.port}`;
    realFetch = globalThis.fetch;
  });

  beforeEach(() => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT', '1');
    vi.stubEnv('KIMI_HOSTED_AGENTS_API_KEY', 'example-key');
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== 'https://api.moonshot.cn') return realFetch(input, init);
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
      upstream.push({ path: `${url.pathname}${url.search}`, method, headers: new Headers(init?.headers), body });
      if (url.pathname === '/v1/agents') return Response.json({ items: [{ id: 'agent_example', name: 'Research Agent' }] });
      if (url.pathname === '/v1/agents/agent_example') return Response.json({ id: 'agent_example', name: 'Research Agent', skills: [{ skill_id: 'skill_default', version: '1' }], plugins: [] });
      if (url.pathname === '/v1/environments') return Response.json({ items: [{ id: 'env_example', name: 'Cloud' }] });
      if (url.pathname === '/v1/skills') return Response.json({ items: [{ id: 'skill_extra', name: 'Analysis', description: 'Analyze data', status: 'active' }] });
      if (url.pathname === '/v1/plugins') return Response.json({ items: [{ id: 'plg_extra', display_name: 'Search', description: 'Search data', status: 'active' }] });
      if (url.pathname === '/v1/sessions' && method === 'POST') return Response.json(session, { status: 201 });
      if (url.pathname === '/v1/sessions' && method === 'GET') return Response.json({ items: [session] });
      if (url.pathname === '/v1/sessions/sesn_example' && method === 'GET') return Response.json(session);
      if (url.pathname === '/v1/sessions/sesn_other' && method === 'GET') return Response.json({ ...session, id: 'sesn_other', metadata: {} });
      if (url.pathname === '/v1/sessions/sesn_example/events' && method === 'POST') return Response.json({ event_id: 'uevt_example' }, { status: 202 });
      if (url.pathname === '/v1/sessions/sesn_example/events' && method === 'GET') return Response.json({ items: [
        { id: 'sevt_user', type: 'user.message', data: { content: [{ type: 'text', text: 'Analyze' }] } },
        { id: 'sevt_agent', type: 'agent.message', data: { content: [{ type: 'text', text: 'Done' }] } },
      ], stream_cursor: 'cursor_example' });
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
});
