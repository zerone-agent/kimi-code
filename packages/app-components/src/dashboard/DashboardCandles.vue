<script setup lang="ts">
import { computed, ref } from 'vue';
import type { MarketSeries } from '@moonshot-ai/app-core/api';

const props = defineProps<{ data: MarketSeries; averages: ('5' | '20')[] }>();
const hovered = ref<number>();
const bars = computed(() => props.data.bars);
const selected = computed(() => bars.value[hovered.value ?? bars.value.length - 1]);
const range = computed(() => {
  const min = Math.min(...bars.value.map(bar => bar.low));
  const max = Math.max(...bars.value.map(bar => bar.high));
  const padding = Math.max((max - min) * .08, max * .002, .01);
  return { min: min - padding, max: max + padding };
});
const step = computed(() => 810 / Math.max(1, bars.value.length));
const maxVolume = computed(() => Math.max(1, ...bars.value.map(bar => bar.volume)));
const x = (index: number) => 12 + (index + .5) * step.value;
const y = (price: number) => 14 + (range.value.max - price) / (range.value.max - range.value.min) * 240;
const number = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
function averagePath(period: number) {
  return bars.value.map((_, index) => {
    if (index + 1 < period) return '';
    const average = bars.value.slice(index + 1 - period, index + 1).reduce((sum, bar) => sum + bar.close, 0) / period;
    return `${index === period - 1 ? 'M' : 'L'}${x(index)},${y(average)}`;
  }).join(' ');
}
function hover(event: PointerEvent) {
  const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
  hovered.value = Math.max(0, Math.min(bars.value.length - 1, Math.floor(((event.clientX - rect.left) / rect.width * 900 - 12) / step.value)));
}
</script>

<template>
  <div v-if="bars.length" class="candle-chart">
    <div class="chart-summary"><strong>{{ number(bars.at(-1)!.close) }}</strong><span>{{ data.security.currency }} · {{ data.security.name }}</span><span class="adjustment">{{ data.adjustment === 'none' ? '不复权' : data.adjustment === 'forward' ? '前复权' : '后复权' }}</span></div>
    <div v-if="selected" class="ohlc"><span>{{ selected.date }}</span><span>开 {{ number(selected.open) }}</span><span>高 {{ number(selected.high) }}</span><span>低 {{ number(selected.low) }}</span><span>收 {{ number(selected.close) }}</span></div>
    <svg viewBox="0 0 900 355" preserveAspectRatio="none" role="img" :aria-label="`${data.security.name} 日 K 线和${data.volume_unit === 'currency' ? '成交额' : '成交量'}`" @pointermove="hover" @pointerleave="hovered = undefined">
      <g v-for="fraction in [0, .25, .5, .75, 1]" :key="fraction" class="grid-line"><line x1="12" :y1="14 + fraction * 240" x2="826" :y2="14 + fraction * 240" /><text x="837" :y="18 + fraction * 240">{{ number(range.max - fraction * (range.max - range.min)) }}</text></g>
      <g v-for="(bar, index) in bars" :key="bar.date" :class="bar.close >= bar.open ? 'up' : 'down'">
        <line :x1="x(index)" :x2="x(index)" :y1="y(bar.high)" :y2="y(bar.low)" />
        <rect :x="x(index) - Math.max(1, step * .6) / 2" :y="Math.min(y(bar.open), y(bar.close))" :width="Math.max(1, step * .6)" :height="Math.max(1, Math.abs(y(bar.close) - y(bar.open)))" />
        <rect class="volume" :x="x(index) - Math.max(1, step * .6) / 2" :y="326 - bar.volume / maxVolume * 56" :width="Math.max(1, step * .6)" :height="Math.max(.5, bar.volume / maxVolume * 56)" />
      </g>
      <path v-for="period in averages" :key="period" :d="averagePath(Number(period))" :class="`average ma${period}`" />
      <g v-if="hovered !== undefined && selected" class="crosshair"><line :x1="x(hovered)" :x2="x(hovered)" y1="8" y2="328" /><line x1="12" x2="826" :y1="y(selected.close)" :y2="y(selected.close)" /></g>
      <text x="12" y="349">{{ bars[0]!.date }}</text><text x="826" y="349" text-anchor="end">{{ bars.at(-1)!.date }}</text>
    </svg>
    <div class="chart-legend"><span v-if="averages.includes('5')" class="legend-ma5">— MA5</span><span v-if="averages.includes('20')" class="legend-ma20">┄ MA20</span><span>下方：{{ data.volume_unit === 'currency' ? `成交额（${data.security.currency}）` : '成交量（股）' }}</span><span>最近日 K 可能尚未收盘</span></div>
  </div>
  <p v-else class="no-data">暂无可展示的历史行情。</p>
</template>

<style scoped>
.candle-chart { display: flex; flex-direction: column; height: 100%; min-height: 240px; gap: 9px; font-variant-numeric: tabular-nums; }
.chart-summary { display: flex; align-items: baseline; flex-wrap: wrap; gap: 12px; }
.chart-summary strong { font-size: clamp(25px, 3vw, 38px); font-weight: 550; letter-spacing: -.05em; }
.chart-summary span { font-size: 11px; color: var(--color-text-muted); }
.chart-summary .adjustment { margin-left: auto; }
.ohlc, .chart-legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: 10px; color: var(--color-text-muted); }
svg { width: 100%; flex: 1; min-height: 170px; overflow: visible; }
svg text { font-size: 10px; fill: var(--color-text-muted); font-family: inherit; }
.grid-line line { stroke: var(--color-line); stroke-dasharray: 3 5; stroke-width: .7; }
.up { fill: var(--color-yanxu-candle-up); stroke: var(--color-yanxu-candle-up); }
.down { fill: var(--color-yanxu-candle-down); stroke: var(--color-yanxu-candle-down); }
.up line, .down line { stroke-width: 1; }
.volume { opacity: .35; stroke: none; }
.average { fill: none; stroke-width: 1.6; }
.ma5 { stroke: var(--color-yanxu-ma5); }
.ma20 { stroke: var(--color-yanxu-ma20); stroke-dasharray: 4 3; }
.legend-ma5 { color: var(--color-yanxu-ma5-label); }.legend-ma20 { color: var(--color-yanxu-ma20); }
.crosshair line { stroke: var(--color-text-muted); stroke-dasharray: 3 4; stroke-width: .8; }
.no-data { color: var(--color-text-muted); }
</style>
