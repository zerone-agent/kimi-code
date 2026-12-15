<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { v4 as uuid } from 'uuid';
import type { DashboardPlacement, DashboardWidget, MarketSeries, MarketSnapshot } from '@moonshot-ai/app-core/api';
import DashboardCandles from './DashboardCandles.vue';

const props = defineProps<{ widget: DashboardWidget; placement: DashboardPlacement; quotes: Record<string, MarketSnapshot>; series?: MarketSeries; now: number; loading: boolean; error?: string }>();
const emit = defineEmits<{ select: [symbol: string]; view: [view: DashboardPlacement['view']]; update: [widget: DashboardWidget]; edit: [] }>();
const note = ref(props.widget.config.text);
const task = ref('');
watch(() => props.widget.config.text, value => { note.value = value; });
const entries = computed(() => props.widget.config.symbols.map(symbol => ({ symbol, quote: props.quotes[symbol] })));
const activeSymbol = computed(() => props.placement.view.symbol ?? props.widget.config.symbols[0]);
const validSeries = computed(() => props.series && props.series.security.symbol === activeSymbol.value && props.series.adjustment === props.widget.config.adjustment ? props.series : undefined);
const number = (value: number | null | undefined, digits = 2) => (value === null || value === undefined) ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const change = (value: number | null | undefined) => (value === null || value === undefined) ? '—' : `${value > 0 ? '+' : ''}${number(value)}%`;
const polarity = (value: number | null | undefined) => value === null || value === undefined || value === 0 ? '' : value > 0 ? 'positive' : 'negative';
function sourceTime(value?: string | null) { return value ? value.replace('T', ' ').replace(/Z$/, ' UTC') : '未提供行情时间'; }
const datasourceLabel = 'Kimi Datasource';
const quoteDates = computed(() => entries.value.map(item => item.quote?.source_time).filter((value): value is string => !!value));
const fetchedDates = computed(() => entries.value.map(item => item.quote?.fetched_at).filter((value): value is string => !!value));
const latestFetched = computed(() => validSeries.value?.fetched_at ?? fetchedDates.value.toSorted().at(-1));
const oldestQuote = computed(() => validSeries.value?.source_time ?? quoteDates.value.toSorted()[0]);
const isMarket = computed(() => ['indices', 'watchlist', 'heatmap', 'candles'].includes(props.widget.kind));
const hasData = computed(() => props.widget.kind === 'candles' ? !!validSeries.value : entries.value.some(item => !!item.quote));
const stale = computed(() => !!props.error || (!!latestFetched.value && props.now - Date.parse(latestFetched.value) > props.widget.config.refresh_seconds * 2500));
const clockPlaces = [
  { name: '上海', exchange: 'SSE', zone: 'Asia/Shanghai', sessions: [[570, 690], [780, 900]], hours: '09:30–11:30 / 13:00–15:00' },
  { name: '香港', exchange: 'HKEX', zone: 'Asia/Hong_Kong', sessions: [[570, 720], [780, 960]], hours: '09:30–12:00 / 13:00–16:00' },
  { name: '纽约', exchange: 'NYSE', zone: 'America/New_York', sessions: [[570, 960]], hours: '09:30–16:00' },
];
function clock(place: typeof clockPlaces[number]) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: place.zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(props.now)).map(part => [part.type, part.value]));
  const minute = Number(parts['hour']) * 60 + Number(parts['minute']);
  return { time: `${parts['hour']}:${parts['minute']}:${parts['second']}`, open: !['Sat', 'Sun'].includes(parts['weekday'] ?? '') && place.sessions.some(([start, end]) => minute >= start! && minute < end!) };
}
const heatmapWidth = 800;
const heatmapHeight = 280;
const heatmap = computed(() => {
  const valid = entries.value.filter((entry): entry is { symbol: string; quote: MarketSnapshot } => !!entry.quote);
  const weighted = valid.length > 0 && valid.every(entry => entry.quote.market_cap !== null && entry.quote.market_cap > 0);
  const nodes: { entry: typeof valid[number]; x: number; y: number; w: number; h: number }[] = [];
  function split(items: typeof valid, x: number, y: number, w: number, h: number) {
    if (items.length === 0) return;
    if (items.length === 1) { nodes.push({ entry: items[0]!, x, y, w, h }); return; }
    const weight = (item: typeof valid[number]) => weighted ? item.quote.market_cap! : 1;
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    let running = 0;
    let partition = 1;
    for (let index = 0; index < items.length - 1; index++) {
      running += weight(items[index]!);
      partition = index + 1;
      if (running >= total / 2) break;
    }
    const fraction = running / total;
    if (w >= h) {
      split(items.slice(0, partition), x, y, w * fraction, h);
      split(items.slice(partition), x + w * fraction, y, w * (1 - fraction), h);
    } else {
      split(items.slice(0, partition), x, y, w, h * fraction);
      split(items.slice(partition), x, y + h * fraction, w, h * (1 - fraction));
    }
  }
  split(valid.toSorted((a, b) => (b.quote.market_cap ?? 1) - (a.quote.market_cap ?? 1)), 0, 0, heatmapWidth, heatmapHeight);
  return { nodes, weighted };
});
function heatColor(value: number | null) {
  if (value === null || value === undefined || value === 0) return 'color-mix(in srgb, var(--color-text) 12%, var(--color-bg))';
  const strength = Math.min(78, 20 + Math.abs(value) * 10);
  return `color-mix(in srgb, ${value > 0 ? 'var(--color-yanxu-heat-up)' : 'var(--color-yanxu-candle-down)'} ${strength}%, var(--color-bg))`;
}
function updateNote() { emit('update', { ...props.widget, config: { ...props.widget.config, text: note.value } }); }
function toggleTask(id: string) { emit('update', { ...props.widget, config: { ...props.widget.config, tasks: props.widget.config.tasks.map(item => item.id === id ? { ...item, done: !item.done } : item) } }); }
function addTask() {
  if (!task.value.trim()) return;
  emit('update', { ...props.widget, config: { ...props.widget.config, tasks: [...props.widget.config.tasks, { id: uuid(), text: task.value.trim(), done: false }] } });
  task.value = '';
}
function deleteTask(id: string) { emit('update', { ...props.widget, config: { ...props.widget.config, tasks: props.widget.config.tasks.filter(item => item.id !== id) } }); }
</script>

<template>
  <div class="widget-body" :class="{ 'market-content': isMarket }">
    <template v-if="widget.kind === 'indices'">
      <div class="index-strip"><div v-for="entry in entries" :key="entry.symbol" class="index-quote" :title="sourceTime(entry.quote?.source_time)"><span>{{ entry.quote?.security.name ?? entry.symbol }}</span><strong>{{ number(entry.quote?.price) }}</strong><span class="quote-change" :class="polarity(entry.quote?.change_percent)">{{ change(entry.quote?.change_percent) }}</span><small>{{ entry.quote?.security.kind === 'index' ? '点' : entry.quote?.security.currency }}</small></div></div>
    </template>
    <template v-else-if="widget.kind === 'watchlist'">
      <div class="watchlist-heading"><span>证券 / 代码</span><span>最新价</span><span>涨跌幅</span></div>
      <div class="watchlist-rows"><button v-for="entry in entries" :key="entry.symbol" class="watchlist-row" :title="sourceTime(entry.quote?.source_time)" @click="emit('select', entry.symbol)"><span><strong>{{ entry.quote?.security.name ?? entry.symbol }}</strong><small>{{ entry.symbol }} · {{ entry.quote?.security.currency ?? '—' }}</small></span><span>{{ number(entry.quote?.price) }}</span><span :class="polarity(entry.quote?.change_percent)">{{ change(entry.quote?.change_percent) }}</span></button></div>
      <button class="add-security" @click="emit('edit')">＋ 添加或管理证券</button>
      <small v-if="widget.config.linked_widget_id">点击证券切换关联图表</small>
    </template>
    <template v-else-if="widget.kind === 'candles'">
      <div class="chart-controls"><select :value="activeSymbol" aria-label="图表证券" @change="emit('view', { ...placement.view, symbol: ($event.target as HTMLSelectElement).value })"><option v-for="symbol in Array.from(new Set([...(activeSymbol ? [activeSymbol] : []), ...widget.config.symbols]))" :key="symbol" :value="symbol">{{ quotes[symbol]?.security.name ?? symbol }}</option></select><div class="range-switch"><button v-for="period in ['60', '150', '300'] as const" :key="period" :class="{ selected: (placement.view.period ?? widget.config.period) === period }" @click="emit('view', { ...placement.view, period })">{{ period }}D</button></div></div>
      <DashboardCandles v-if="validSeries" :data="validSeries" :averages="widget.config.averages" />
      <p v-else class="empty">{{ loading ? '正在获取历史行情…' : activeSymbol ? '历史行情尚未就绪' : '编辑卡片，选择一只证券开始观察。' }}</p>
    </template>
    <template v-else-if="widget.kind === 'heatmap'">
      <div v-if="heatmap.nodes.length" class="heatmap" role="img" aria-label="样本证券涨跌热力图">
        <div
          v-for="node in heatmap.nodes"
          :key="node.entry.symbol"
          class="heat-cell"
          :style="{
            left: `${node.x / heatmapWidth * 100}%`,
            top: `${node.y / heatmapHeight * 100}%`,
            width: `${node.w / heatmapWidth * 100}%`,
            height: `${node.h / heatmapHeight * 100}%`,
            backgroundColor: heatColor(node.entry.quote.change_percent),
          }"
          :title="`${node.entry.quote.security.name} · ${change(node.entry.quote.change_percent)} · ${sourceTime(node.entry.quote.source_time)}`"
        >
          <span class="heat-name">{{ node.entry.quote.security.name }}</span>
          <span class="heat-change">{{ change(node.entry.quote.change_percent) }}</span>
        </div>
      </div>
      <p v-else class="empty">{{ loading ? '正在获取样本行情…' : '暂无样本行情' }}</p>
      <div class="heat-legend"><span>样本 {{ heatmap.nodes.length }}/{{ widget.config.symbols.length }}</span><span>{{ heatmap.weighted ? '面积：样本总市值' : '面积：等面积（市值缺失）' }}</span><span>颜色：日涨跌幅</span><span class="negative">跌</span><span class="heat-scale" /><span class="positive">涨</span></div>
    </template>
    <template v-else-if="widget.kind === 'clock'">
      <div class="clock-list"><div v-for="place in clockPlaces" :key="place.zone" class="market-clock"><div><strong>{{ place.name }}</strong><small>{{ place.exchange }}</small><span class="clock-status" :class="{ trading: clock(place).open }">{{ clock(place).open ? '常规交易时段' : '常规休市时段' }}</span></div><time>{{ clock(place).time }}</time><small>{{ place.hours }}</small></div></div>
      <small class="clock-disclaimer">按当地常规时段估算，未计入节假日或临时休市。</small>
    </template>
    <template v-else-if="widget.kind === 'note'"><textarea v-model="note" class="note-text" aria-label="便签内容" placeholder="记下你的观察、计划和想法…" maxlength="20000" /><button v-if="note !== widget.config.text" class="save-note" @click="updateNote">保存便签</button></template>
    <template v-else-if="widget.kind === 'todo'"><ul class="todo-list"><li v-for="item in widget.config.tasks" :key="item.id"><label :class="{ done: item.done }"><input type="checkbox" :checked="item.done" @change="toggleTask(item.id)" /><span>{{ item.text }}</span></label><button :aria-label="`删除待办 ${item.text}`" @click="deleteTask(item.id)">×</button></li></ul><form class="todo-add" @submit.prevent="addTask"><input v-model="task" aria-label="新待办" placeholder="添加一项待办…" maxlength="1000" /><button :disabled="!task.trim()">＋</button></form></template>
    <slot v-else />
    <p v-if="isMarket && !widget.config.symbols.length && widget.kind !== 'candles'" class="empty">尚未选择证券，点击编辑添加。</p>
    <p v-if="error" class="market-error" role="alert">{{ hasData ? '更新失败，保留上次成功数据。' : '未能获取行情。' }}{{ error }}</p>
    <footer v-if="isMarket" class="data-source" :class="{ stale }"><span v-if="loading && !hasData">行情加载中…</span><template v-else-if="hasData"><span>{{ stale ? '数据待更新' : validSeries ? '最近日 K' : '最近报价' }} · {{ sourceTime(oldestQuote) }}</span><span :title="`抓取时间：${sourceTime(latestFetched)}`">{{ datasourceLabel }}</span></template><span v-else>尚未获得行情数据</span></footer>
  </div>
</template>

<style scoped>
.widget-body { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 10px; font-variant-numeric: tabular-nums; }
button, input, textarea, select { color: inherit; font: inherit; }
button { cursor: pointer; border: 0; background: transparent; }
button:hover { color: var(--color-accent); }
small, .empty { color: var(--color-text-muted); font-size: 10px; }
.empty { flex: 1; display: grid; place-content: center; margin: 12px; font-size: 12px; }
.positive { color: var(--color-yanxu-signal); }.negative { color: var(--color-yanxu-candle-down); }
.index-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); flex: 1; gap: 10px; }
.index-quote { display: grid; grid-template-columns: 1fr auto; gap: 3px 8px; padding: 2px 14px 2px 0; border-right: 1px solid var(--color-line); }
.index-quote > span:first-child { grid-column: 1 / -1; font-size: 11px; color: var(--color-text-muted); }
.index-quote:last-child { border-right: 0; }
.index-quote strong { font-size: clamp(18px, 2vw, 26px); font-weight: 550; letter-spacing: -.04em; }
.index-quote .quote-change { grid-column: 1; font-size: 12px; }
.index-quote small { align-self: end; }
.watchlist-heading, .watchlist-row { display: grid; grid-template-columns: 1fr 78px 74px; gap: 8px; align-items: center; text-align: right; }
.watchlist-heading { font-size: 10px; color: var(--color-text-muted); }
.watchlist-heading > :first-child, .watchlist-row > :first-child { text-align: left; }
.watchlist-rows { overflow: auto; flex: 1; min-height: 0; }
.watchlist-row { width: 100%; padding: 13px 0; border-bottom: 1px solid var(--color-line); font-size: 13px; }
.watchlist-row strong { display: block; font-weight: 550; margin-bottom: 4px; }
.watchlist-row small { display: block; }
.add-security { align-self: start; padding: 5px 0; font-size: 12px; color: var(--color-text-muted); }
.chart-controls { display: flex; justify-content: space-between; gap: 12px; }
.chart-controls select { min-width: 0; max-width: 55%; border: 0; background: transparent; font-size: 12px; font-weight: 550; }
.range-switch { display: flex; gap: 3px; }
.range-switch button { padding: 4px 8px; font-size: 11px; border-radius: 4px; color: var(--color-text-muted); }
.range-switch .selected { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 7%, transparent); }
.heatmap { position: relative; width: 100%; flex: 1; min-height: 100px; }
.heat-cell {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: center;
  border: 1px solid transparent;
  background-clip: padding-box;
  overflow: hidden;
  text-align: center;
  color: var(--color-text);
  container-type: size;
}
.heat-name, .heat-change {
  min-width: 0;
  padding-inline: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.heat-name { font-size: 14px; line-height: 20px; }
.heat-change { font-size: 12px; line-height: 16px; }
@container (width < 72px) or (height < 39px) {
  .heat-name { display: none; }
}
@container (width < 48px) or (height < 18px) {
  .heat-change { display: none; }
}
.heat-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; color: var(--color-text-muted); font-size: 9px; }
.heat-scale { width: 48px; height: 5px; background: linear-gradient(90deg, var(--color-yanxu-candle-down), var(--color-yanxu-stone), var(--color-yanxu-heat-up)); }
.clock-list { flex: 1; display: grid; align-content: space-between; gap: 14px; }
.market-clock > div { display: flex; align-items: baseline; gap: 8px; }
.market-clock strong { font-size: 12px; font-weight: 550; }
.market-clock time { display: block; font-size: clamp(21px, 2.5vw, 31px); line-height: 1.1; letter-spacing: -.03em; margin: 3px 0; font-family: var(--font-mono, monospace); }
.clock-status { margin-left: auto; font-size: 9px; color: var(--color-text-muted); }.clock-status.trading { color: var(--color-yanxu-candle-down); }
.clock-disclaimer { font-size: 9px; }
.note-text { resize: none; flex: 1; width: 100%; min-height: 80px; border: 0; outline-offset: 3px; background: transparent; line-height: 1.8; font-size: 14px; }
.save-note { align-self: end; border-radius: 6px; background: var(--color-text); color: var(--color-bg); padding: 6px 12px; font-size: 12px; }
.todo-list { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
.todo-list li { display: flex; gap: 8px; align-items: start; padding: 9px 0; border-bottom: 1px solid var(--color-line); }
.todo-list label { display: flex; gap: 9px; flex: 1; font-size: 13px; }.todo-list .done span { text-decoration: line-through; color: var(--color-text-muted); }.todo-list input { accent-color: var(--color-text); }
.todo-add { display: flex; gap: 8px; border-top: 1px solid var(--color-line); padding-top: 8px; }.todo-add input { flex: 1; min-width: 0; border: 0; background: transparent; font-size: 12px; padding: 7px; }.todo-add button { padding: 5px 10px; }
.data-source { margin-top: auto; display: flex; justify-content: space-between; gap: 7px; color: var(--color-text-muted); font-size: 9px; line-height: 1.4; }
.data-source.stale { color: var(--color-yanxu-amber); }.market-error { margin: 0; font-size: 10px; color: var(--color-yanxu-rust); overflow-wrap: anywhere; }
</style>
