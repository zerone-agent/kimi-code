<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue';
import type { DashboardApi, MarketSnapshot, Security } from '@moonshot-ai/app-core/api';

const props = defineProps<{ api: DashboardApi; symbols: string[]; quotes?: Record<string, MarketSnapshot> }>();
const emit = defineEmits<{ change: [symbols: string[], securities: Security[]] }>();
const query = ref('');
const results = ref<Security[]>([]);
const known = ref<Record<string, Security>>({});
const busy = ref(false);
const error = ref('');
let search: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
watch(query, value => {
  search?.abort();
  clearTimeout(timer);
  results.value = [];
  error.value = '';
  busy.value = false;
  if (!value.trim()) return;
  const controller = new AbortController();
  search = controller;
  busy.value = true;
  timer = setTimeout(async () => {
    try {
      const found = await props.api.search(value.trim(), { signal: controller.signal });
      if (controller.signal.aborted) return;
      results.value = found;
      known.value = { ...known.value, ...Object.fromEntries(found.map(item => [item.symbol, item])) };
    } catch (cause) {
      if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (!controller.signal.aborted) busy.value = false;
    }
  }, 250);
});
function add(security: Security) {
  if (!props.symbols.includes(security.symbol) && props.symbols.length < 50) emitSelection([...props.symbols, security.symbol]);
  query.value = '';
}
function reorder(index: number, direction: number) {
  const next = [...props.symbols];
  const value = next.splice(index, 1)[0];
  if (value) next.splice(index + direction, 0, value);
  emitSelection(next);
}
function emitSelection(symbols: string[]) {
  emit('change', symbols, symbols.map(symbol => props.quotes?.[symbol]?.security ?? known.value[symbol]).filter((security): security is Security => !!security));
}
function label(symbol: string) { return props.quotes?.[symbol]?.security.name ?? known.value[symbol]?.name ?? symbol; }
onScopeDispose(() => { search?.abort(); clearTimeout(timer); });
</script>

<template>
  <div class="security-picker">
    <label class="search-label">搜索证券 <span>A 股 · 港股 · 美股</span>
      <input v-model="query" type="search" placeholder="输入名称或代码，如 宁德时代 / AAPL" autocomplete="off" />
    </label>
    <p v-if="busy" role="status">正在搜索…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="query.trim() && !results.length">没有找到匹配的证券，请尝试完整名称或代码。</p>
    <ul v-if="results.length" class="search-results" aria-label="搜索结果">
      <li v-for="security in results" :key="security.symbol">
        <button type="button" :disabled="symbols.includes(security.symbol) || symbols.length >= 50" @click="add(security)">
          <span><strong>{{ security.name }}</strong><small>{{ security.symbol }} · {{ security.exchange }} · {{ security.currency }}</small></span>
          <span>{{ symbols.includes(security.symbol) ? '已添加' : '＋' }}</span>
        </button>
      </li>
    </ul>
    <ol class="selected-list" aria-label="已选证券">
      <li v-for="(symbol, index) in symbols" :key="symbol">
        <span><strong>{{ label(symbol) }}</strong><small>{{ symbol }}</small></span>
        <button type="button" :aria-label="`上移 ${label(symbol)}`" :disabled="index === 0" @click="reorder(index, -1)">↑</button>
        <button type="button" :aria-label="`下移 ${label(symbol)}`" :disabled="index === symbols.length - 1" @click="reorder(index, 1)">↓</button>
        <button type="button" :aria-label="`移除 ${label(symbol)}`" @click="emitSelection(symbols.filter(item => item !== symbol))">×</button>
      </li>
    </ol>
    <p v-if="!symbols.length" class="empty">尚未选择证券。搜索后点击结果即可添加。</p>
    <small>{{ symbols.length }}/50 · 顺序会保存在这张卡片中</small>
  </div>
</template>

<style scoped>
.security-picker { display: flex; flex-direction: column; gap: 10px; }
.search-label { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 9px; font-weight: 550; }
.search-label span, small, p { color: var(--color-text-muted); font-weight: 400; }
input { width: 100%; border: 1px solid var(--color-line); border-radius: 8px; padding: 11px; background: var(--color-bg); color: inherit; font: inherit; }
ul, ol { margin: 0; padding: 0; list-style: none; }
.search-results { max-height: 240px; overflow: auto; border: 1px solid var(--color-line); border-radius: 8px; }
.search-results button { width: 100%; text-align: start; justify-content: space-between; padding: 10px; }
button { display: flex; align-items: center; background: none; border: 0; color: inherit; font: inherit; cursor: pointer; border-radius: 5px; padding: 5px 8px; }
button:hover { background: color-mix(in srgb, var(--color-text) 5%, transparent); }
button:disabled { opacity: .35; cursor: default; }
strong, small { display: block; }
strong { font-size: 13px; font-weight: 550; }
small { font-size: 11px; margin-top: 3px; }
.selected-list { max-height: 260px; overflow: auto; }
.selected-list li { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--color-line); padding: 8px 0; }
.selected-list li > span { flex: 1; }
p { font-size: 12px; margin: 4px 0; }
[role=alert] { color: var(--color-danger, var(--color-yanxu-picker-alert)); }
</style>
