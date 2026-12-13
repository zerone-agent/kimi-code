import { dealSources } from './dealMaterials';
import { parseQuoteLinks, splitQuoteBlocks } from '@moonshot-ai/app-composer/model';
import type { ChatTurn } from '@moonshot-ai/app-core/client/types';
import { formatMaterialQuote } from './real-session';
import { computed, ref, shallowRef, watch } from 'vue';
import { getDeviceApi } from '@moonshot-ai/app-client/client';
import type { MarketSeries, MarketSnapshot } from '@moonshot-ai/app-core/api';
import type { Material } from './state';
import samples from './quotes.json';

const defaultStocks = [
  { name: '贵州茅台', symbol: 'sh600519' },
  { name: '宁德时代', symbol: 'sz300750' },
  { name: '招商银行', symbol: 'sh600036' },
  { name: '比亚迪', symbol: 'sz002594' },
];

const industryStocks = [
  { name: '亿纬锂能', symbol: 'sz300014' },
  { name: '国轩高科', symbol: 'sz002074' },
  { name: '欣旺达', symbol: 'sz300207' },
  { name: '赣锋锂业', symbol: 'sz002460' },
  { name: '天齐锂业', symbol: 'sz002466' },
  { name: '华友钴业', symbol: 'sh603799' },
  { name: '恩捷股份', symbol: 'sz002812' },
  { name: '星源材质', symbol: 'sz300568' },
];
const securities = [...defaultStocks, ...industryStocks];

type History = MarketSeries['bars'];
export interface MarketStock {
  name: string;
  code: string;
  bars: History;
  price: string;
  change: string;
  time: string;
  source: string;
  demo: boolean;
  fetched: string;
}

function percent(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

export function useWorkbenchMarket(enabled: () => boolean, native: boolean, selected: () => string[]) {
  const requested = computed(() => {
    const names = new Set(selected());
    const extra = industryStocks.filter(stock => names.has(stock.name));
    return extra.length ? [...defaultStocks, ...extra] : defaultStocks;
  });
  const demo = ref(!native);
  const prices = shallowRef<MarketSnapshot[]>([]);
  const series = shallowRef<MarketSeries[]>([]);
  const busy = ref(false);
  const refresh = ref(0);
  const issue = ref('');
  watch([enabled, demo, requested, refresh], async ([visible, sample, watchlist], _, cleanup) => {
    if (!visible || sample) return;
    const controller = new AbortController();
    const signal = controller.signal;
    cleanup(() => { controller.abort(); busy.value = false; });
    busy.value = true;
    issue.value = '';
    try {
      const api = getDeviceApi(undefined).getDashboardApi?.();
      if (!api) throw new Error();
      const [snapshots, days] = await Promise.all([
        api.quotes(watchlist.map(s => s.symbol), { signal }).catch(() => []),
        Promise.allSettled(watchlist.map(s => api.series(s.symbol, 60, 'none', { signal }))),
      ]);
      if (signal.aborted) return;
      series.value = days.flatMap((result, i) => result.status === 'fulfilled' &&
        result.value.security.symbol === watchlist[i]?.symbol && result.value.adjustment === 'none' &&
        result.value.security.currency === 'CNY' && result.value.bars.length ? [result.value] : []);
      prices.value = snapshots;
      if (!series.value.length) issue.value = '未取得日线，请刷新重试。';
      else if (series.value.length !== watchlist.length) issue.value = '部分日线未取得，请刷新重试。';
      else if (!snapshots.length) issue.value = '快照不可用，显示日线收盘数据。';
    } catch {
      if (signal.aborted) return;
      prices.value = [];
      series.value = [];
      issue.value = '行情服务暂不可用，请刷新重试。';
    } finally {
      if (!signal.aborted) busy.value = false;
    }
  }, { immediate: true });
  const stocks = computed<MarketStock[]>(() => requested.value.map(({ name, symbol }) => {
    const history = series.value.find(item => item.security.symbol === symbol);
    const quote = demo.value ? undefined : prices.value.find(item => item.security.symbol === symbol);
    const bars = demo.value ? (samples as Record<string, History>)[name] ?? [] : history?.bars ?? [];
    const previous = bars.at(-2)?.close;
    const last = bars.at(-1);
    const latest = quote?.price ?? last?.close;
    const change = quote?.change_percent ?? (previous && last ? (last.close / previous - 1) * 100 : null);
    return {
      name, code: symbol.slice(2), bars, demo: demo.value,
      source: demo.value ? '示例行情' : history?.source ?? quote?.source ?? '',
      fetched: demo.value ? '' : history?.fetched_at ?? '',
      price: latest?.toFixed(2) ?? '—',
      change: change === null ? '—' : percent(change),
      time: quote && quote.price !== null ? new Date(quote.source_time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) + ' 北京时间' : last ? last.date + ' 收盘' : '',
    };
  }));
  return { stocks, demo, busy, refresh, issue };
}

export function commonRange(stocks: MarketStock[]) {
  const dates = stocks[0]?.bars.map(bar => bar.date)
    .filter(date => stocks.every(item => item.bars.some(bar => bar.date === date))) ?? [];
  return { start: dates.at(-20) ?? dates[0] ?? '', end: dates.at(-1) ?? '' };
}

export function compareMarket(stocks: MarketStock[], start: string, end: string) {
  if (stocks.length < 2 || new Set(stocks.map(item => item.code)).size !== stocks.length) return { error: '请选择至少两只不同的股票。', rows: [] };
  if (!start || !end || start >= end) return { error: '请选择两个不同的交易日，开始日期须早于结束日期。', rows: [] };
  const rows = stocks.map(stock => {
    const first = stock.bars.find(bar => bar.date === start);
    const last = stock.bars.find(bar => bar.date === end);
    if (!first || !last || first.close <= 0 || last.close <= 0) return undefined;
    const change = percent((last.close / first.close - 1) * 100);
    const material: Material = {
      id: 'range-' + stock.code + '-' + start + '-' + end,
      name: stock.name + ' · 区间行情', kind: '行情', security: stock.name,
      version: stock.source + ' · ' + start + ' 至 ' + end + ' · 不复权',
      provenance: stock.demo ? 'demo' : 'market',
      content: [
        stock.name + '（' + stock.code + '）· CNY · 日线不复权',
        start + ' 收盘 ' + first.close.toFixed(2) + ' 元，' + end + ' 收盘 ' + last.close.toFixed(2) + ' 元，区间涨跌幅 ' + change + '。',
        '来源：' + stock.source + (stock.fetched ? '，获取时间 ' + stock.fetched : ''),
      ].join('\n'),
    };
    return { name: stock.name, start: first.close.toFixed(2), end: last.close.toFixed(2), change, material };
  }).filter(item => item !== undefined);
  if (rows.length !== stocks.length) return { error: '所选日期缺少共同收盘价，请检查交易日或选择最近区间。', rows: [] };
  return { error: '', rows };
}

function restoreMarketQuote(text: string, source: string): Material | undefined {
  const [name, , sourceName, interval, adjustment, provenance] = source.split(' · ');
  const stock = securities.find(item => item.name === name);
  const dates = interval?.match(/^(\d{4}-\d{2}-\d{2}) 至 (\d{4}-\d{2}-\d{2})$/);
  if (!stock || !dates || adjustment !== '不复权' || !sourceName) return;
  const demo = sourceName === '示例行情';
  if (demo ? provenance !== '演示资料' : sourceName !== 'Tencent Finance' || provenance !== '市场行情') return;
  const code = stock.symbol.slice(2);
  const material: Material = {
    id: 'range-' + code + '-' + dates[1] + '-' + dates[2], name: name + ' · 区间行情',
    security: stock.name, version: sourceName + ' · ' + interval + ' · 不复权',
    kind: '行情', provenance: demo ? 'demo' : 'market',
    content: text.slice(text.indexOf('\n') + 1),
  };
  const quote = formatMaterialQuote(material);
  if (source !== quote.source || text !== quote.text ||
      !material.content.startsWith(stock.name + '（' + code + '）· CNY · 日线不复权\n' + dates[1] + ' 收盘 ') ||
      !material.content.includes(dates[2] + ' 收盘 ') || !material.content.includes('\n来源：' + sourceName)) return;
  return material;
}

function restoreCase(text: string, source: string): Material | undefined {
  const first = text.indexOf('\n');
  if (first < 1) return;
  const name = text.slice(0, first);
  const definitions = new Map<string, [string, Material['kind']]>([
    ['财报', ['case-results', '公告']], ['预测', ['case-forecast', '纪要']],
    ['跟进', ['case-followup', '纪要']], ['核账', ['case-account', '纪要']],
    ['主稿', ['case-manuscript', '稿件']],
  ]);
  const deal = dealSources.get(name);
  const entry = deal ? [deal, '文件'] as const : definitions.get(name);
  if (!entry) return;
  const suffix = name === '主稿' ? ' · 用户提供' : ' · 演示资料';
  if (!source.startsWith(name + ' · ') || !source.endsWith(suffix)) return;
  const version = source.slice(name.length + 3, -suffix.length);
  if (!version) return;
  return {
    name, version, id: entry[0] + (name === '主稿' ? '-' + version : ''), kind: entry[1],
    content: text.slice(first + 1), provenance: name === '主稿' ? 'user' : 'demo',
  };
}

export function marketEvidence(turns: readonly ChatTurn[], sessionId: string, catalog: Material[]) {
  const evidence = new Map<string, Material[]>();
  const known = new Map<string, Material>();
  for (const item of catalog) {
    const quote = formatMaterialQuote(item);
    known.set(JSON.stringify([quote.source, quote.text]), item);
  }
  for (const turn of turns) {
    if (turn.role !== 'user' || (turn.sessionId && turn.sessionId !== sessionId)) continue;
    const quotes = [
      ...parseQuoteLinks(turn.text).map(link => link.attrs),
      ...splitQuoteBlocks(turn.text).filter(block => block.type === 'quote'),
    ];
    const selected = new Set<Material>();
    for (const entry of quotes) {
      if (!entry.source) continue;
      const key = JSON.stringify([entry.source, entry.text]);
      const material = known.get(key) ?? (entry.source.includes(' · 区间行情 · ') ? restoreMarketQuote(entry.text, entry.source) : restoreCase(entry.text, entry.source));
      if (!material) continue;
      known.set(key, material);
      selected.add(material);
    }
    if (selected.size) evidence.set(turn.id, [...selected]);
  }
  return evidence;
}
