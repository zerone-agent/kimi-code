import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { startServer, type RunningServer } from '../src';
import { authHeaders } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';

describe('knowledge store routes', () => {
  let server: RunningServer | undefined;
  let home: string;
  let origin: string;
  let headers: Record<string, string>;

  beforeAll(async () => {
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_ON_START', '0');
    vi.stubEnv('KIMI_CODE_MODEL_CATALOG_REFRESH_INTERVAL_MS', '0');
    home = await mkdtemp(join(tmpdir(), 'kimi-kap-knowledge-'));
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
    await rm(home, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('round-trips meeting data to a local file under the Kimi home', async () => {
    const value = { items: [{ id: 'm1', title: '测试' }], activeId: 'm1' };
    const write = await fetch(`${origin}/api/v1/knowledge-store/meetings`, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    expect(write.status).toBe(200);
    const written = await write.json() as { code: number; data?: { ok?: boolean } };
    expect(written.code).toBe(0);
    expect(written.data?.ok).toBe(true);

    const onDisk = JSON.parse(await readFile(join(home, 'meetings', 'state.json'), 'utf8')) as typeof value;
    expect(onDisk).toEqual(value);

    const read = await fetch(`${origin}/api/v1/knowledge-store/meetings`, { headers });
    expect(read.status).toBe(200);
    const loaded = await read.json() as { code: number; data?: { data?: typeof value } };
    expect(loaded.code).toBe(0);
    expect(loaded.data?.data).toEqual(value);
  });

  it('writes library and team data to the knowledge folder and returns null for missing data', async () => {
    const value = { assets: [{ id: 'kb-1', scope: 'team' }], activeId: 'kb-1' };
    const write = await fetch(`${origin}/api/v1/knowledge-store/library`, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    expect(write.status).toBe(200);
    const onDisk = JSON.parse(await readFile(join(home, 'knowledge', 'library.json'), 'utf8')) as typeof value;
    expect(onDisk).toEqual(value);

    const missing = await fetch(`${origin}/api/v1/knowledge-store/references`, { headers });
    const loaded = await missing.json() as { code: number; data?: { data?: unknown } };
    expect(loaded.code).toBe(0);
    expect(loaded.data?.data).toBeNull();
  });

  it('rejects an unknown store kind', async () => {
    const read = await fetch(`${origin}/api/v1/knowledge-store/unknown`, { headers });
    expect(read.status).toBe(200);
    const loaded = await read.json() as { code: number };
    expect(loaded.code).not.toBe(0);
  });
});
