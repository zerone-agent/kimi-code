<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue';
import { Dialog } from '@moonshot-ai/app-ui';
import type { Dashboard, DashboardApi, DashboardWidget, MarketSnapshot, Security } from '@moonshot-ai/app-core/api';
import DashboardSecurityPicker from './DashboardSecurityPicker.vue';

const props = defineProps<{ widget: DashboardWidget | null; board: Dashboard; api: DashboardApi; quotes: Record<string, MarketSnapshot>; busy: boolean }>();
const emit = defineEmits<{ close: []; save: [widget: DashboardWidget] }>();
const draft = ref<DashboardWidget>();
watch(() => props.widget?.id, () => { draft.value = props.widget ? structuredClone(toRaw(props.widget)) : undefined; }, { immediate: true });
const securities = computed(() => draft.value && ['indices', 'watchlist', 'candles', 'heatmap'].includes(draft.value.kind));
const charts = computed(() => props.board.widgets.filter(widget => widget.kind === 'candles'));
function symbolsChanged(symbols: string[], securities: Security[]) {
  if (!draft.value) return;
  draft.value.config.symbols = symbols;
  const security = securities.find(item => item.symbol === symbols[0]);
  const index = security ? security.kind === 'index' : /^(sh000|sz399|hk(?:HSI|HSCEI|HSTECH)$|us\.)/.test(symbols[0] ?? '');
  if (draft.value.kind === 'candles' && index) draft.value.config.adjustment = 'none';
}
function save() {
  if (!draft.value || !draft.value.title.trim() || props.busy) return;
  emit('save', structuredClone(toRaw(draft.value)));
}
</script>

<template>
  <Dialog :open="!!widget" size="md" aria-label="编辑卡片" @close="emit('close')">
    <form v-if="draft" class="widget-editor" @submit.prevent="save">
      <header><span class="eyebrow">CARD SETTINGS</span><h2>编辑卡片</h2><p>调整内容与展示，保存后应用到看板。</p></header>
      <label class="field">卡片名称<input v-model="draft.title" required maxlength="120" autofocus /></label>
      <DashboardSecurityPicker v-if="securities" :api="api" :symbols="draft.config.symbols" :quotes="quotes" @change="symbolsChanged" />
      <label v-if="draft.kind === 'watchlist'" class="field">关联价格图表<select v-model="draft.config.linked_widget_id"><option :value="undefined">不关联图表</option><option v-for="chart in charts" :key="chart.id" :value="chart.id">{{ chart.title }}</option></select><small>点击自选证券时，只切换所选图表。</small></label>
      <div v-if="draft.kind === 'candles'" class="field-row"><label class="field">显示区间<select v-model="draft.config.period"><option value="60">60 个交易日</option><option value="150">150 个交易日</option><option value="300">300 个交易日</option></select></label><label class="field">复权方式<select v-model="draft.config.adjustment"><option value="none">不复权</option><option value="forward">前复权</option><option value="backward">后复权</option></select></label></div>
      <fieldset v-if="draft.kind === 'candles'"><legend>均线</legend><label><input v-model="draft.config.averages" type="checkbox" value="5" />MA5</label><label><input v-model="draft.config.averages" type="checkbox" value="20" />MA20</label><small>指数请使用不复权。</small></fieldset>
      <label v-if="securities" class="field">打开看板时刷新<select v-model="draft.config.refresh_seconds"><option :value="30">每 30 秒</option><option :value="60">每分钟</option><option :value="300">每 5 分钟</option><option :value="900">每 15 分钟</option><option :value="3600">每小时</option></select><small>看板隐藏时暂停；后台任务请在任务中心单独设置。</small></label>
      <label v-if="draft.kind === 'note'" class="field">便签内容<textarea v-model="draft.config.text" rows="8" maxlength="20000" /></label>
      <label v-if="draft.kind === 'html'" class="field">自定义内容<textarea v-model="draft.config.html" class="html-source" rows="12" maxlength="250000" spellcheck="false" /><small>也可以回到看板，通过“修改”描述你想要的内容。</small></label>
      <footer><button type="button" class="secondary" :disabled="busy" @click="emit('close')">取消</button><button class="primary" :disabled="busy || !draft.title.trim()">{{ busy ? '正在保存…' : '保存修改' }}</button></footer>
    </form>
  </Dialog>
</template>

<style scoped>
.widget-editor { display: flex; flex-direction: column; gap: 20px; color: var(--color-text); padding: 8px; }
header h2 { margin: 6px 0; font-size: 23px; font-weight: 550; letter-spacing: -.04em; }
header p { margin: 0; font-size: 12px; color: var(--color-text-muted); }.eyebrow { font-size: 9px; letter-spacing: .17em; color: var(--color-text-muted); }
.field { display: flex; flex-direction: column; gap: 8px; font-size: 12px; font-weight: 550; }.field small, fieldset small { color: var(--color-text-muted); font-size: 10px; font-weight: 400; }
input:not([type=checkbox]), textarea, select { border: 1px solid var(--color-line); border-radius: 7px; padding: 10px; background: var(--color-bg); color: inherit; font: inherit; }
textarea { resize: vertical; line-height: 1.6; }.html-source { font-family: var(--font-mono, monospace); font-size: 11px; }
.field-row { display: flex; gap: 14px; }.field-row > * { flex: 1; }
fieldset { border: 0; padding: 0; display: flex; align-items: center; gap: 15px; font-size: 12px; }legend { margin-bottom: 8px; font-weight: 550; }fieldset label { display: flex; align-items: center; gap: 5px; }
footer { display: flex; justify-content: end; gap: 8px; border-top: 1px solid var(--color-line); padding-top: 16px; }
button { border-radius: 7px; padding: 9px 16px; font: inherit; font-size: 12px; cursor: pointer; }button:disabled { opacity: .5; cursor: default; }.secondary { background: transparent; color: inherit; border: 1px solid var(--color-line); }.primary { background: var(--color-text); color: var(--color-bg); border: 1px solid var(--color-text); }
</style>
