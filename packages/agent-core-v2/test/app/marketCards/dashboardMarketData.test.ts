import { writeFile } from 'node:fs/promises';
import { createDatasourceHistory, createDatasourceQuote } from '#/app/dashboard/datasourceHistory';
import { readWorkbenchQuery } from '#/app/custom-workbench/workbenchQueries';
import { deferred } from '@moonshot-ai/testkit/fixtures';
import { describe, expect, it, vi } from 'vitest';
import { DashboardMarketData, type MarketSeries } from '#/app/dashboard/marketData';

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

it('caches authorized history apart from public Tencent quotes and history', async () => {
  const { request, source } = setup();
  request.mockResolvedValueOnce(new Response(quoteResponse()));
  request.mockResolvedValueOnce(new Response(seriesResponse()));
  const read = vi.fn(async (): Promise<MarketSeries> => ({
    security: { symbol: 'sh600519', name: 'Example Security', market: 'CN', exchange: 'SSE', currency: 'CNY', kind: 'stock' },
    adjustment: 'forward',
    bars: [{ date: '2026-12-10', open: 100, high: 103, low: 99, close: 101, volume: 50 }, { date: '2026-12-11', open: 101, high: 103, low: 99, close: 102, volume: 60 }],
    volume_unit: 'shares', source: 'Kimi Datasource', source_time: '2026-12-11', fetched_at: new Date(now).toISOString(),
  }));
  const history = { workspaceId: 'example-workspace', read };
  expect((await source.series('sh600519', 2, 'forward', undefined, history)).source).toBe('Kimi Datasource');
  expect((await source.series('sh600519', 2, 'forward', undefined, history)).bars.at(-1)?.close).toBe(102);
  expect(read).toHaveBeenCalledTimes(1);
  expect((await source.snapshots(['sh600519']))[0]?.source).toBe('Tencent Finance');
  expect((await source.series('sh600519', 2, 'forward')).source).toBe('Tencent Finance');
});

it.each([
  ['sh600519', 'CN', 'SSE', 'CNY', '600519.SH'],
  ['hk00700', 'HK', 'HKEX', 'HKD', '0700.HK'],
  ['usAAPL', 'US', 'NASDAQ', 'USD', 'AAPL.O'],
] as const)('reads daily OHLCV for %s and checks the source ticker and currency', async (symbol, market, exchange, currency, ticker) => {
  let returnedCurrency: string = currency;
  const history = createDatasourceHistory({
    withTool: async (workspaceId, tool, signal, run) => {
      expect(workspaceId).toBe('example-workspace');
      expect(tool).toBe('call_data_source_tool');
      return run({ signal, call: async args => {
        const params = args['params'] as Record<string, string>;
        expect(params).toMatchObject({ ticker, interval: 'D', adjust: 'none' });
        await writeFile(params['file_path']!, [
          'open,high,low,close,volume,thscode,time,thsname_cn,thsname_en,currency',
          `100.0,103.0,99.0,102.0,60.0,${ticker},20261210,NA,NA,${returnedCurrency}`,
          `102.0,105.0,101.0,104.0,70.0,${ticker},20261211,NA,NA,${returnedCurrency}`,
        ].join('\n'));
        return { text: 'ok', pluginToolCallId: undefined, providerRequestId: undefined };
      } });
    },
  }, 'example-workspace');
  const security = { symbol, market, exchange, currency, kind: 'stock' as const, name: 'Example Security' };
  const result = await history(security, 2, 'none', now);
  expect(result).toMatchObject({ security, source: 'Kimi Datasource · stock_finance_data', source_time: '2026-12-11' });
  expect(result?.bars.at(-1)).toEqual({ date: '2026-12-11', open: 102, high: 105, low: 101, close: 104, volume: 70 });
  returnedCurrency = 'invalid';
  await expect(history(security, 2, 'none', now)).rejects.toThrow('security identity mismatch');
});

it('labels confirmed mainland quotes while preserving the Tencent fallback for uncovered symbols', async () => {
  const { request, source } = setup();
  const leaseCall = vi.fn(async (args: Record<string, unknown>) => {
    const params = args['params'] as Record<string, string>;
    expect(params['ticker']).toBe('600519.SH');
    await writeFile(params['file_path']!, 'ts_code,time,open,close,high,low,vol,amount,pct_change,pct_change_1m\n600519.SH,202612111500,102,102,102,102,147400,227290800,2,0.03\n');
    return { text: 'ok', pluginToolCallId: undefined, providerRequestId: undefined };
  });
  const read = createDatasourceQuote({
    withTool: async (_workspaceId, _tool, signal, run) => run({ signal, call: leaseCall }),
  }, 'example-workspace');
  request.mockResolvedValueOnce(new Response([quoteResponse('sh600519'), quoteResponse('hk00700')].join('\n')));
  const snapshots = await source.snapshots(['sh600519', 'hk00700'], undefined, { workspaceId: 'example-workspace', read });
  expect(snapshots.map(row => [row.security.symbol, row.price, row.change_percent, row.source_time, row.source])).toEqual([
    ['sh600519', 102, 2, '2026-12-11T07:00:00.000Z', 'Kimi Datasource · stock_finance_data'],
    ['hk00700', 102, 2, '2026-12-11T08:08:42.000Z', 'Tencent Finance'],
  ]);
  expect(leaseCall).toHaveBeenCalledTimes(1);
  const snapshot = await readWorkbenchQuery({
    withTool: async (_workspaceId, _tool, signal, run) => run({ signal, call: leaseCall }),
  }, 'example-workspace', { id: 'price', tool: 'kimi.quote', symbols: ['sh600519'] }, now);
  expect(snapshot.items).toEqual([{ symbol: 'sh600519', price: 102, change_percent: 2, source_time: '2026-12-11T07:00:00.000Z' }]);
  expect((await source.snapshots(['sh600519', 'hk00700']))[0]?.source).toBe('Tencent Finance');
});

it('refreshes arbitrary daily series via Kimi Datasource and rejects duplicate dates', async () => {
  const tickers: string[] = [];
  let mismatch = false;
  const refresh = () => readWorkbenchQuery({
    withTool: async (workspace, tool, signal, run) => {
      expect(workspace).toBe('example');
      expect(tool).toBe('call_data_source_tool');
      return run({ signal, call: async args => {
        const params = args['params'] as Record<string, string>;
        const ticker = params['ticker']!;
        tickers.push(ticker);
        expect(args).toMatchObject({ api_name: 'stock_finance_data_get_price', params: { interval: 'D', adjust: 'none' } });
        const rows = Array.from({ length: 30 }, (_, i) => {
          const day = mismatch && ticker === '399006.SZ' && i === 29 ? '20261129' : String(20261101 + i);
          return `100,110,98,105,123,${ticker},${day},CNY`;
        });
        await writeFile(params['file_path']!, ['open,high,low,close,volume,thscode,time,currency', ...rows].join('\n'));
        return { text: 'ok', pluginToolCallId: undefined, providerRequestId: undefined };
      } });
    },
  }, 'example', { id: 'watch', tool: 'kimi.history', symbols: ['sh000001', 'sz399001', 'sz399006', 'sh600519'], days: 20 }, now);
  const result = await refresh();
  expect(result.items.map(item => item.symbol)).toEqual(['sh000001', 'sz399001', 'sz399006', 'sh600519']);
  expect(tickers.toSorted()).toEqual(['000001.SH', '399001.SZ', '399006.SZ', '600519.SH']);
  expect(result.items[0]).toMatchObject({ symbol: 'sh000001', source_time: '2026-11-30' });
  expect(result.items[0]?.bars).toHaveLength(20);
  expect(result.items[0]?.bars?.at(-1)).toMatchObject({ date: '2026-11-30', close: 105 });
  mismatch = true;
  await expect(refresh()).rejects.toThrow('Duplicate Datasource dates');
  expect(tickers).toHaveLength(8);
});
