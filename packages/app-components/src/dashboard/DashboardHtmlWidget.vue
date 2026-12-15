<script setup lang="ts">
import { v4 as uuid } from 'uuid';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { Dashboard, DashboardApi, DashboardEditTarget, DashboardWidget } from '@moonshot-ai/app-core/api';
import { dashboardSandboxDocument, isDashboardBridgeMessage } from '@moonshot-ai/app-core/lib';
import DashboardBindingsEditor from './DashboardBindingsEditor.vue';

const props = defineProps<{ board: Dashboard; widget: DashboardWidget; api: DashboardApi; selecting?: boolean; workspaces?: { id: string; name: string }[] }>();
const emit = defineEmits<{ saved: [board: Dashboard]; target: [target: DashboardEditTarget]; error: [message: string] }>();
const frame = ref<HTMLIFrameElement>();
const error = ref('');
const bindingsOpen = ref(false);
const pendingSubmit = shallowRef<{ slotId: string; finish: (accepted: boolean) => void }>();
const channel = ref(uuid());
const current = shallowRef(props.board);
const source = computed(() => dashboardSandboxDocument(props.widget.config.html, channel.value, props.widget.config, document.querySelector<HTMLMetaElement>('meta[name="kimi-script-nonce"]')?.content));
let queue: Promise<unknown> = Promise.resolve();
let requests = 0;
let windowStart = Date.now();
let alive = true;

watch(() => props.board, board => { current.value = board; });
watch([() => props.widget.id, () => props.widget.revision], () => {
  pendingSubmit.value?.finish(false);
  pendingSubmit.value = undefined;
  channel.value = uuid();
  error.value = '';
});
function sendSelection() {
  frame.value?.contentWindow?.postMessage({ version: 1, channel: channel.value, action: 'selecting', value: props.selecting === true }, '*');
}
watch(() => props.selecting, sendSelection);

async function handleRequest(action: string, data: unknown) {
  const widget = current.value.widgets.find(item => item.id === props.widget.id);
  if (!widget || widget.revision !== props.widget.revision) throw new Error('卡片已更新，请重新加载');
  if (action === 'read-state') {
    const state = { ...widget.state };
    delete state['__dashboard_draft'];
    return state;
  }
  if (action === 'read-draft') return widget.state['__dashboard_draft'] ?? {};
  if (action === 'save-state' || action === 'save-draft') {
    if (!data || typeof data !== 'object' || Array.isArray(data) || JSON.stringify(data).length > 64000) throw new Error('卡片状态必须是小于 64 KB 的 JSON 对象');
    const value = JSON.parse(JSON.stringify(data)) as DashboardWidget['state'];
    if (Object.hasOwn(value, '__dashboard_draft')) throw new Error('此状态字段由看板管理');
    const state = action === 'save-draft' ? { ...widget.state, __dashboard_draft: value } : { ...value, ...(widget.state['__dashboard_draft'] === undefined ? {} : { __dashboard_draft: widget.state['__dashboard_draft'] }) };
    const saved = await props.api.saveState(current.value.id, widget.id, current.value.revision, state);
    current.value = saved;
    emit('saved', saved);
    return { saved: true, revision: saved.revision };
  }
  if (action === 'quotes') return props.api.quotes(widget.config.symbols);
  if (action === 'read-slot' || action === 'submit') {
    const id = data && typeof data === 'object' && 'id' in data && typeof data.id === 'string' ? data.id : '';
    const slot = widget.config.data_slots.find(item => item.id === id);
    if (!slot) throw new Error('未绑定此数据来源');
    if (action === 'read-slot') return props.api.readSlot(current.value.id, widget.id, id);
    if (slot.kind !== 'task') throw new Error('只能运行已绑定的任务');
    const expectedWidgetRevision = widget.revision;
    const accepted = await new Promise<boolean>(resolve => { pendingSubmit.value = { slotId: id, finish: resolve }; });
    pendingSubmit.value = undefined;
    if (!accepted || !alive) throw new Error('已取消任务运行');
    return props.api.submitSlot(current.value.id, widget.id, id, uuid(), expectedWidgetRevision);
  }
  throw new Error('不支持的卡片请求');
}

function receive(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || !isDashboardBridgeMessage(event.data, channel.value)) return;
  const message = event.data;
  if (message.action === 'ready') { sendSelection(); return; }
  if (message.action === 'runtime-error') {
    error.value = (message.message ?? '卡片运行失败').slice(0, 500);
    emit('error', error.value);
    return;
  }
  if (message.action === 'select') {
    if (props.selecting && typeof message.selector === 'string' && message.selector.length <= 1000) emit('target', { widget_id: props.widget.id, widget_revision: props.widget.revision, selector: message.selector });
    return;
  }
  if (!message.id) return;
  if (Date.now() - windowStart > 10000) { requests = 0; windowStart = Date.now(); }
  const target = event.source as Window;
  const requestChannel = channel.value;
  const reply = (result: unknown, failure?: string) => {
    if (alive && channel.value === requestChannel) target.postMessage({ version: 1, channel: requestChannel, id: message.id, ok: failure === undefined, result, error: failure }, '*');
  };
  if (++requests > 50) { reply(undefined, '请求过于频繁，请稍后再试'); return; }
  queue = queue.then(async () => {
    if (!alive || channel.value !== requestChannel) return;
    try { reply(await handleRequest(message.action, message.data)); }
    catch (cause) { reply(undefined, cause instanceof Error ? cause.message : String(cause)); }
  });
}
onMounted(() => window.addEventListener('message', receive));
onUnmounted(() => { alive = false; pendingSubmit.value?.finish(false); window.removeEventListener('message', receive); });

function bindingSaved(board: Dashboard) {
  current.value = board;
  emit('saved', board);
}
</script>

<template>
  <div class="html-widget">
    <DashboardBindingsEditor v-if="bindingsOpen" :board="current" :widget="widget" :api="api" :workspaces="workspaces ?? []" @saved="bindingSaved" @close="bindingsOpen = false" />
    <p v-if="error" role="alert" class="html-error">{{ error }}</p>
    <div v-if="pendingSubmit" class="run-confirm" role="alertdialog" aria-label="确认运行任务">
      <p>运行数据来源「{{ pendingSubmit.slotId }}」关联的任务？任务会出现在任务中心。</p>
      <button @click="pendingSubmit.finish(false)">取消</button><button @click="pendingSubmit.finish(true)">运行任务</button>
    </div>
    <iframe v-show="!bindingsOpen" ref="frame" :key="channel" :title="widget.title" :srcdoc="source" sandbox="allow-scripts" referrerpolicy="no-referrer" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'" @load="sendSelection" />
    <footer v-if="!bindingsOpen"><button @click="bindingsOpen = true">管理数据来源</button></footer>
  </div>
</template>

<style scoped>
.html-widget { display: flex; flex-direction: column; min-height: 0; height: 100%; }
iframe { border: 0; width: 100%; flex: 1; min-height: 100px; background: white; }
.html-error { margin: 0; padding: 8px 12px; color: var(--color-danger, var(--color-yanxu-alert)); background: var(--color-surface, var(--color-yanxu-coral-soft)); font-size: 12px; }
footer { display: flex; justify-content: end; padding: 4px 10px; border-top: 1px solid var(--color-line); }
button { font: inherit; color: var(--color-text-muted); background: transparent; border: 1px solid var(--color-line); border-radius: 6px; padding: 4px 8px; cursor: pointer; font-size: 12px; }
.run-confirm { padding: 12px; background: var(--color-surface); font-size: 13px; }.run-confirm p { margin: 0 0 8px; }.run-confirm button + button { margin-left: 8px; }
</style>
