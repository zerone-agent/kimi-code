<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { v4 as randomUUID } from 'uuid';
import { useI18n } from 'vue-i18n';
import { Markdown } from '@moonshot-ai/app-markdown';
import { resolveServerOrigin } from '../api/config';
import { hostedChatApi, refreshHostedSessions, type HostedConfig, type HostedEvent, type HostedFile, type HostedSession } from './api';
import { messagesFromHostedEvents, parseSseFrame } from './events';

const props = defineProps<{ id?: string }>();
const emit = defineEmits<{ open: [id?: string] }>();
const { t } = useI18n();

const config = ref<HostedConfig>();
const session = ref<HostedSession>();
const events = ref<HostedEvent[]>([]);
const files = ref<HostedFile[]>([]);
const selectedFile = ref<HostedFile>();
const fileText = ref('');
const fileBlob = ref<Blob>();
const filePreviewUrl = ref('');
const fileEditing = ref(false);
const selectedTextFile = computed(() => !!selectedFile.value && !!fileBlob.value && (fileBlob.value.type.startsWith('text/') || /\.(md|txt|csv|json|html)$/i.test(selectedFile.value.name)));
const draft = ref('');
const title = ref('');
const agentId = ref('');
const environmentId = ref('');
const selectedSkillIds = ref<string[]>([]);
const selectedPluginIds = ref<string[]>([]);
const pending = ref(false);
const error = ref('');
const streamText = ref('');
const cursor = ref<string>();
const showFiles = ref(false);
const uploadInput = ref<HTMLInputElement>();
const messages = computed(() => messagesFromHostedEvents(events.value));
const busy = computed(() => session.value?.status === 'running' || session.value?.status === 'stopping');
const canSend = computed(() => !!session.value && !pending.value && !busy.value && !!draft.value.trim());
const lastUserText = computed(() => messages.value.toReversed().find((message) => message.role === 'user')?.text);
const failed = computed(() => messages.value.at(-1)?.role === 'status');
let streamAbort: AbortController | undefined;
let generation = 0;
let pendingSubmission: { text: string; key: string } | undefined;

function draftKey(id: string): string {
  return `kimi-hosted-chat:draft:${resolveServerOrigin()}:${id}`;
}

function editedFileKey(id: string, path: string): string {
  return `kimi-hosted-chat:edit:${resolveServerOrigin()}:${id}:${path}`;
}

function submissionKey(id: string): string {
  return `kimi-hosted-chat:submission:${resolveServerOrigin()}:${id}`;
}

function outputKey(file: HostedFile): string {
  return `${file.artifact_id ?? file.path}:${file.version ?? ''}`;
}

function readStored(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}

function hasStored(key: string): boolean {
  try { return localStorage.getItem(key) !== null; } catch { return false; }
}

function saveStored(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { error.value = t('hostedChat.storageFailed'); }
}

function removeStored(key: string): void {
  try { localStorage.removeItem(key); } catch { error.value = t('hostedChat.storageFailed'); }
}

async function loadConfig(): Promise<void> {
  try {
    config.value = await hostedChatApi.config();
    agentId.value = config.value.agents[0]?.id ?? '';
    environmentId.value = config.value.environments[0]?.id ?? '';
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

async function loadFiles(id: string): Promise<void> {
  const [artifactResult, filesystemResult] = await Promise.allSettled([hostedChatApi.artifacts(id), hostedChatApi.files(id)]);
  if (props.id !== id) return;
  const artifacts = artifactResult.status === 'fulfilled' ? artifactResult.value.items.map((artifact) => ({
    name: artifact.name,
    path: artifact.path,
    is_dir: false,
    size_bytes: artifact.size_bytes,
    artifact_id: artifact.id,
    version: artifact.version,
    mime_type: artifact.mime_type,
  })) : [];
  const filesystem = filesystemResult.status === 'fulfilled' ? filesystemResult.value : [];
  files.value = [...artifacts, ...(Array.isArray(filesystem) ? filesystem : filesystem.items)];
  if (artifactResult.status === 'rejected' && filesystemResult.status === 'rejected') {
    error.value = String(artifactResult.reason);
  }
}

async function loadHistory(id: string, preserveStreamCursor = false): Promise<void> {
  const [current, history] = await Promise.all([hostedChatApi.session(id), hostedChatApi.events(id)]);
  if (props.id !== id) return;
  session.value = current;
  events.value = history.items;
  if (!preserveStreamCursor || !cursor.value) cursor.value = history.stream_cursor;
  streamText.value = '';
  await loadFiles(id);
}

async function follow(id: string, currentGeneration: number): Promise<void> {
  const controller = new AbortController();
  streamAbort = controller;
  try {
    const response = await hostedChatApi.stream(id, cursor.value, controller.signal);
    if (response.status === 400) cursor.value = undefined;
    if (!response.ok || !response.body) throw new Error(t('hostedChat.streamFailed'));
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (!controller.signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer = (buffer + decoder.decode(chunk.value, { stream: true })).replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = parseSseFrame(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (frame.cursor !== undefined) cursor.value = frame.cursor;
        if (frame.error) throw new Error(frame.error);
        if (frame.event && !events.value.some((item) => item.id === frame.event?.id)) {
          const event = frame.event;
          if (event.type === 'agent.delta' && event.data?.['kind'] === 'text' && typeof event.data['delta'] === 'string') {
            streamText.value += event.data['delta'];
          } else if (event.type !== 'agent.delta') {
            events.value = [...events.value, event];
            if (event.type === 'agent.message') streamText.value = '';
            if (event.type === 'session.status' && session.value && typeof event.data?.['status'] === 'string') {
              session.value = { ...session.value, status: event.data['status'] as HostedSession['status'] };
              if (event.data['status'] === 'idle') void loadFiles(id);
            }
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    if (!controller.signal.aborted) throw new Error(t('hostedChat.streamFailed'));
  } catch (cause) {
    if (controller.signal.aborted || generation !== currentGeneration) return;
    error.value = cause instanceof Error ? cause.message : String(cause);
    try { await loadHistory(id, true); } catch { return; }
    if (generation === currentGeneration) {
      await new Promise<void>((resolve) => setTimeout(resolve, 1500));
      if (generation === currentGeneration) void follow(id, currentGeneration);
    }
  }
}

watch(() => props.id, async (id) => {
  generation += 1;
  streamAbort?.abort();
  session.value = undefined;
  events.value = [];
  files.value = [];
  selectedFile.value = undefined;
  fileBlob.value = undefined;
  if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value);
  filePreviewUrl.value = '';
  streamText.value = '';
  error.value = '';
  draft.value = id ? readStored(draftKey(id)) : readStored(draftKey('new'));
  pendingSubmission = undefined;
  if (id) {
    try {
      const saved = JSON.parse(readStored(submissionKey(id))) as { text?: unknown; key?: unknown };
      if (typeof saved.text === 'string' && typeof saved.key === 'string') pendingSubmission = { text: saved.text, key: saved.key };
    } catch { pendingSubmission = undefined; }
  }
  if (!config.value) void loadConfig();
  if (!id) return;
  const currentGeneration = generation;
  try {
    await loadHistory(id);
    if (generation === currentGeneration) void follow(id, currentGeneration);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}, { immediate: true });

watch(draft, (value) => saveStored(draftKey(props.id ?? 'new'), value));
onBeforeUnmount(() => { generation += 1; streamAbort?.abort(); if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value); });

async function createChat(): Promise<void> {
  if (!agentId.value || !environmentId.value || pending.value) return;
  pending.value = true;
  error.value = '';
  try {
    const created = await hostedChatApi.create(agentId.value, environmentId.value, title.value.trim() || t('hostedChat.untitled'), selectedSkillIds.value, selectedPluginIds.value);
    saveStored(draftKey(created.id), draft.value);
    await refreshHostedSessions();
    emit('open', created.id);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending.value = false;
  }
}

async function send(text = draft.value): Promise<void> {
  if (!props.id || !session.value || pending.value || busy.value || !text.trim()) return;
  pending.value = true;
  error.value = '';
  try {
    const normalized = text.trim();
    const submission = pendingSubmission?.text === normalized ? pendingSubmission : { text: normalized, key: randomUUID() };
    pendingSubmission = submission;
    saveStored(submissionKey(props.id), JSON.stringify(submission));
    await hostedChatApi.message(props.id, normalized, submission.key);
    pendingSubmission = undefined;
    removeStored(submissionKey(props.id));
    if (text === draft.value) draft.value = '';
    session.value = { ...session.value, status: 'running' };
    await refreshHostedSessions();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
    await loadHistory(props.id).catch(() => undefined);
  } finally {
    pending.value = false;
  }
}

async function interrupt(): Promise<void> {
  if (!props.id || !busy.value || pending.value) return;
  pending.value = true;
  try {
    await hostedChatApi.interrupt(props.id);
    if (session.value) session.value = { ...session.value, status: 'stopping' };
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending.value = false;
  }
}

async function retry(): Promise<void> {
  if (!failed.value || !lastUserText.value || !window.confirm(t('hostedChat.retryConfirm'))) return;
  pendingSubmission = undefined;
  if (props.id) removeStored(submissionKey(props.id));
  await send(lastUserText.value);
}

async function rename(): Promise<void> {
  if (!props.id || !session.value) return;
  const next = window.prompt(t('hostedChat.rename'), session.value.title)?.trim();
  if (!next || next === session.value.title) return;
  try {
    session.value = await hostedChatApi.rename(props.id, next);
    await refreshHostedSessions();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

async function upload(event: Event): Promise<void> {
  if (!props.id) return;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  pending.value = true;
  try {
    await hostedChatApi.upload(props.id, file);
    session.value = await hostedChatApi.session(props.id);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending.value = false;
    input.value = '';
  }
}

async function selectFile(file: HostedFile): Promise<void> {
  if (!props.id) return;
  if (file.is_dir) {
    try {
      const result = await hostedChatApi.files(props.id, file.path);
      files.value = Array.isArray(result) ? result : result.items;
    } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
    return;
  }
  try {
    if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value);
    selectedFile.value = file;
    fileBlob.value = file.artifact_id && file.version
      ? await hostedChatApi.artifactContent(props.id, file.artifact_id, file.version)
      : await hostedChatApi.rawFile(props.id, file.path);
    filePreviewUrl.value = URL.createObjectURL(fileBlob.value);
    const key = editedFileKey(props.id, outputKey(file));
    fileText.value = hasStored(key) ? readStored(key) : (fileBlob.value.type.startsWith('text/') || /\.(md|txt|csv|json|html)$/i.test(file.name) ? await fileBlob.value.text() : '');
    fileEditing.value = false;
    showFiles.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

function downloadFile(): void {
  if (!selectedFile.value || !fileBlob.value) return;
  const edited = fileEditing.value || hasStored(editedFileKey(props.id ?? '', outputKey(selectedFile.value)));
  const blob = edited ? new Blob([fileText.value], { type: 'text/plain;charset=utf-8' }) : fileBlob.value;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = selectedFile.value.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveEdit(): void {
  if (!props.id || !selectedFile.value) return;
  saveStored(editedFileKey(props.id, outputKey(selectedFile.value)), fileText.value);
  fileEditing.value = false;
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    void send();
  }
}
</script>

<template>
  <section class="hosted-chat">
    <header class="hosted-chat-head">
      <div>
        <span class="hosted-chat-kicker">Kimi Hosted Agents</span>
        <h1>{{ session?.title ?? t('hostedChat.newChat') }}</h1>
      </div>
      <div class="hosted-chat-actions" v-if="session">
        <span class="hosted-chat-status">{{ t(`hostedChat.${session.status}`) }}</span>
        <button type="button" @click="rename">{{ t('hostedChat.rename') }}</button>
        <button type="button" @click="showFiles = !showFiles">{{ t('hostedChat.outputs') }}</button>
      </div>
    </header>

    <div v-if="!id" class="hosted-chat-start">
      <h2>{{ t('hostedChat.startTitle') }}</h2>
      <p>{{ t('hostedChat.startDescription') }}</p>
      <p v-if="config && !config.configured" class="hosted-chat-error">{{ t('hostedChat.unconfigured') }}</p>
      <template v-if="config?.configured">
        <label>{{ t('hostedChat.agent') }}<select v-model="agentId"><option v-for="agent in config.agents" :key="agent.id" :value="agent.id">{{ agent.name }}</option></select></label>
        <label>{{ t('hostedChat.environment') }}<select v-model="environmentId"><option v-for="environment in config.environments" :key="environment.id" :value="environment.id">{{ environment.name }}</option></select></label>
        <p v-if="config.capability_error" class="hosted-chat-capability-error">{{ t('hostedChat.capabilityUnavailable') }}: {{ config.capability_error }}</p>
        <fieldset v-if="config.skills.length"><legend>{{ t('hostedChat.skills') }}</legend><label v-for="skill in config.skills" :key="skill.id"><input v-model="selectedSkillIds" type="checkbox" :value="skill.id" /> {{ skill.name }}<small>{{ skill.description }}</small></label></fieldset>
        <fieldset v-if="config.plugins.length"><legend>{{ t('hostedChat.plugins') }}</legend><label v-for="plugin in config.plugins" :key="plugin.id"><input v-model="selectedPluginIds" type="checkbox" :value="plugin.id" /> {{ plugin.display_name }}<small>{{ plugin.description }}</small></label></fieldset>
        <label>{{ t('hostedChat.title') }}<input v-model="title" :placeholder="t('hostedChat.untitled')" maxlength="256" /></label>
        <button type="button" class="hosted-chat-primary" :disabled="pending || !agentId || !environmentId" @click="createChat">{{ t('hostedChat.create') }}</button>
      </template>
    </div>

    <template v-else>
      <div class="hosted-chat-scroll">
        <div class="hosted-chat-messages">
          <p v-if="!messages.length" class="hosted-chat-empty">{{ t('hostedChat.empty') }}</p>
          <article v-for="message in messages" :key="message.id" class="hosted-chat-message" :class="message.role">
            <span class="hosted-chat-role">{{ t(`hostedChat.${message.role}`) }}</span>
            <Markdown v-if="message.role === 'assistant'" :text="message.text" />
            <p v-else>{{ message.text }}</p>
          </article>
          <article v-if="streamText" class="hosted-chat-message assistant"><span class="hosted-chat-role">{{ t('hostedChat.assistant') }}</span><Markdown :text="streamText" :streaming="true" /></article>
          <p v-if="busy" class="hosted-chat-progress">{{ t('hostedChat.processing') }}</p>
          <button v-if="failed && !busy" type="button" @click="retry">{{ t('hostedChat.retry') }}</button>
        </div>
      </div>
      <div class="hosted-chat-compose">
        <div v-if="session?.resources?.length" class="hosted-chat-attachments">{{ t('hostedChat.attached') }}: {{ session.resources.filter(resource => resource.type === 'file').map(resource => resource.file_id).join(', ') }}</div>
        <div v-if="session?.agent_overrides?.skills?.length || session?.agent_overrides?.plugins?.length" class="hosted-chat-attachments">{{ t('hostedChat.selectedCapabilities') }}: {{ [...(session.agent_overrides.skills ?? []).map(item => item.skill_id), ...(session.agent_overrides.plugins ?? []).map(item => item.plugin_id)].join(', ') }}</div>
        <textarea v-model="draft" :placeholder="t('hostedChat.placeholder')" rows="3" @keydown="onComposerKeydown" />
        <div class="hosted-chat-compose-actions">
          <input ref="uploadInput" type="file" hidden @change="upload" />
          <button type="button" :disabled="pending" @click="uploadInput?.click()">{{ t('hostedChat.attach') }}</button>
          <span>{{ t('hostedChat.agentBound', { agent: session?.agent_id ?? '' }) }}</span>
          <button v-if="busy" type="button" :disabled="pending" @click="interrupt">{{ t('hostedChat.stop') }}</button>
          <button v-else type="button" class="hosted-chat-primary" :disabled="!canSend" @click="send()">{{ t('hostedChat.send') }}</button>
        </div>
      </div>
    </template>
    <p v-if="error" role="alert" class="hosted-chat-error">{{ error }}</p>

    <aside v-if="showFiles && session" class="hosted-chat-output">
      <div class="hosted-chat-output-head"><h2>{{ t('hostedChat.outputs') }}</h2><button type="button" @click="showFiles = false">×</button></div>
      <button type="button" @click="loadFiles(session.id)">{{ t('hostedChat.refresh') }}</button>
      <div class="hosted-chat-file-list"><button v-for="file in files" :key="`${file.artifact_id ?? file.path}:${file.version ?? ''}`" type="button" @click="selectFile(file)">{{ file.is_dir ? '▸' : file.artifact_id ? '◆' : '▤' }} {{ file.name }}<small v-if="file.artifact_id"> v{{ file.version }}</small></button></div>
      <div v-if="selectedFile" class="hosted-chat-preview">
        <h3>{{ selectedFile.name }}</h3>
        <textarea v-if="selectedTextFile" v-model="fileText" :readonly="!fileEditing" rows="16" />
        <iframe v-else-if="fileBlob?.type === 'application/pdf'" :src="filePreviewUrl" :title="selectedFile.name" />
        <img v-else-if="fileBlob?.type.startsWith('image/')" :src="filePreviewUrl" :alt="selectedFile.name" />
        <p v-else>{{ t('hostedChat.downloadToView') }}</p>
        <div class="hosted-chat-preview-actions">
          <button v-if="selectedTextFile && !fileEditing" type="button" @click="fileEditing = true">{{ t('hostedChat.edit') }}</button>
          <button v-if="fileEditing" type="button" @click="saveEdit">{{ t('hostedChat.save') }}</button>
          <button type="button" @click="downloadFile">{{ t('hostedChat.export') }}</button>
        </div>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.hosted-chat{display:flex;flex:1;min-width:0;min-height:0;position:relative;background:var(--color-bg-primary,white);color:var(--color-text-primary,#202020)}
.hosted-chat-head{position:absolute;inset:0 0 auto;height:68px;padding:10px 24px;border-bottom:1px solid var(--color-border,#ddd);display:flex;align-items:center;justify-content:space-between;gap:16px;background:inherit;z-index:1}
.hosted-chat-head h1{font-size:16px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hosted-chat-kicker{font-size:11px;color:var(--color-text-secondary,#777)}
.hosted-chat-actions,.hosted-chat-compose-actions,.hosted-chat-preview-actions{display:flex;align-items:center;gap:8px}
.hosted-chat button,.hosted-chat select,.hosted-chat input,.hosted-chat textarea{font:inherit}
.hosted-chat button{border:1px solid var(--color-border,#ddd);border-radius:6px;padding:6px 10px;background:transparent;cursor:pointer}
.hosted-chat button:hover{background:var(--color-bg-secondary,#f5f5f5)}
.hosted-chat button:disabled{opacity:.5;cursor:default}
.hosted-chat-primary{background:var(--color-accent,#2687ff)!important;color:white!important;border-color:transparent!important}
.hosted-chat-status{font-size:12px;color:var(--color-text-secondary,#777)}
.hosted-chat-start{max-width:500px;margin:auto;padding:90px 24px 24px;width:100%;display:flex;flex-direction:column;gap:16px}
.hosted-chat-start h2{font-size:22px;font-weight:600}.hosted-chat-start p{color:var(--color-text-secondary,#777)}
.hosted-chat-start label{display:flex;flex-direction:column;gap:5px;font-size:13px}
.hosted-chat-start select,.hosted-chat-start input{border:1px solid var(--color-border,#ddd);border-radius:6px;padding:9px;background:var(--color-bg-primary,white);color:inherit}
.hosted-chat-start fieldset{border:1px solid var(--color-border,#ddd);border-radius:6px;padding:8px 12px;max-height:140px;overflow:auto}.hosted-chat-start fieldset label{display:block;padding:3px 0}.hosted-chat-start fieldset input{vertical-align:middle}.hosted-chat-start fieldset small{display:block;color:var(--color-text-secondary,#777);margin-left:22px}.hosted-chat-capability-error{color:#b43!important}
.hosted-chat-scroll{flex:1;overflow:auto;padding:90px 24px 160px;min-width:0}
.hosted-chat-messages{max-width:760px;margin:auto;display:flex;flex-direction:column;gap:22px}
.hosted-chat-empty{text-align:center;color:var(--color-text-secondary,#777);padding-top:20vh}
.hosted-chat-message{max-width:90%;line-height:1.6;white-space:pre-wrap}
.hosted-chat-message.user{align-self:flex-end;background:var(--color-bg-secondary,#f3f3f3);padding:12px 16px;border-radius:12px}
.hosted-chat-message.tool,.hosted-chat-message.status{font-size:12px;color:var(--color-text-secondary,#777)}
.hosted-chat-role{display:block;font-size:11px;color:var(--color-text-secondary,#777);margin-bottom:4px}
.hosted-chat-progress{font-size:12px;color:var(--color-text-secondary,#777)}
.hosted-chat-compose{position:absolute;bottom:0;left:0;right:0;padding:10px 24px 18px;background:var(--color-bg-primary,white);border-top:1px solid var(--color-border,#ddd)}
.hosted-chat-compose textarea{display:block;resize:vertical;width:min(760px,100%);max-height:160px;margin:auto;border:1px solid var(--color-border,#ddd);border-radius:10px;padding:12px;background:inherit;color:inherit}
.hosted-chat-compose-actions,.hosted-chat-attachments{max-width:760px;margin:7px auto 0;font-size:12px;color:var(--color-text-secondary,#777)}
.hosted-chat-compose-actions span{margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hosted-chat-error{position:absolute;bottom:155px;left:24px;right:24px;background:var(--color-bg-primary,white);border:1px solid #c65;padding:8px 12px;border-radius:6px;color:#b43;font-size:12px;z-index:3}
.hosted-chat-output{width:min(38vw,420px);min-width:300px;overflow:auto;border-left:1px solid var(--color-border,#ddd);padding:80px 16px 20px;background:var(--color-bg-secondary,#fafafa)}
.hosted-chat-output-head{display:flex;justify-content:space-between;align-items:center}.hosted-chat-output-head h2{font-weight:600}
.hosted-chat-file-list{display:flex;flex-direction:column;gap:4px;margin:12px 0}.hosted-chat-file-list button{text-align:left}
.hosted-chat-preview{display:flex;flex-direction:column;gap:8px}.hosted-chat-preview h3{font-weight:600}.hosted-chat-preview textarea,.hosted-chat-preview iframe,.hosted-chat-preview img{width:100%;max-height:55vh;border:1px solid var(--color-border,#ddd);border-radius:6px;background:var(--color-bg-primary,white);color:inherit}.hosted-chat-preview textarea{padding:10px}
@media(max-width:900px){.hosted-chat-output{position:absolute;right:0;top:0;bottom:0;width:min(90vw,420px);z-index:2;box-shadow:-10px 0 30px #0002}.hosted-chat-compose-actions span{display:none}}
</style>
