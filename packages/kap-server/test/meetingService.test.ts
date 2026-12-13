import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { startServer, type RunningServer } from '../src';
import { authHeaders } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';

describe('meeting service routes', () => {
  let upstream: Server;
  let upstreamUrl: string;
  let server: RunningServer | undefined;
  let home: string;
  let origin: string;
  let headers: Record<string, string>;

  beforeAll(async () => {
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_ON_START', '0');
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_INTERVAL_MS', '0');
    upstream = createServer((req, res) => {
      if (req.url?.startsWith('/meeting-service/admin/collections?')) {
        const query = new URL(req.url, 'http://127.0.0.1').searchParams;
        if (query.get('state') !== 'completed') {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'expected state=completed' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ meetings: [], total: 0, totalPages: 0, page: 1, pageSize: 20 }));
        return;
      }
      if (req.url?.startsWith('/meeting-service/admin/meetings')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ meetings: [], nextCursor: null }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const address = upstream.address();
    if (address === null || typeof address === 'string') throw new Error('upstream address missing');
    upstreamUrl = `http://127.0.0.1:${address.port}/meeting-service/`;
    home = await mkdtemp(join(tmpdir(), 'kimi-kap-meeting-'));
    server = await startServer({
      hostIdentity: TEST_HOST_IDENTITY,
      host: '127.0.0.1',
      port: 0,
      homeDir: home,
      logLevel: 'silent',
    });
    origin = `http://${server.host}:${server.port}`;
    headers = authHeaders(server);
  });

  afterAll(async () => {
    await server?.close();
    await new Promise<void>((resolve, reject) => upstream.close((error) => error ? reject(error) : resolve()));
    await rm(home, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('connect and list return JSON envelopes instead of empty bodies', async () => {
    const connect = await fetch(`${origin}/api/v1/meeting-service/connect`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ base_url: upstreamUrl, token: 'test-token' }),
    });
    expect(connect.status).toBe(200);
    expect(connect.headers.get('content-type')).toContain('application/json');
    const connected = await connect.json() as { code: number; data?: { connected?: boolean } };
    expect(connected.code).toBe(0);
    expect(connected.data?.connected).toBe(true);

    const list = await fetch(`${origin}/api/v1/meeting-service/meetings`, { headers });
    expect(list.status).toBe(200);
    expect(list.headers.get('content-type')).toContain('application/json');
    const listed = await list.json() as { code: number; data?: { meetings?: unknown[] } };
    expect(listed.code).toBe(0);
    expect(Array.isArray(listed.data?.meetings)).toBe(true);
  });
});
