import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createTestHome, deferred } from '@moonshot-ai/testkit/fixtures';
import { IMarketDataSource, IProjectService, IProjectTrustStore, type MarketDataSource, type MarketSecurityBinding } from '@moonshot-ai/agent-core-v2';
import { expect, it, vi } from 'vitest';
import { startServer } from '../src/start';
import { authHeaders } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';

it('isolates workspace runs, checks trust for writes and serves committed evidence across requests', async () => {
  const home = await createTestHome('market-routes');
  const held = deferred();
  const binding: MarketSecurityBinding = {
    securityCode: 'EX', marketTimezone: 'Asia/Shanghai', currency: 'CNY', unit: 'share',
    adjustment: 'unadjusted', adapterId: 'example', dataSourceName: 'example', actualSource: 'example',
  };
  const rawCsv = Buffer.from('证券,close\r\nEX,10.00\r\n');
  const source: MarketDataSource = {
    resolveSecurity: async () => binding,
    query: async (_workspace, _binding, tradeDate) => {
      await held.promise;
      const record = { ...binding, tradeDate, close: '10.00', finalized: true };
      return { rawCsv, responseText: 'response', queryParameters: { tradeDate }, candidates: [{
        ...record, evidence: Object.fromEntries(Object.keys(record).map((field) => [field, { kind: 'record', reference: field }])),
      }] };
    },
  };
  const server = await startServer({ host: '127.0.0.1', port: 0, hostIdentity: TEST_HOST_IDENTITY,
    homeDir: home.home, logLevel: 'silent', seeds: [[IMarketDataSource, source]] });
  try {
    const projects = server.core.accessor.get(IProjectService);
    const specification = await (await fetch('http://127.0.0.1:' + server.port + '/openapi.json', { headers: authHeaders(server) })).json() as { paths: Record<string, unknown> };
    expect(Object.keys(specification.paths).filter((path) => path.includes('market-cards'))).toContain('/api/v1/workspaces/{workspace_id}/market-cards/{card_id}:refresh');
    const project = await projects.create({ root: home.workspace });
    const second = join(home.workspace, 'second');
    await mkdir(second);
    const other = await projects.create({ root: second });
    const base = 'http://127.0.0.1:' + server.port + '/api/v1/workspaces/';
    const url = base + project.id + '/market-cards';
    const input = { security_code: 'EX', requested_date: '2026-12-07', adjustment: 'unadjusted', idempotency_key: 'create' };
    const headers = authHeaders(server);
    const get = async <T = unknown>(path: string) => (await fetch(path, { headers })).json() as Promise<{ code: number; data: T }>;
    const post = async (path: string, body: unknown, signal?: AbortSignal) => (await fetch(path, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
    })).json() as Promise<{ code: number; data: { run_id: string; card: { card_id: string } } }>;
    expect(((await (await fetch(url)).json()) as { code: number }).code).not.toBe(0);
    const trust = server.core.accessor.get(IProjectTrustStore).forProject(project);
    await trust.untrust();
    expect((await post(url, input)).code).toBe(40303);
    await trust.trust();
    for (const key of ['path', 'api_name', 'source_session_id']) {
      expect((await post(url, { ...input, [key]: 'injected' })).code).toBe(40001);
    }
    const controller = new AbortController();
    const accepted = await post(url, input, controller.signal);
    expect(accepted.code).toBe(0);
    controller.abort();
    const card = url + '/' + accepted.data.card.card_id;
    const run = card + '/runs/' + accepted.data.run_id;
    expect((await get<{ state: string }>(run)).data.state).toBe('running');
    held.resolve();
    await vi.waitFor(async () => expect((await get<{ state: string }>(run)).data.state).toBe('success'));
    expect((await post(card + ':refresh', { idempotency_key: 'again', path: 'injected' })).code).toBe(40001);
    expect((await fetch(card + ':other', { method: 'POST', headers })).status).toBe(404);
    const refreshed = await post(card + ':refresh', { idempotency_key: 'again' });
    expect(refreshed.code).toBe(0);
    await vi.waitFor(async () => expect((await get<{ last_success: { run_id: string } }>(card)).data.last_success.run_id).toBe(refreshed.data.run_id));
    await trust.untrust();
    expect((await post(card + ':refresh', { idempotency_key: 'denied' })).code).toBe(40303);
    expect((await get<{ items: unknown[] }>(url)).data.items).toHaveLength(1);
    const artifact = await fetch(run + '/artifacts/raw', { headers });
    expect(artifact.headers.get('content-type')).toContain('text/csv');
    expect(artifact.headers.get('content-disposition')).toContain('raw.csv');
    expect(Buffer.from(await artifact.arrayBuffer())).toEqual(rawCsv);
    expect((await fetch(run + '/artifacts/raw?path=injected', { headers })).status).toBe(400);
    const missing = await fetch(card + '/runs/' + randomUUID() + '/artifacts/table', { headers });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 40424, request_id: expect.any(String) });
    expect((await fetch(run + '/artifacts/path', { headers })).status).toBe(400);
    expect((await get(base + 'absent/market-cards')).code).toBe(40410);
    expect((await get(base + other.id + '/market-cards/' + accepted.data.card.card_id)).code).toBe(40424);
    expect((await get(card + '/runs/' + randomUUID())).code).toBe(40424);
  } finally {
    held.resolve();
    await server.close();
    await home.remove();
  }
});
