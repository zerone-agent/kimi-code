import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureMarketOutput, type KimiDatasourceConnection } from '#/app/marketCards/kimiDatasource';
import { parseMarketCsv } from '#/app/marketCards/marketCardCsv';
import { marketQueryDate } from '#/app/marketCards/marketCardData';
import { parseDashboardBar, parseDashboardQuoteTime, type MarketSeries, type MarketSnapshot, type Security } from './marketData';

function datasourceTicker(security: Security, allowIndex = false): string | undefined {
  if (security.kind === 'index' && (!allowIndex || security.market !== 'CN')) return;
  const code = security.symbol.slice(2);
  switch (security.exchange) {
    case 'SSE': return `${code}.SH`;
    case 'SZSE': return `${code}.SZ`;
    case 'HKEX': return `${code.replace(/^0+(?=\d{4}$)/u, '')}.HK`;
    case 'NASDAQ': return `${code}.O`;
    default: return undefined;
  }
}

export function createDatasourceHistory(connection: Pick<KimiDatasourceConnection, 'withTool'>, workspaceId: string, options?: { includeIndices: boolean; signal?: AbortSignal }) {
  return async (security: Security, days: number, adjustment: MarketSeries['adjustment'], now: number): Promise<MarketSeries | undefined> => {
    const ticker = datasourceTicker(security, options?.includeIndices && adjustment === 'none');
    if (!ticker || adjustment === 'backward') return;
    const timezone = security.market === 'US' ? 'America/New_York' : 'Asia/Shanghai';
    const today = marketQueryDate(new Date(now), timezone);
    const end = Date.parse(today) - 86400000;
    const start = new Date(end - Math.ceil(days * 1.65 + 14) * 86400000).toISOString().slice(0, 10);
    const endDate = new Date(end).toISOString().slice(0, 10);
    const timeout = AbortSignal.timeout(15000);
    return connection.withTool(workspaceId, 'call_data_source_tool', options?.signal ? AbortSignal.any([options?.signal, timeout]) : timeout, async lease => {
      const dir = await mkdtemp(join(await realpath(tmpdir()), 'kimi-dashboard-history-'));
      try {
        const output = await captureMarketOutput(dir);
        await lease.call({
          data_source_name: 'stock_finance_data',
          api_name: 'stock_finance_data_get_price',
          params: { ticker, interval: 'D', adjust: adjustment, start_date: start, end_date: endDate, format: 'json', file_path: output.requestedPath },
        });
        const [header, ...rows] = parseMarketCsv(await output.read());
        lease.signal.throwIfAborted();
        const fields = ['time', 'open', 'close', 'high', 'low', 'volume', 'thscode', 'currency'].map(field => header?.indexOf(field) ?? -1);
        if (fields.some(index => index < 0) || rows.length < 2) throw new Error('Incomplete Datasource history');
        const bars = rows.map(row => {
          const [date, open, close, high, low, volume, code, currency] = fields.map(index => row[index]);
          if (code !== ticker || currency !== security.currency || !date) throw new Error('Datasource security identity mismatch');
          const iso = date.replace(/^(\d{4})(\d{2})(\d{2})$/u, '$1-$2-$3');
          if (iso < start || iso > endDate) throw new Error('Datasource returned a bar outside the requested dates');
          return parseDashboardBar([iso, open, close, high, low, volume], 1);
        }).toSorted((a, b) => a.date.localeCompare(b.date)).slice(-days);
        if (new Set(bars.map(bar => bar.date)).size !== bars.length) throw new Error('Duplicate Datasource dates');
        return { security, adjustment, bars, volume_unit: 'shares', source: 'Kimi Datasource · stock_finance_data', source_time: bars.at(-1)!.date, fetched_at: new Date(now).toISOString() };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  };
}

export function createDatasourceQuote(connection: Pick<KimiDatasourceConnection, 'withTool'>, workspaceId: string, signal?: AbortSignal) {
  return async (fallback: Pick<MarketSnapshot, 'security'>, now: number): Promise<MarketSnapshot | undefined> => {
    const { security } = fallback;
    const ticker = datasourceTicker(security);
    if (security.market !== 'CN' || !ticker) return;
    const timeout = AbortSignal.timeout(10000);
    return connection.withTool(workspaceId, 'call_data_source_tool', signal ? AbortSignal.any([signal, timeout]) : timeout, async lease => {
      const dir = await mkdtemp(join(await realpath(tmpdir()), 'kimi-dashboard-quote-'));
      try {
        const output = await captureMarketOutput(dir);
        await lease.call({
          data_source_name: 'stock_finance_data',
          api_name: 'stock_finance_data_get_stock_realtime_price',
          params: { ticker, type: 'realtime_price', format: 'json', file_path: output.requestedPath },
        });
        const [header, ...rows] = parseMarketCsv(await output.read());
        lease.signal.throwIfAborted();
        const fields = ['ts_code', 'time', 'close', 'pct_change'].map(field => header?.indexOf(field) ?? -1);
        if (fields.some(index => index < 0) || rows.length !== 1) return;
        const [code, time, close, percent] = fields.map(index => rows[0]?.[index]);
        if (code !== ticker || !time || !/^\d{12}$/u.test(time) || !close || !percent || !/^-?\d+(?:\.\d+)?$/u.test(percent)) return;
        const price = Number(close);
        const changePercent = Number(percent);
        if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(changePercent)) return;
        const sourceTime = parseDashboardQuoteTime(time + '00', 'CN', now);
        return {
          security, price, change_percent: changePercent, change: null, open: null, high: null, low: null, previous_close: null,
          volume: null, volume_unit: 'shares', market_cap: null, source_time: sourceTime, fetched_at: new Date(now).toISOString(),
          source: 'Kimi Datasource · stock_finance_data',
        };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  };
}
