import type { ReadableStreamReadResult } from 'node:stream/web';
import { z } from 'zod';
import { createDecorator, type ServiceIdentifier } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { abortable } from '#/_base/utils/abort';
import { validMarketDate } from '#/app/marketCards/marketCardData';
import { LifecycleScope } from '#/app/scopes';
import { securitySymbolSchema } from './dashboard';

export interface Security {
  symbol: string;
  name: string;
  market: 'CN' | 'HK' | 'US';
  exchange: string;
  currency: string;
  kind: 'stock' | 'index';
}

export interface MarketSnapshot {
  security: Security;
  price: number | null;
  change: number | null;
  change_percent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previous_close: number | null;
  volume: number | null;
  volume_unit: 'shares' | 'currency';
  market_cap: number | null;
  source_time: string;
  fetched_at: string;
  source: string;
}

export interface DailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketSeries {
  security: Security;
  adjustment: 'none' | 'forward' | 'backward';
  bars: DailyBar[];
  volume_unit: 'shares' | 'currency';
  source: string;
  source_time: string;
  fetched_at: string;
}

export type DashboardHistoryReader = (security: Security, days: number, adjustment: MarketSeries['adjustment'], now: number) => Promise<MarketSeries | undefined>;

export type DashboardQuoteReader = (fallback: MarketSnapshot, now: number) => Promise<MarketSnapshot | undefined>;

export interface IDashboardMarketData {
  search(query: string, signal?: AbortSignal): Promise<Security[]>;
  snapshots(symbols: string[], signal?: AbortSignal, datasource?: { workspaceId: string; read: DashboardQuoteReader }): Promise<MarketSnapshot[]>;
  series(symbol: string, days: number, adjustment: MarketSeries['adjustment'], signal?: AbortSignal, history?: { workspaceId: string; read: DashboardHistoryReader }): Promise<MarketSeries>;
}

export const IDashboardMarketData: ServiceIdentifier<IDashboardMarketData> = createDecorator('dashboardMarketData');

interface ResolvedQuote {
  snapshot: MarketSnapshot;
  provider_symbol: string;
}

const source = 'Tencent Finance';
const maximumBytes = 2 * 1024 * 1024;
const numberPattern = /^-?\d+(?:\.\d+)?$/u;
const assignmentPattern = /^v_([A-Za-z0-9_.-]+)\s*=\s*("(?:[^"\\]|\\.)*")\s*;?\s*/u;
const seriesSchema = z.object({
  code: z.literal(0),
  data: z.record(z.string(), z.object({
    day: z.array(z.array(z.unknown())).optional(),
    qfqday: z.array(z.array(z.unknown())).optional(),
    hfqday: z.array(z.array(z.unknown())).optional(),
    qt: z.record(z.string(), z.unknown()),
  })),
});

export class DashboardMarketDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DashboardMarketDataError';
  }
}

function validateSymbol(symbol: string) {
  if (!securitySymbolSchema.safeParse(symbol).success) throw new DashboardMarketDataError('证券代码无效或市场暂不支持');
}

function parseAssignments(text: string) {
  const values = new Map<string, string>();
  let remaining = text.trim();
  while (remaining) {
    const match = assignmentPattern.exec(remaining);
    if (!match || values.has(match[1]!)) throw new DashboardMarketDataError('行情响应格式无效');
    const value: unknown = JSON.parse(match[2]!);
    if (typeof value !== 'string') throw new DashboardMarketDataError('行情响应格式无效');
    values.set(match[1]!, value);
    remaining = remaining.slice(match[0].length).trimStart();
  }
  return values;
}

function numeric(raw: string | undefined, minimum?: number): number | null {
  if (raw === undefined || raw.trim() === '' || raw === '--') return null;
  if (!numberPattern.test(raw)) throw new DashboardMarketDataError('行情数值无效');
  const value = Number(raw);
  if (!Number.isFinite(value) || (minimum !== undefined && value < minimum)) throw new DashboardMarketDataError('行情数值超出范围');
  return value;
}

function price(raw: string | undefined) {
  const value = numeric(raw, 0);
  return value === 0 ? null : value;
}

export function parseDashboardQuoteTime(raw: string | undefined, market: Security['market'], now: number) {
  const normalized = raw?.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/u, '$1-$2-$3 $4:$5:$6').replaceAll('/', '-');
  if (!normalized || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(normalized) || !validMarketDate(normalized.slice(0, 10))) {
    throw new DashboardMarketDataError('行情源时间无效');
  }
  const wallTime = Date.parse(normalized.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(wallTime) || new Date(wallTime).toISOString().slice(0, 19) !== normalized.replace(' ', 'T')) {
    throw new DashboardMarketDataError('行情源时间无效');
  }
  const timeZone = market === 'US' ? 'America/New_York' : 'Asia/Shanghai';
  const offsetText = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(wallTime)
    .find((part) => part.type === 'timeZoneName')?.value;
  const offset = /^GMT([+-])(\d{2}):(\d{2})$/u.exec(offsetText ?? '');
  if (!offset) throw new DashboardMarketDataError('行情源时区无法识别');
  const offsetMs = (Number(offset[2]) * 60 + Number(offset[3])) * 60_000 * (offset[1] === '+' ? 1 : -1);
  const time = wallTime - offsetMs;
  if (time > now + 300_000) throw new DashboardMarketDataError('行情源时间位于未来');
  return new Date(time).toISOString();
}

function readSecurity(symbol: string, fields: readonly string[]): Security {
  const rawCode = fields[2];
  const name = fields[1]?.trim();
  if (!name || name.length > 160 || !rawCode) throw new DashboardMarketDataError('行情缺少证券身份');
  const market = symbol.startsWith('us') ? 'US' : symbol.startsWith('hk') ? 'HK' : 'CN';
  const suffix = market === 'US' ? /\.(OQ|N|A|PS|PK)$/u.exec(rawCode)?.[1] : undefined;
  const code = suffix ? rawCode.slice(0, -suffix.length - 1) : rawCode;
  if (symbol.slice(2) !== code) throw new DashboardMarketDataError('行情响应证券与请求不一致');
  const kind = fields.includes('ZS') ? 'index' : fields.some((field) => /^GP(?:-|$)/u.test(field)) ? 'stock' : undefined;
  if (!kind) throw new DashboardMarketDataError('暂不支持该证券类型');
  const currency = ['CNY', 'HKD', 'USD'].find((candidate) => fields.includes(candidate));
  if (!currency || (market === 'CN' && currency !== 'CNY') || (market === 'US' && currency !== 'USD')) {
    throw new DashboardMarketDataError('行情币种缺失或与市场不一致');
  }
  const exchange = market === 'CN' ? symbol.startsWith('sh') ? 'SSE' : symbol.startsWith('sz') ? 'SZSE' : 'BSE'
    : market === 'HK' ? 'HKEX'
      : suffix === 'OQ' ? 'NASDAQ' : suffix === 'N' ? 'NYSE' : suffix === 'A' ? 'NYSE American'
        : suffix === 'PS' || suffix === 'PK' ? 'OTC' : kind === 'index' ? 'US Index' : undefined;
  if (!exchange) throw new DashboardMarketDataError('行情交易所无法识别');
  return { symbol, name, market, exchange, currency, kind };
}

function parseQuote(symbol: string, fields: readonly string[], now: number): ResolvedQuote {
  const security = readSecurity(symbol, fields);
  const current = price(fields[3]);
  const open = price(fields[5]);
  const high = price(fields[33]);
  const low = price(fields[34]);
  if (high !== null && low !== null && (high < low || [current, open].some((value) => value !== null && (value < low || value > high)))) {
    throw new DashboardMarketDataError('行情价格区间不一致');
  }
  const rawVolume = numeric(fields[6], 0);
  const rawMarketCap = security.kind === 'index' ? null : numeric(fields[45], 0);
  return {
    snapshot: {
      security, price: current, change: numeric(fields[31]), change_percent: numeric(fields[32]),
      open, high, low, previous_close: price(fields[4]),
      volume: rawVolume === null ? null : rawVolume * (security.market === 'CN' ? 100 : security.market === 'HK' && security.kind === 'index' ? 10_000 : 1),
      volume_unit: security.market === 'HK' && security.kind === 'index' ? 'currency' : 'shares',
      market_cap: rawMarketCap === null || rawMarketCap === 0 ? null : rawMarketCap * 100_000_000,
      source_time: parseDashboardQuoteTime(fields[30], security.market, now), fetched_at: new Date(now).toISOString(), source,
    },
    provider_symbol: security.market === 'US' ? `us${fields[2]}` : symbol,
  };
}

export function parseDashboardBar(row: readonly unknown[], multiplier: number): DailyBar {
  const [date, openText, closeText, highText, lowText, volumeText] = row;
  if (typeof date !== 'string' || !validMarketDate(date) || [openText, closeText, highText, lowText, volumeText].some((value) => typeof value !== 'string')) {
    throw new DashboardMarketDataError('日 K 数据格式无效');
  }
  const open = price(openText as string);
  const close = price(closeText as string);
  const high = price(highText as string);
  const low = price(lowText as string);
  const volume = numeric(volumeText as string, 0);
  if (open === null || close === null || high === null || low === null || volume === null || high < Math.max(open, close, low) || low > Math.min(open, close)) {
    throw new DashboardMarketDataError('日 K 价格或成交量无效');
  }
  return { date, open, high, low, close, volume: volume * multiplier };
}

export class DashboardMarketData {
  private readonly request: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, { expires: number; value: unknown }>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(options: { fetch?: typeof fetch; now?: () => number } = {}) {
    this.request = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
  }

  private async cached<T>(key: string, ttl: number, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const hit = this.cache.get(key);
    if (hit && hit.expires > this.now()) return structuredClone(hit.value) as T;
    let pending = this.pending.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = read().then((value) => {
        this.cache.delete(key);
        this.cache.set(key, { expires: this.now() + ttl, value });
        if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value!);
        return value;
      }).finally(() => { this.pending.delete(key); });
      this.pending.set(key, pending);
    }
    return structuredClone(await (signal ? abortable(pending, signal) : pending));
  }

  private async read(url: URL, encoding = 'utf-8') {
    try {
      const response = await this.request(url, {
        redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15_000),
        headers: { accept: 'application/json, text/plain, */*' },
      });
      if (!response.ok || !response.body) throw new DashboardMarketDataError('行情源暂时不可用');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const next: ReadableStreamReadResult<unknown> = await reader.read();
          if (next.done) break;
          const value = next.value;
          if (!(value instanceof Uint8Array)) throw new DashboardMarketDataError('行情响应字节无效');
          size += value.byteLength;
          if (size > maximumBytes) throw new DashboardMarketDataError('行情响应超过大小限制');
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
      return new TextDecoder(encoding, { fatal: true }).decode(Buffer.concat(chunks));
    } catch (error) {
      if (error instanceof DashboardMarketDataError) throw error;
      throw new DashboardMarketDataError('行情源请求失败，请稍后重试');
    }
  }

  private quotes(symbols: string[], signal?: AbortSignal) {
    for (const symbol of symbols) validateSymbol(symbol);
    if (symbols.length > 100) throw new DashboardMarketDataError('单次最多查询 100 个证券');
    const sorted = [...new Set(symbols)].toSorted();
    return this.cached(`quotes:${sorted.join(',')}`, 10_000, async () => {
      if (!sorted.length) return [];
      const text = await this.read(new URL(`https://qt.gtimg.cn/q=${sorted.join(',')}`), 'gb18030');
      const values = parseAssignments(text);
      return sorted.map((symbol) => {
        const quote = values.get(symbol);
        if (!quote) throw new DashboardMarketDataError(`行情源没有返回证券 ${symbol}`);
        return parseQuote(symbol, quote.split('~'), this.now());
      });
    }, signal);
  }

  async search(query: string, signal?: AbortSignal): Promise<Security[]> {
    const value = query.trim();
    if (!value) return [];
    if (value.length > 80 || /[\p{Cc}\p{Cf}]/u.test(value)) throw new DashboardMarketDataError('搜索内容无效');
    return this.cached(`search:${value.toLowerCase()}`, 60_000, async () => {
      const url = new URL('https://smartbox.gtimg.cn/s3/');
      url.search = new URLSearchParams({ q: value, t: 'all' }).toString();
      const response = parseAssignments(await this.read(url, 'gb18030'));
      const hint = response.get('hint');
      if (response.size !== 1 || hint === undefined) throw new DashboardMarketDataError('证券搜索响应无效');
      if (hint === 'N' || hint === '') return [];
      const symbols: string[] = [];
      for (const row of hint.split('^')) {
        const [market, code, , , kind] = row.split('~');
        if (!code || !kind || !/^(?:GP(?:-|$)|ZS$)/u.test(kind) || !['sh', 'sz', 'bj', 'hk', 'us'].includes(market ?? '')) continue;
        const canonical = market === 'us' ? code.toUpperCase().replace(/\.(?:OQ|N|A|PS|PK)$/u, '') : code;
        const symbol = `${market}${canonical}`;
        if (securitySymbolSchema.safeParse(symbol).success && !symbols.includes(symbol)) symbols.push(symbol);
      }
      const resolved = await this.quotes(symbols.slice(0, 20));
      return symbols.flatMap((symbol) => resolved.filter((item) => item.snapshot.security.symbol === symbol).map((item) => item.snapshot.security));
    }, signal);
  }

  async snapshots(symbols: string[], signal?: AbortSignal, datasource?: { workspaceId: string; read: DashboardQuoteReader }): Promise<MarketSnapshot[]> {
    const results = await this.quotes(symbols, signal);
    const snapshots = [...new Set(symbols)].map(symbol => results.find(result => result.snapshot.security.symbol === symbol)!.snapshot);
    if (!datasource) return snapshots;
    return Promise.all(snapshots.map(async fallback => {
      const snapshot = await this.cached(
        `datasource-quote:${datasource.workspaceId}:${fallback.security.symbol}`, 300_000,
        () => datasource.read(fallback, this.now()).catch(() => undefined), signal,
      );
      if (!snapshot) return fallback;
      const matchingClose = snapshot.source_time.slice(0, 10) === fallback.source_time.slice(0, 10)
        && snapshot.price === fallback.price && snapshot.change_percent === fallback.change_percent;
      return matchingClose || Date.parse(snapshot.source_time) + 60_000 > Date.parse(fallback.source_time) ? snapshot : fallback;
    }));
  }

  async series(symbol: string, days: number, adjustment: MarketSeries['adjustment'], signal?: AbortSignal, history?: { workspaceId: string; read: DashboardHistoryReader }): Promise<MarketSeries> {
    validateSymbol(symbol);
    if (!Number.isInteger(days) || days < 2 || days > 640) throw new DashboardMarketDataError('日 K 区间须为 2 至 640 个交易日');
    if (!['none', 'forward', 'backward'].includes(adjustment)) throw new DashboardMarketDataError('复权选项无效');
    return this.cached(`series:${history?.workspaceId ?? ''}:${symbol}:${days}:${adjustment}`, 60_000, async () => {
      const quote = (await this.quotes([symbol]))[0]!;
      const security = quote.snapshot.security;
      if (security.kind === 'index' && adjustment !== 'none') throw new DashboardMarketDataError('指数不适用复权，请选择不复权');
      if (history) {
        const historical = await this.cached(
          `datasource:${history.workspaceId}:${symbol}:${days}:${adjustment}`, 900_000,
          () => history.read(security, days, adjustment, this.now()).catch(() => undefined), signal,
        );
        if (historical) return historical;
      }
      const endpoint = security.kind === 'index' ? 'fqkline' : security.market === 'HK' ? 'hkfqkline' : security.market === 'US' ? 'usfqkline' : 'fqkline';
      const fq = adjustment === 'forward' ? 'qfq' : adjustment === 'backward' ? 'hfq' : '';
      const url = new URL(`https://web.ifzq.gtimg.cn/appstock/app/${endpoint}/get`);
      url.search = new URLSearchParams({ param: `${quote.provider_symbol},day,,,${days},${fq}` }).toString();
      let payload: unknown;
      try { payload = JSON.parse(await this.read(url)); } catch (error) {
        if (error instanceof DashboardMarketDataError) throw error;
        throw new DashboardMarketDataError('日 K 响应格式无效');
      }
      const parsed = seriesSchema.safeParse(payload);
      if (!parsed.success) throw new DashboardMarketDataError('行情源未返回有效日 K 数据');
      const data = parsed.data.data[quote.provider_symbol];
      const identity = z.array(z.string()).safeParse(data?.qt[quote.provider_symbol]);
      if (!data || !identity.success || readSecurity(symbol, identity.data).currency !== security.currency) throw new DashboardMarketDataError('日 K 证券身份不一致');
      const rows = data[adjustment === 'forward' ? 'qfqday' : adjustment === 'backward' ? 'hfqday' : 'day'];
      if (!rows?.length) throw new DashboardMarketDataError('行情源没有提供所选复权口径的数据');
      if (rows.length < 2 || rows.length > days) throw new DashboardMarketDataError('日 K 数据不足或超出请求区间');
      const bars = rows.map((row) => parseDashboardBar(row, security.market === 'CN' ? 100 : 1));
      for (let index = 0; index < bars.length; index += 1) {
        const date = Date.parse(bars[index]!.date);
        const previous = index > 0 ? Date.parse(bars[index - 1]!.date) : undefined;
        if (date > this.now() + 86_400_000 || (previous !== undefined && (date <= previous || date - previous > 370 * 86_400_000))) {
          throw new DashboardMarketDataError('日 K 日期顺序或连续性无效');
        }
      }
      return { security, adjustment, bars, volume_unit: quote.snapshot.volume_unit, source, source_time: bars.at(-1)!.date, fetched_at: new Date(this.now()).toISOString() };
    }, signal);
  }
}

registerScopedService(LifecycleScope.App, IDashboardMarketData, DashboardMarketData, ScopeActivation.OnDemand, 'dashboardMarketData');
