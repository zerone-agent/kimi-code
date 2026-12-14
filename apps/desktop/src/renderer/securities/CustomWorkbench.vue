<script setup lang="ts">
import { v4 as uuid } from 'uuid';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { widgetConfigSchema, type CustomWorkbenchTab } from '@moonshot-ai/app-core/api';
import { dashboardSandboxDocument, isDashboardBridgeMessage } from '@moonshot-ai/app-core/lib';
import type { CustomWorkbenchController } from './useCustomWorkbench';

const props = defineProps<{ controller: CustomWorkbenchController; page?: CustomWorkbenchTab & { web: string }; sessionId?: string; preview?: boolean }>();
const { workbench, available, editing, busy, error, revision, load, derive, openEditor, enable, readRecords, readAdvisorSource, fromSavedVersion } = props.controller;
const frameError = ref('');
const confirmation = ref<{ title: string; fields: { label: string; value: string }[]; respond: (allowed: boolean) => void }>();
function confirmWrite(allowed: boolean): void {
  confirmation.value?.respond(allowed);
  confirmation.value = undefined;
}
const theme = computed(() => {
  const color = getComputedStyle(document.documentElement);
  const tokens = [
    ['background', '--color-bg', '#fff'], ['surface', '--color-surface', '#f5f6fa'],
    ['text', '--color-text', '#1d2839'], ['muted', '--color-text-muted', '#59677c'],
    ['border', '--color-line', '#dbe2ed'], ['accent', '--accent', '#283991'],
  ];
  const values = tokens.map(([name, property, fallback]) => `--wb-${name}:${color.getPropertyValue(property ?? '').trim() || fallback}`).join(';');
  return `<style>
    :root{${values}}
    body{margin:0;background:var(--wb-background);color:var(--wb-text);font:14px/1.55 system-ui,sans-serif}
    h1,h2,h3,p{margin:0}h1{font-size:22px;line-height:1.25}h2{font-size:16px}
    button,input,select,textarea{font:inherit;box-sizing:border-box;color:inherit}
    button{appearance:none;border:1px solid var(--wb-border);border-radius:8px;padding:6px 10px;background:var(--wb-background);cursor:pointer}
    button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--wb-accent);outline-offset:2px}
    .wb-page{display:grid;gap:16px;padding:16px;max-width:1080px;margin:auto}.wb-header,.wb-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between}
    .wb-grid{display:grid;gap:12px}.wb-card{display:grid;gap:10px;padding:12px;border:1px solid var(--wb-border);border-radius:10px;background:var(--wb-background);min-width:0}
    .wb-muted{color:var(--wb-muted)}.wb-primary{background:var(--wb-accent);border-color:var(--wb-accent);color:#fff}
    .wb-table-wrap{overflow:auto}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:8px;border-bottom:1px solid var(--wb-border)}
    @media(min-width:720px){.wb-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  </style>`;
});
const frame = ref<HTMLIFrameElement>();
const channel = ref(uuid());
watch([revision, () => props.page?.web], () => { channel.value = uuid(); frameError.value = ''; confirmWrite(false); }, { flush: 'sync' });
const source = computed(() => {
  const html = props.page?.web;
  if (!html) return '';
  return dashboardSandboxDocument(theme.value + html, channel.value, widgetConfigSchema.parse({
    html, symbols: [], data_slots: [],
  }), document.querySelector<HTMLMetaElement>('meta[name="kimi-script-nonce"]')?.content);
});
let pendingReads = 0;
async function receive(event: MessageEvent<unknown>): Promise<void> {
  const target = frame.value?.contentWindow;
  const requestChannel = channel.value;
  if (!target || target !== event.source || !isDashboardBridgeMessage(event.data, requestChannel)) return;
  const { id, action, data, message } = event.data;
  if (action === 'runtime-error') frameError.value = message?.slice(0, 500) ?? '工作台脚本错误';
  if (!id) return;
  const reply = (result: unknown, failure?: string) => {
    if (target === frame.value?.contentWindow && requestChannel === channel.value) {
      target.postMessage({ version: 1, channel: requestChannel, id, ok: !failure, result, error: failure }, '*');
    }
  };
  const toolId = data && typeof data === 'object' && 'id' in data ? data.id : undefined;
  const version = revision.value;
  if (action === 'read-advisor-source') {
    const source = props.page?.advisor_sources?.find(item => item === toolId);
    if (!source || !props.sessionId || pendingReads >= 2) {
      reply(undefined, '此页签没有该资料的读取权限');
      return;
    }
    if (props.preview || editing.value) {
      reply([]);
      return;
    }
    pendingReads++;
    try {
      reply(await readAdvisorSource(source));
    } catch (cause) {
      reply(undefined, cause instanceof Error ? cause.message : '无法读取投顾资料');
    } finally {
      pendingReads--;
    }
    return;
  }
  const tool = version?.definition.tools.find(item => item.id === toolId);
  if (!version || !tool || !((action === 'read-slot' && tool.operation === 'list_records') ||
      (action === 'write-slot' && tool.operation === 'add_record' && props.page))) {
    reply(undefined, '此工作台操作不可用');
    return;
  }
  if (props.preview || editing.value) {
    if (action === 'read-slot') reply([]);
    else reply(undefined, '预览时不会保存项目记录');
    return;
  }
  let write: { request_id: string; values: Record<string, string> } | undefined;
  if (action === 'write-slot') {
    const values = data && typeof data === 'object' && 'values' in data ? data.values : undefined;
    const collection = version.definition.collections.find(item => item.id === tool.collection);
    if (confirmation.value || !collection || !values || typeof values !== 'object' || Array.isArray(values)) {
      reply(undefined, '请检查表单内容并重试');
      return;
    }
    const entries = Object.entries(values);
    if (entries.some(([key, value]) => typeof value !== 'string' || value.length > 4000 || !collection.fields.some(field => field.id === key))) {
      reply(undefined, '表单字段与工作台契约不符');
      return;
    }
    const accepted = await new Promise<boolean>(respond => {
      confirmation.value = {
        title: collection.title,
        fields: entries.map(([key, value]) => ({ label: collection.fields.find(field => field.id === key)?.label ?? key, value: String(value) })),
        respond,
      };
    });
    if (!accepted || requestChannel !== channel.value) {
      reply(undefined, '已取消保存');
      return;
    }
    write = { request_id: uuid(), values: Object.fromEntries(entries) as Record<string, string> };
  }
  if (!props.sessionId || pendingReads >= 2) {
    reply(undefined, '请在项目会话中稍后重试');
    return;
  }
  pendingReads++;
  try {
    reply(await readRecords(tool.id, version.revision, write));
  } catch (cause) {
    reply(undefined, cause instanceof Error ? cause.message : '无法读取项目记录');
  } finally {
    pendingReads--;
  }
}
onMounted(() => window.addEventListener('message', receive));
onUnmounted(() => {
  window.removeEventListener('message', receive);
  confirmWrite(false);
});


</script>

<template>
  <section v-if="page" class="custom-page">
    <iframe v-if="source" ref="frame" :title="page.label" sandbox="allow-scripts" :srcdoc="source" />
    <p v-if="frameError" role="alert">{{ frameError }}</p>

  </section>
  <section v-else class="custom-workbench">
    <div class="toolbar">
      <h2>预览版本</h2>
      <button v-if="available && !workbench" type="button" :disabled="busy" @click="derive">{{ fromSavedVersion() ? '从已保存版本派生' : '从预设派生' }}</button>
      <template v-else-if="workbench">
        <button type="button" :disabled="busy" @click="openEditor">通过对话修改</button>
        <button type="button" :disabled="busy" @click="load">刷新版本</button>
        <button v-if="!editing" type="button" @click="editing = true">预览草稿</button>
        <button v-if="editing && workbench.active" type="button" @click="editing = false">查看启用版本</button>
        <button v-if="editing" type="button" :disabled="busy || workbench.active?.revision === revision?.revision" @click="enable">在项目中启用</button>
      </template>
    </div>
    <p v-if="error || frameError" role="alert">{{ error || frameError }}</p>
    <template v-if="revision">
      <p>{{ editing ? '草稿预览' : '项目已启用' }} · 版本 {{ revision.revision }}</p>
      <p v-if="revision.definition.tabs">切换页签查看页面。</p>
      <details v-if="editing">
        <summary>Skills、Prompts 和工具契约</summary>
        <h3>Skills</h3>
        <ul><li v-for="skill in revision.definition.skills" :key="skill.id">{{ skill.title }} · {{ skill.instructions }}</li></ul>
        <h3>Prompts</h3>
        <p>{{ revision.definition.system_prompt }}</p>
        <h3>工具</h3>
        <ul><li v-for="tool in revision.definition.tools" :key="tool.id">{{ tool.id }} · {{ tool.description }}</li></ul>
      </details>
    </template>
  </section>
    <div v-if="confirmation" class="workbench-write" role="dialog" aria-label="确认保存项目记录">
      <h3>保存到{{ confirmation.title }}</h3>
      <dl><template v-for="field in confirmation.fields" :key="field.label"><dt>{{ field.label }}</dt><dd>{{ field.value }}</dd></template></dl>
      <div class="toolbar"><button type="button" @click="confirmWrite(false)">取消</button><button type="button" @click="confirmWrite(true)">保存记录</button></div>
    </div>
</template>

<style scoped>
.custom-workbench { display: grid; gap: 12px; padding: 16px; margin-bottom: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.toolbar h2 { margin-right: auto; font-weight: 600; }
.toolbar button { border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; }
.toolbar button:hover:not(:disabled) { border-color: var(--color-accent-bd); background: var(--soft); }
.toolbar button:disabled { opacity: .5; }
.workbench-write { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); }
.workbench-write dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; overflow-wrap: anywhere; }
.workbench-write dd { margin: 0; }
.custom-page iframe { min-height: 440px; background: var(--paper); }
iframe { width: 100%; min-height: 250px; border: 1px solid var(--line); border-radius: 8px; }
</style>
