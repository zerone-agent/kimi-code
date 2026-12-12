<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { v4 as randomUUID } from 'uuid';
import { useI18n } from 'vue-i18n';
import { Markdown } from '@moonshot-ai/app-markdown';
import { Button, Icon, IconButton, Spinner } from '@moonshot-ai/app-ui';
import { resolveServerOrigin } from '../api/config';
import { hostedChatApi, refreshHostedSessions, type HostedConfig, type HostedEvent, type HostedFile, type HostedSession } from './api';
import { hostedChatDefaults } from './defaults';
import { messagesFromHostedEvents, parseSseFrame } from './events';
import HostedChatOptions from './HostedChatOptions.vue';

const props = defineProps<{ id?: string }>();
const emit = defineEmits<{ open: [id?: string] }>();
const { t } = useI18n();

const config = ref<HostedConfig>();
const loadingConfig = ref(false);
const configError = ref('');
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
const showAdvanced = ref(false);
const pending = ref(false);
const error = ref('');
const streamText = ref('');
const cursor = ref<string>();
const showFiles = ref(false);
const uploadInput = ref<HTMLInputElement>();
const messageScroll = ref<HTMLElement>();
const composerInput = ref<HTMLTextAreaElement>();
const stagedFiles = ref<File[]>([]);
const messages = computed(() => messagesFromHostedEvents(events.value));
const busy = computed(() => session.value?.status === 'running' || session.value?.status === 'stopping');
const hasSelection = computed(() => !!agentId.value && !!environmentId.value);
const canSend = computed(() => !pending.value && !!draft.value.trim() && (props.id ? session.value?.status === 'idle' : !!config.value?.configured && hasSelection.value));
const agentName = computed(() => config.value?.agents.find((agent) => agent.id === (props.id ? session.value?.agent_id : agentId.value))?.name);
const lastUserText = computed(() => messages.value.toReversed().find((message) => message.role === 'user')?.text);
const failed = computed(() => messages.value.at(-1)?.role === 'status');
let streamAbort: AbortController | undefined;
let generation = 0;
let pendingSubmission: { text: string; key: string } | undefined;
let openedChat: { id: string; files: File[]; error: string } | undefined;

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
  if (loadingConfig.value) return;
  loadingConfig.value = true;
  configError.value = '';
  try {
    config.value = await hostedChatApi.config();
    const defaults = hostedChatDefaults(config.value);
    agentId.value = defaults.agentId;
    environmentId.value = defaults.environmentId;
  } catch (cause) {
    configError.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    loadingConfig.value = false;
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

watch(() => props.id, async (id, previousId) => {
  generation += 1;
  streamAbort?.abort();
  session.value = undefined;
  events.value = [];
  files.value = [];
  selectedFile.value = undefined;
  fileBlob.value = undefined;
  if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value);
  filePreviewUrl.value = '';
  showAdvanced.value = false;
  streamText.value = '';
  const handoff = openedChat?.id === id ? openedChat : undefined;
  openedChat = undefined;
  stagedFiles.value = handoff?.files ?? [];
  error.value = handoff?.error ?? '';
  draft.value = id ? readStored(draftKey(id)) : readStored(draftKey('new'));
  pendingSubmission = undefined;
  if (!id && previousId && config.value) {
    const defaults = hostedChatDefaults(config.value);
    agentId.value = defaults.agentId;
    environmentId.value = defaults.environmentId;
    title.value = '';
    selectedSkillIds.value = [];
    selectedPluginIds.value = [];
  }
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
watch([messages, streamText], async () => {
  const scroller = messageScroll.value;
  if (!scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 96) return;
  await nextTick();
  scroller.scrollTop = scroller.scrollHeight;
});
onBeforeUnmount(() => { generation += 1; streamAbort?.abort(); if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value); });

async function createChat(): Promise<void> {
  if (!canSend.value) return;
  const initialDraft = draft.value;
  const initialText = initialDraft.trim();
  const currentGeneration = generation;
  pending.value = true;
  error.value = '';
  try {
    const initialTitle = Array.from(initialText.replace(/\s+/g, ' ')).slice(0, 80).join('');
    const created = await hostedChatApi.create(agentId.value, environmentId.value, title.value.trim() || initialTitle, selectedSkillIds.value, selectedPluginIds.value);
    saveStored(draftKey(created.id), initialDraft);
    if (generation !== currentGeneration) {
      void refreshHostedSessions().catch(() => undefined);
      return;
    }
    const remainingFiles = [...stagedFiles.value];
    let submissionError = '';
    try {
      await uploadAttachments(created.id, remainingFiles);
      await submitMessage(created.id, initialText, randomUUID());
      removeStored(draftKey(created.id));
    } catch (cause) {
      submissionError = cause instanceof Error ? cause.message : String(cause);
    }
    void refreshHostedSessions().catch(() => undefined);
    if (generation !== currentGeneration) return;
    removeStored(draftKey('new'));
    openedChat = { id: created.id, files: remainingFiles, error: submissionError };
    emit('open', created.id);
  } catch (cause) {
    if (generation === currentGeneration) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending.value = false;
  }
}

async function submitMessage(id: string, text: string, key: string): Promise<void> {
  saveStored(submissionKey(id), JSON.stringify({ text, key }));
  await hostedChatApi.message(id, text, key);
  removeStored(submissionKey(id));
}

async function send(text = draft.value): Promise<void> {
  const id = props.id;
  if (!id) return createChat();
  if (session.value?.status !== 'idle' || pending.value || !text.trim()) return;
  const currentGeneration = generation;
  const currentEvents = events.value;
  pending.value = true;
  error.value = '';
  try {
    const normalized = text.trim();
    const submission = pendingSubmission?.text === normalized ? pendingSubmission : { text: normalized, key: randomUUID() };
    await uploadAttachments(id, stagedFiles.value);
    if (generation !== currentGeneration) return;
    pendingSubmission = submission;
    await submitMessage(id, normalized, submission.key);
    void refreshHostedSessions().catch(() => undefined);
    if (generation !== currentGeneration) return;
    pendingSubmission = undefined;
    if (text === draft.value) draft.value = '';
    if (session.value && events.value === currentEvents) session.value = { ...session.value, status: 'running' };
  } catch (cause) {
    if (generation !== currentGeneration) return;
    error.value = cause instanceof Error ? cause.message : String(cause);
    await loadHistory(id).catch(() => undefined);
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

async function uploadAttachments(id: string, attachments: File[]): Promise<void> {
  while (attachments.length) {
    const file = attachments[0]!;
    await hostedChatApi.upload(id, file);
    attachments.shift();
  }
}

async function addAttachments(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const attachments = Array.from(input.files ?? []);
  input.value = '';
  if (!attachments.length || pending.value) return;
  if (attachments.some((file) => file.size > 20 * 1024 * 1024)) {
    error.value = t('hostedChat.fileTooLarge');
    return;
  }
  const id = props.id;
  error.value = '';
  const names = new Set(stagedFiles.value.map((file) => file.name));
  for (const file of attachments) {
    if (names.has(file.name)) continue;
    names.add(file.name);
    stagedFiles.value.push(file);
  }
  if (!id || !session.value) return;
  const currentGeneration = generation;
  pending.value = true;
  try {
    await uploadAttachments(id, stagedFiles.value);
    const updated = await hostedChatApi.session(id);
    if (generation === currentGeneration) session.value = updated;
  } catch (cause) {
    if (generation === currentGeneration) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending.value = false;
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

function useStarter(text: string): void {
  if (pending.value) return;
  draft.value = draft.value.trim() ? `${draft.value.trimEnd()}\n${text}` : text;
  composerInput.value?.focus();
}
</script>

<template>
  <section class="hosted-chat">
    <div class="hosted-chat-main" :class="{ 'is-new': !id }">
      <div v-if="!id" class="hosted-chat-welcome">
        <h1>{{ t('hostedChat.startTitle') }}</h1>
      </div>

      <template v-else>
        <header class="hosted-chat-head">
          <h1>{{ session?.title ?? t('hostedChat.newChat') }}</h1>
          <span v-if="session" class="hosted-chat-status">{{ t(`hostedChat.${session.status}`) }}</span>
          <Button v-if="session" size="sm" variant="ghost" @click="rename">{{ t('hostedChat.rename') }}</Button>
          <Button v-if="session" size="sm" variant="ghost" :aria-expanded="showFiles" @click="showFiles = !showFiles">{{ t('hostedChat.outputs') }}</Button>
        </header>
        <div ref="messageScroll" class="hosted-chat-scroll">
          <div class="hosted-chat-messages">
            <p v-if="session && !messages.length && !busy" class="hosted-chat-empty">{{ t('hostedChat.empty') }}</p>
            <article v-for="message in messages" :key="message.id" class="hosted-chat-message" :class="message.role">
              <span class="hosted-chat-role">{{ t(`hostedChat.${message.role}`) }}</span>
              <Markdown v-if="message.role === 'assistant'" :text="message.text" />
              <p v-else>{{ message.text }}</p>
            </article>
            <article v-if="streamText" class="hosted-chat-message assistant">
              <span class="hosted-chat-role">{{ t('hostedChat.assistant') }}</span>
              <Markdown :text="streamText" :streaming="true" />
            </article>
            <p v-if="busy" class="hosted-chat-progress">{{ t('hostedChat.processing') }}</p>
            <Button v-if="failed && !busy" size="sm" variant="secondary" @click="retry">{{ t('hostedChat.retry') }}</Button>
          </div>
        </div>
      </template>

      <div class="hosted-chat-dock">
        <form class="hosted-chat-composer" @submit.prevent="send()">
          <ul v-if="stagedFiles.length" class="hosted-chat-staged">
            <li v-for="(file, index) in stagedFiles" :key="file.name">
              <Icon name="file-text" size="sm" />
              <span :title="file.name">{{ file.name }}</span>
              <IconButton size="xs" :label="t('hostedChat.removeFile', { name: file.name })" :disabled="pending" @click="stagedFiles.splice(index, 1)">
                <Icon name="close" />
              </IconButton>
            </li>
          </ul>
          <textarea
            ref="composerInput"
            v-model="draft"
            :aria-label="t('hostedChat.message')"
            :placeholder="t('hostedChat.placeholder')"
            :readonly="!id && pending"
            :rows="id ? 2 : 3"
            maxlength="100000"
            @keydown="onComposerKeydown"
          />
          <div class="hosted-chat-toolbar">
            <input ref="uploadInput" type="file" multiple hidden @change="addAttachments" />
            <IconButton
              :disabled="pending || (!!id && !session)"
              :label="t('hostedChat.attach')"
              :tooltip="t('hostedChat.attach')"
              @click="uploadInput?.click()"
            >
              <Icon name="plus" />
            </IconButton>
            <span v-if="session?.resources?.some((resource) => resource.type === 'file')" class="hosted-chat-bound">
              {{ t('hostedChat.attached', { count: session.resources.filter((resource) => resource.type === 'file').length }) }}
            </span>
            <div class="hosted-chat-toolbar-end">
              <Button
                v-if="!id && config?.configured"
                size="sm"
                variant="ghost"
                icon="sliders"
                :title="t('hostedChat.advanced')"
                :aria-label="t('hostedChat.advanced')"
                :disabled="pending"
                @click="showAdvanced = true"
              >{{ agentName ?? t('hostedChat.advanced') }}</Button>
              <span v-else-if="agentName" class="hosted-chat-bound">{{ agentName }}</span>
              <IconButton v-if="busy" class="hosted-chat-submit" :label="t('hostedChat.stop')" :disabled="pending" @click="interrupt">
                <Icon name="stop" />
              </IconButton>
              <IconButton v-else type="submit" class="hosted-chat-submit" :label="t('hostedChat.send')" :disabled="!canSend" :aria-busy="pending">
                <Spinner v-if="pending" size="sm" />
                <Icon v-else name="send" />
              </IconButton>
            </div>
          </div>
        </form>

        <p v-if="error" role="alert" class="hosted-chat-notice is-error">{{ error }}</p>
        <div v-if="!id" class="hosted-chat-home-footer">
          <p v-if="loadingConfig" role="status" class="hosted-chat-notice">{{ t('hostedChat.connecting') }}</p>
          <div v-else-if="configError" class="hosted-chat-notice is-error">
            <span role="alert">{{ configError }}</span>
            <Button size="sm" variant="ghost" @click="loadConfig">{{ t('hostedChat.refresh') }}</Button>
          </div>
          <p v-else-if="config && !config.configured" role="status" class="hosted-chat-notice is-error">{{ t('hostedChat.unconfigured') }}</p>
          <p v-else-if="config?.configured && !hasSelection" role="status" class="hosted-chat-notice">{{ t('hostedChat.chooseCapability') }}</p>
          <div v-else-if="config?.configured" class="hosted-chat-starters">
            <Button size="sm" variant="secondary" icon="file-text" :disabled="pending" @click="useStarter(t('hostedChat.draftStarter'))">{{ t('hostedChat.draftAction') }}</Button>
            <Button size="sm" variant="secondary" icon="search" :disabled="pending" @click="useStarter(t('hostedChat.researchStarter'))">{{ t('hostedChat.researchAction') }}</Button>
            <Button size="sm" variant="secondary" icon="list" :disabled="pending" @click="useStarter(t('hostedChat.summarizeStarter'))">{{ t('hostedChat.summarizeAction') }}</Button>
          </div>
        </div>
      </div>
    </div>

    <HostedChatOptions
      v-if="!id && config?.configured"
      v-model:open="showAdvanced"
      v-model:agent-id="agentId"
      v-model:environment-id="environmentId"
      v-model:title="title"
      v-model:skill-ids="selectedSkillIds"
      v-model:plugin-ids="selectedPluginIds"
      :config="config"
    />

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
.hosted-chat {
  display: flex;
  position: relative;
  min-width: 0;
  min-height: 0;
  background: var(--color-bg);
  color: var(--color-text);
}
.hosted-chat-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.hosted-chat-main.is-new {
  justify-content: safe center;
  align-items: center;
  overflow: auto;
  padding: clamp(28px, 8vh, 88px) clamp(16px, 4vw, 48px);
}
.hosted-chat-welcome { margin-bottom: 24px; text-align: center; }
.hosted-chat-welcome h1 {
  font-size: clamp(26px, 4vw, 40px);
  font-weight: 600;
  line-height: 1.24;
  letter-spacing: -.025em;
}
.hosted-chat-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  min-height: 56px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--color-line);
}
.hosted-chat-head h1 {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-base);
  font-weight: 600;
}
.hosted-chat-status, .hosted-chat-bound, .hosted-chat-role, .hosted-chat-progress {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}
.hosted-chat-scroll { flex: 1; overflow: auto; padding: 28px clamp(16px, 4vw, 48px); }
.hosted-chat-messages {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
  max-width: 740px;
  margin: auto;
}
.hosted-chat-empty { align-self: center; color: var(--color-text-muted); padding-top: 16vh; }
.hosted-chat-message { max-width: 100%; min-width: 0; overflow-wrap: anywhere; line-height: 1.6; }
.hosted-chat-message > p { white-space: pre-wrap; }
.hosted-chat-message.user {
  align-self: flex-end;
  max-width: 88%;
  padding: 11px 15px;
  border-radius: 14px;
  background: var(--color-surface);
}
.hosted-chat-message.tool, .hosted-chat-message.status { color: var(--color-text-muted); font-size: var(--text-sm); }
.hosted-chat-role { display: block; margin-bottom: 4px; }
.hosted-chat-dock { flex: none; width: min(100%, 740px); margin: 0 auto; padding: 0 16px 16px; }
.is-new .hosted-chat-dock { padding: 0; }
.hosted-chat-composer {
  overflow: hidden;
  padding: 10px 12px;
  border: 1px solid var(--color-line);
  border-radius: 18px;
  background: var(--color-surface-raised);
}
.is-new .hosted-chat-composer {
  padding: 14px;
  box-shadow: 0 8px 24px color-mix(in srgb, var(--color-text) 8%, transparent);
}
.hosted-chat-composer:focus-within { border-color: var(--color-accent); }
.hosted-chat-composer textarea {
  display: block;
  width: 100%;
  max-height: min(30vh, 240px);
  padding: 6px 4px;
  border: 0;
  outline: none;
  resize: none;
  field-sizing: content;
  min-height: 48px;
  font: inherit;
  line-height: 1.55;
  background: transparent;
  color: inherit;
}
.is-new .hosted-chat-composer textarea { min-height: 68px; font-size: var(--text-lg); }
.hosted-chat-composer textarea::placeholder { color: var(--color-text-muted); }
.hosted-chat-toolbar, .hosted-chat-toolbar-end { display: flex; align-items: center; gap: 6px; min-width: 0; }
.hosted-chat-toolbar-end { margin-left: auto; }
.hosted-chat-toolbar-end :deep(.ui-button__content) { max-width: min(42vw, 220px); overflow: hidden; }
.hosted-chat-toolbar-end :deep(.ui-button) { overflow: hidden; }
.hosted-chat-submit.ui-icon-button {
  border-radius: 11px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.hosted-chat-submit.ui-icon-button:hover:not(:disabled) { background: var(--color-accent-hover); }
.hosted-chat-submit.ui-icon-button:disabled { background: var(--color-surface); color: var(--color-text-muted); opacity: 1; }
.hosted-chat-staged { display: flex; flex-wrap: wrap; gap: 5px; padding: 0 4px 5px; list-style: none; }
.hosted-chat-staged li {
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: min(100%, 240px);
  padding: 2px 5px 2px 8px;
  border-radius: var(--radius-md);
  background: var(--color-surface);
  font-size: var(--text-xs);
}
.hosted-chat-staged li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hosted-chat-home-footer { min-height: 55px; padding-top: 14px; }
.hosted-chat-starters { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.hosted-chat-starters :deep(.ui-button) { border-radius: var(--radius-full); }
.hosted-chat-notice {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
.hosted-chat-home-footer .hosted-chat-notice { text-align: center; }
.hosted-chat-notice.is-error { color: var(--color-danger); margin-top: 4px; }
.hosted-chat-output {
  flex: 0 0 min(38vw, 420px);
  min-width: min(300px, 100%);
  overflow: auto;
  border-left: 1px solid var(--color-line);
  padding: 16px;
  background: var(--color-surface);
}
.hosted-chat-output button {
  padding: 6px 9px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  cursor: pointer;
}
.hosted-chat-output button:hover { background: var(--color-hover); }
.hosted-chat-output-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.hosted-chat-output-head h2, .hosted-chat-preview h3 { font-weight: 600; }
.hosted-chat-file-list, .hosted-chat-preview { display: flex; flex-direction: column; gap: 6px; }
.hosted-chat-file-list { margin: 12px 0; }
.hosted-chat-file-list button { text-align: left; }
.hosted-chat-preview-actions { display: flex; gap: 6px; }
.hosted-chat-preview textarea, .hosted-chat-preview iframe, .hosted-chat-preview img {
  width: 100%;
  max-height: 55vh;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  color: inherit;
}
.hosted-chat-preview textarea { padding: 10px; }
@media (max-width: 900px) {
  .hosted-chat-output {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 2;
    width: min(90%, 420px);
    box-shadow: -10px 0 30px rgb(0 0 0 / .12);
  }
}
</style>
