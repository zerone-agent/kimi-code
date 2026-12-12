import { deferred } from '@moonshot-ai/testkit/fixtures';
import { describe, expect, it, vi } from 'vitest';
import { DashboardMarketData } from '#/app/dashboard/marketData';

const now = Date.parse('2026-12-12T08:00:00Z');

function quote(symbol = 'sh600519', values: Record<number, string> = {}) {
  const fields = Array<string>(86).fill('');
  const us = symbol.startsWith('us');
  const hk = symbol.startsWith('hk');
  Object.assign(fields, {
    0: us ? '200' : hk ? '100' : '1', 1: 'Example Security',
    2: us ? `${symbol.slice(2)}.OQ` : symbol.slice(2),
    3: '102', 4: '100', 5: '101', 6: '1000',
    30: us ? '2026-12-11 16:00:02' : hk ? '2026/12/11 16:08:42' : '20261211161459',
    31: '2', 32: '2', 33: '103', 34: '99', 45: '50',
    61: 'GP', 82: us ? 'USD' : hk ? 'HKD' : 'CNY', ...values,
  });
  return fields;
}

function quoteResponse(symbol = 'sh600519', values: Record<number, string> = {}) {
  return `v_${symbol}=${JSON.stringify(quote(symbol, values).join('~'))};`;
}

function setup() {
  const request = vi.fn<typeof fetch>();
  return { request, source: new DashboardMarketData({ fetch: request, now: () => now }) };
}

function requestUrl(input: Parameters<typeof fetch>[0] | undefined) {
  if (!(input instanceof URL)) throw new Error('Expected a URL request');
  return input;
}

function seriesResponse(symbol = 'sh600519', field = 'qfqday', rows: unknown[] = [
  ['2026-12-10', '101', '100', '103', '99', '1200'],
  ['2026-12-11', '101', '102', '103', '99', '1000'],
]) {
  const quoteSymbol = symbol.startsWith('us') ? symbol.replace(/\.OQ$/u, '') : symbol;
  return JSON.stringify({ code: 0, data: { [symbol]: { [field]: rows, qt: { [symbol]: quote(quoteSymbol) } } } });
}

describe('dashboard market data', () => {
  it('resolves searched securities through the quote identity and currency', async () => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response('v_hint="sh~600519~Example~ex~GP-A^hk~00700~Example~ex~GP^us~aapl.oq~Example~ex~GP^hk~13005~Warrant~w~QZ"'));
    request.mockResolvedValueOnce(new Response(['sh600519', 'hk00700', 'usAAPL'].map((symbol) => quoteResponse(symbol)).join('\n')));
    expect(await source.search('Example')).toEqual([
      { symbol: 'sh600519', name: 'Example Security', market: 'CN', exchange: 'SSE', currency: 'CNY', kind: 'stock' },
      { symbol: 'hk00700', name: 'Example Security', market: 'HK', exchange: 'HKEX', currency: 'HKD', kind: 'stock' },
      { symbol: 'usAAPL', name: 'Example Security', market: 'US', exchange: 'NASDAQ', currency: 'USD', kind: 'stock' },
    ]);
    expect(requestUrl(request.mock.calls[0]?.[0]).searchParams.get('q')).toBe('Example');
    expect(requestUrl(request.mock.calls[1]?.[0]).href).not.toContain('13005');
  });

  it('distinguishes no search results from a malformed or executable response', async () => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response('v_hint="N"'));
    expect(await source.search('no-match')).toEqual([]);
    request.mockResolvedValueOnce(new Response('v_hint="N";throw new Error("injected")'));
    await expect(source.search('bad-response')).rejects.toThrow('响应');
  });

  it('returns distinct market times, currency and share volumes without filling missing fields with zero', async () => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(
      quoteResponse('sh600519', { 45: '', 32: '' }) + quoteResponse('hk00700') + quoteResponse('usAAPL'),
    ));
    const values = await source.snapshots(['sh600519', 'hk00700', 'usAAPL']);
    expect(values.map((value) => [value.source_time, value.volume])).toEqual([
      ['2026-12-11T08:14:59.000Z', 100000],
      ['2026-12-11T08:08:42.000Z', 1000],
      ['2026-12-11T21:00:02.000Z', 1000],
    ]);
    expect(values[0]).toMatchObject({ market_cap: null, change_percent: null, fetched_at: new Date(now).toISOString() });
    expect(values[2]).toMatchObject({ market_cap: 5_000_000_000, source: 'Tencent Finance' });
  });

  it.each<Record<number, string>>([
    { 2: '600520' }, { 3: 'NaN' }, { 33: '98' }, { 30: '20260230140000' }, { 82: 'USD' },
  ])('rejects inconsistent quote identity, values, date or currency: %j', async (fields) => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(quoteResponse('sh600519', fields)));
    await expect(source.snapshots(['sh600519'])).rejects.toThrow();
  });

  it('deduplicates requests, keeps cached data immutable and does not cache failures', async () => {
    const { request, source } = setup();
    const pending = deferred<Response>();
    request.mockReturnValueOnce(pending.promise);
    const first = source.snapshots(['sh600519']);
    const second = source.snapshots(['sh600519']);
    pending.resolve(new Response(quoteResponse()));
    const [one, two] = await Promise.all([first, second]);
    one[0]!.price = 0;
    expect(two[0]?.price).toBe(102);
    expect((await source.snapshots(['sh600519']))[0]?.price).toBe(102);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockRejectedValueOnce(new Error('offline'));
    await expect(source.snapshots(['hk00700'])).rejects.toThrow();
    request.mockResolvedValueOnce(new Response(quoteResponse('hk00700')));
    expect((await source.snapshots(['hk00700']))[0]?.price).toBe(102);
  });

  it('lets one subscriber cancel without aborting another subscriber', async () => {
    const { request, source } = setup();
    const pending = deferred<Response>();
    request.mockReturnValueOnce(pending.promise);
    const controller = new AbortController();
    const cancelled = source.snapshots(['sh600519'], controller.signal);
    const waiting = source.snapshots(['sh600519']);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    pending.resolve(new Response(quoteResponse()));
    expect((await waiting)[0]?.price).toBe(102);
  });

  it.each([
    ['sh600519', 'sh600519', 'fqkline'],
    ['hk00700', 'hk00700', 'hkfqkline'],
    ['usAAPL', 'usAAPL.OQ', 'usfqkline'],
  ])('loads validated daily bars with the exact adjustment for %s', async (symbol, providerSymbol, endpoint) => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(quoteResponse(symbol)));
    request.mockResolvedValueOnce(new Response(seriesResponse(providerSymbol)));
    const result = await source.series(symbol, 60, 'forward');
    expect(result).toMatchObject({ security: { symbol }, adjustment: 'forward', bars: [
      { date: '2026-12-10', open: 101, close: 100, high: 103, low: 99 },
      { date: '2026-12-11', open: 101, close: 102, high: 103, low: 99 },
    ] });
    const url = requestUrl(request.mock.calls[1]?.[0]);
    expect(url.pathname).toBe(`/appstock/app/${endpoint}/get`);
    expect(url.searchParams.get('param')).toBe(`${providerSymbol},day,,,60,qfq`);
  });

  it('refuses an unadjusted series in response to a forward-adjusted request', async () => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(quoteResponse()));
    request.mockResolvedValueOnce(new Response(seriesResponse('sh600519', 'day')));
    await expect(source.series('sh600519', 60, 'forward')).rejects.toThrow('复权');
  });

  it.each(['us.INX', 'us.IXIC', 'hkHSI'])('supports index snapshots and unadjusted daily bars for %s', async (symbol) => {
    const { request, source } = setup();
    const identity = { 2: symbol.slice(2), 61: 'ZS' };
    request.mockResolvedValueOnce(new Response(quoteResponse(symbol, identity)));
    request.mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { [symbol]: {
      day: [['2026-12-10', '101', '100', '103', '99', '1200'], ['2026-12-11', '101', '102', '103', '99', '1000']],
      qt: { [symbol]: quote(symbol, identity), zhishu: { HSI: ['39', '2', '54'] } },
    } } })));
    const value = await source.series(symbol, 60, 'none');
    expect(value.security.kind).toBe('index');
    expect(value.volume_unit).toBe(symbol === 'hkHSI' ? 'currency' : 'shares');
    expect(requestUrl(request.mock.calls[1]?.[0]).pathname).toBe('/appstock/app/fqkline/get');
    const snapshot = (await source.snapshots([symbol]))[0]!;
    expect(snapshot.market_cap).toBeNull();
    expect(snapshot.volume).toBe(symbol === 'hkHSI' ? 10_000_000 : 1000);
    await expect(source.series(symbol, 60, 'forward')).rejects.toThrow('指数不适用复权');
  });

  it('uses New York daylight saving offset for summer market timestamps', async () => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(quoteResponse('usAAPL', { 30: '2026-06-01 16:00:00' })));
    expect((await source.snapshots(['usAAPL']))[0]?.source_time).toBe('2026-06-01T20:00:00.000Z');
  });

  it.each([
    [['2026-12-11', '101', '102', '100', '99', '1000']],
    [['2026-12-11', '101', '102', '103', '99', '-1']],
    [['2026-12-11', '101', '102', '103', '99', '1000'], ['2026-12-10', '101', '102', '103', '99', '1000']],
    [['2011-06-02', '101', '102', '103', '99', '1000'], ['2026-12-11', '101', '102', '103', '99', '1000']],
  ])('rejects invalid or discontinuous chart rows', async (...rows) => {
    const { request, source } = setup();
    request.mockResolvedValueOnce(new Response(quoteResponse()));
    request.mockResolvedValueOnce(new Response(seriesResponse('sh600519', 'qfqday', rows)));
    await expect(source.series('sh600519', 60, 'forward')).rejects.toThrow();
  });

  it('rejects invalid symbols before any outbound request', async () => {
    const { request, source } = setup();
    await expect(source.snapshots(['sh600519,usAAPL'])).rejects.toThrow();
    await expect(source.series('https://example.test', 60, 'none')).rejects.toThrow();
    await expect(source.series('sh600519', 0, 'none')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
