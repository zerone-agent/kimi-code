<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { v4 as randomUUID } from 'uuid';
import { useI18n } from 'vue-i18n';
import { Markdown } from '@moonshot-ai/app-markdown';
import { MessageTime, TurnFold, WorkingIndicator } from '@moonshot-ai/app-components';
import { copyTextToClipboard, isMacosDesktop } from '@moonshot-ai/app-core/lib';
import { Button, Icon, IconButton, Select, Spinner, useImeComposition } from '@moonshot-ai/app-ui';
import { resolveServerOrigin } from '../api/config';
import { HostedChatRequestError, hostedChatApi, hostedSessions, refreshHostedSessions, type HostedEvent, type HostedFile, type HostedSession } from './api';
import { hostedChatDefaults } from './defaults';
import { hostedTranscript, messagesFromHostedEvents, parseSseFrame, type HostedTextMessage } from './events';
import SessionHeaderTitle from '../components/chat/SessionHeaderTitle.vue';
import type { HostedChatSetup } from './setup';

const props = defineProps<{ id?: string; research?: boolean; setup: HostedChatSetup }>();
const emit = defineEmits<{ open: [id?: string]; configureCredentials: [] }>();
const { t } = useI18n();
const { handleCompositionStart, handleCompositionEnd, isComposingKeyEvent } = useImeComposition();

const {
  config, loadingConfig, configError, loadConfig, credentialsRevision, agentId, environmentId, agentOptions,
  initialChats,
  draft: newDraft, attachments: newAttachments, researchDraft, researchAttachments, submitting, resetDraft,
} = props.setup;
const chatTemplates = [
  { id: 'market', icon: 'globe' },
  { id: 'companies', icon: 'tree-view' },
  { id: 'industry', icon: 'microscope' },
  { id: 'briefing', icon: 'file-text' },
] as const;
const researchTemplates = [
  { id: 'industry', icon: 'microscope' },
  { id: 'companies', icon: 'tree-view' },
  { id: 'financials', icon: 'file-text' },
  { id: 'policy', icon: 'globe' },
] as const;
const welcomeContent = computed(() => props.research ? 'research' : 'home');
const templates = computed(() => props.research ? researchTemplates : chatTemplates);
const session = ref<HostedSession>();
const editableTitle = ref<InstanceType<typeof SessionHeaderTitle> | null>(null);
const sessionTitle = computed(() => session.value?.title ?? hostedSessions.value.find((item) => item.id === props.id)?.title);
const events = ref<HostedEvent[]>([]);
const files = ref<HostedFile[]>([]);
const selectedFile = ref<HostedFile>();
const fileText = ref('');
const fileBlob = ref<Blob>();
const filePreviewUrl = ref('');
const fileEditing = ref(false);
const selectedTextFile = computed(() => !!selectedFile.value && !!fileBlob.value && (fileBlob.value.type.startsWith('text/') || /\.(md|txt|csv|json|html)$/i.test(selectedFile.value.name)));
const existingDraft = ref('');
const draft = computed({
  get: () => props.id ? existingDraft.value : (props.research ? researchDraft.value : newDraft.value) ?? '',
  set: (value) => {
    if (props.id) {
      existingDraft.value = value;
      saveStored(draftKey(props.id), value);
    } else if (props.research) researchDraft.value = value;
    else newDraft.value = value;
  },
});
const pending = ref(false);
const loadingHistory = ref(false);
const initialPrompt = ref('');
const isPending = computed(() => pending.value || (props.id ? loadingHistory.value : submitting.value));
const error = ref('');
const streamText = ref('');
const streamThinking = ref('');
const copiedMessageId = ref<string>();
const cursor = ref<string>();
const showFiles = ref(false);
const uploadInput = ref<HTMLInputElement>();
const messageScroll = ref<HTMLElement>();
const composerInput = ref<HTMLTextAreaElement>();
const existingAttachments = ref<File[]>([]);
const stagedFiles = computed(() => props.id ? existingAttachments.value : props.research ? researchAttachments.value : newAttachments.value);
const busy = computed(() => session.value?.status === 'running' || session.value?.status === 'stopping');
const hasThinkingText = computed(() => !!streamThinking.value);
const messages = computed(() => {
  const history = messagesFromHostedEvents(events.value, busy.value ? { hasThinkingText: hasThinkingText.value } : undefined);
  if (initialPrompt.value) history.unshift({ id: 'initial-prompt', role: 'user', text: initialPrompt.value });
  return history;
});
const transcript = computed(() => hostedTranscript(messages.value, events.value, {
  live: busy.value,
  thinking: streamThinking.value,
  toolLabel: t('hostedChat.tool'),
}));
const researchDefaults = computed(() => config.value && hostedChatDefaults(config.value, 'research'));
const targetAgentId = computed(() => props.research ? researchDefaults.value?.agentId : agentId.value);
const targetEnvironmentId = computed(() => (props.research ? researchDefaults.value?.environmentId : '') || environmentId.value);
const hasSelection = computed(() => !!targetAgentId.value && !!targetEnvironmentId.value);
const canSend = computed(() => !isPending.value && !!draft.value.trim() && (props.id ? session.value?.status === 'idle' : !!config.value?.configured && hasSelection.value));
const agentName = computed(() => config.value?.agents.find((agent) => agent.id === (props.id ? session.value?.agent_id : targetAgentId.value))?.name);
const lastUserText = computed(() => {
  const message = messages.value.findLast((item) => item.role === 'user');
  return message?.role === 'user' ? message.text : undefined;
});
const failed = computed(() => messages.value.at(-1)?.role === 'status');
let streamAbort: AbortController | undefined;
let copyFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
let filesRequest = 0;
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

function sessionKey(id: string): string {
  return `${resolveServerOrigin()}:${id}`;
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

async function loadFiles(id: string): Promise<void> {
  const currentGeneration = generation;
  const request = ++filesRequest;
  const [artifactResult, filesystemResult] = await Promise.allSettled([hostedChatApi.artifacts(id), hostedChatApi.files(id)]);
  if (generation !== currentGeneration || props.id !== id || request !== filesRequest) return;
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
  if (!error.value && artifactResult.status === 'rejected' && filesystemResult.status === 'rejected') {
    error.value = String(artifactResult.reason);
  }
}

async function loadHistory(id: string, refresh = false): Promise<void> {
  const currentGeneration = generation;
  const history = await hostedChatApi.events(id, refresh);
  const current = history.session ?? await hostedChatApi.session(id);
  if (generation !== currentGeneration || props.id !== id) return;
  session.value = current;
  events.value = history.items;
  if (history.items.some((event) => event.type === 'user.message')) initialPrompt.value = '';
  cursor.value = history.stream_cursor;
  resetStreamingOutput();
}

function showHistoryError(cause: unknown): void {
  if (cause instanceof HostedChatRequestError && [401, 403, 404].includes(cause.status)) {
    session.value = undefined;
    events.value = [];
    initialPrompt.value = '';
  }
  if (!error.value) error.value = cause instanceof Error ? cause.message : String(cause);
}

async function syncHistory(): Promise<void> {
  const id = props.id;
  if (!id || isPending.value || busy.value) return;
  const currentGeneration = generation;
  streamAbort?.abort();
  loadingHistory.value = true;
  error.value = '';
  try {
    await loadHistory(id, true);
    if (generation === currentGeneration && busy.value) void follow(id, currentGeneration);
  } catch (cause) {
    if (generation === currentGeneration) showHistoryError(cause);
  } finally {
    if (generation === currentGeneration) loadingHistory.value = false;
  }
}

function toggleFiles(): void {
  showFiles.value = !showFiles.value;
  if (showFiles.value && props.id) void loadFiles(props.id);
}

function resetStreamingOutput(): void {
  streamText.value = '';
  streamThinking.value = '';
}

function receiveHostedEvent(event: HostedEvent, id: string): void {
  if (event.type === 'agent.delta') {
    const delta = event.data?.['delta'];
    if (typeof delta !== 'string') return;
    if (event.data?.['kind'] === 'text') streamText.value += delta;
    if (event.data?.['kind'] === 'thinking') streamThinking.value += delta;
    return;
  }
  events.value = [...events.value, event];
  if (event.type === 'user.message') initialPrompt.value = '';
  if (event.type === 'agent.thinking') streamThinking.value = '';
  if (event.type === 'agent.message' || event.type === 'session.error') resetStreamingOutput();
  if (!session.value) return;
  if (event.type === 'session.status' && typeof event.data?.['status'] === 'string') {
    const status = event.data['status'] as HostedSession['status'];
    const wasBusy = busy.value;
    session.value = { ...session.value, status };
    if (status === 'idle' || status === 'terminated') resetStreamingOutput();
    if (wasBusy && (status === 'idle' || status === 'terminated')) {
      if (showFiles.value) void loadFiles(id);
    }
  }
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
        const event = frame.event;
        if (event && !events.value.some((item) => item.id === event.id)) receiveHostedEvent(event, id);
        boundary = buffer.indexOf('\n\n');
      }
    }
    if (!controller.signal.aborted && busy.value) throw new Error(t('hostedChat.streamFailed'));
  } catch (cause) {
    if (controller.signal.aborted || generation !== currentGeneration) return;
    error.value = cause instanceof Error ? cause.message : String(cause);
    if (!cursor.value) {
      try { await loadHistory(id, true); } catch { return; }
    }
    if (generation === currentGeneration) {
      await new Promise<void>((resolve) => setTimeout(resolve, 1500));
      if (generation === currentGeneration) void follow(id, currentGeneration);
    }
  } finally {
    if (streamAbort === controller) streamAbort = undefined;
  }
}

watch([() => props.id, () => props.research, credentialsRevision], async ([id, research]) => {
  generation += 1;
  streamAbort?.abort();
  const key = id ? sessionKey(id) : '';
  const initial = initialChats.get(key);
  session.value = initial?.session;
  events.value = [];
  initialPrompt.value = initial?.text ?? '';
  loadingHistory.value = !!id;
  cursor.value = undefined;
  showFiles.value = false;
  files.value = [];
  selectedFile.value = undefined;
  fileBlob.value = undefined;
  if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value);
  filePreviewUrl.value = '';
  resetStreamingOutput();
  clearTimeout(copyFeedbackTimer);
  copiedMessageId.value = undefined;
  existingAttachments.value = initial?.files ?? [];
  error.value = '';
  if (id) existingDraft.value = initial ? '' : readStored(draftKey(id));
  else if (research) researchDraft.value ??= readStored(draftKey('research'));
  else newDraft.value ??= readStored(draftKey('new'));
  pendingSubmission = undefined;
  if (!id && !config.value) void loadConfig();
  if (!id) return;
  const currentGeneration = generation;
  try {
    let submitted = false;
    if (initial) {
      const submissionError = await initial.submission;
      submitted = !submissionError;
      if (!submissionError && initialChats.get(key) === initial) initialChats.delete(key);
      if (generation !== currentGeneration) return;
      if (submissionError) {
        initialChats.delete(key);
        error.value = submissionError;
        initialPrompt.value = '';
        existingDraft.value = readStored(draftKey(id));
      }
    }
    try {
      const saved = JSON.parse(readStored(submissionKey(id))) as { text?: unknown; key?: unknown };
      if (typeof saved.text === 'string' && typeof saved.key === 'string') pendingSubmission = { text: saved.text, key: saved.key };
    } catch { pendingSubmission = undefined; }
    await loadHistory(id);
    if (generation === currentGeneration && (busy.value || submitted)) void follow(id, currentGeneration);
  } catch (cause) {
    if (generation === currentGeneration) showHistoryError(cause);
  } finally {
    if (generation === currentGeneration) loadingHistory.value = false;
  }
}, { immediate: true });

watch(newDraft, (value) => { if (value !== undefined) saveStored(draftKey('new'), value); });
watch(researchDraft, (value) => { if (value !== undefined) saveStored(draftKey('research'), value); });
watch([messages, streamText, streamThinking], async () => {
  const scroller = messageScroll.value;
  if (!scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 96) return;
  await nextTick();
  scroller.scrollTop = scroller.scrollHeight;
});
onBeforeUnmount(() => {
  generation += 1;
  streamAbort?.abort();
  clearTimeout(copyFeedbackTimer);
  if (filePreviewUrl.value) URL.revokeObjectURL(filePreviewUrl.value);
});

async function copyMessage(message: HostedTextMessage): Promise<void> {
  const currentGeneration = generation;
  if (!await copyTextToClipboard(message.text) || generation !== currentGeneration) return;
  clearTimeout(copyFeedbackTimer);
  copiedMessageId.value = message.id;
  copyFeedbackTimer = setTimeout(() => { copiedMessageId.value = undefined; }, 1400);
}

async function createChat(): Promise<void> {
  const agent = targetAgentId.value;
  const environment = targetEnvironmentId.value;
  if (!canSend.value || !agent || !environment) return;
  const research = props.research;
  const initialDraft = draft.value;
  const initialText = initialDraft.trim();
  const remainingFiles = ref([...stagedFiles.value]).value;
  const currentGeneration = generation;
  const revision = credentialsRevision.value;
  submitting.value = true;
  error.value = '';
  try {
    const initialTitle = Array.from(initialText.replace(/\s+/g, ' ')).slice(0, 80).join('');
    const created = await hostedChatApi.create(agent, environment, initialTitle);
    saveStored(draftKey(created.id), initialDraft);
    if (generation !== currentGeneration) {
      void refreshHostedSessions().catch(() => undefined);
      return;
    }
    const submission = (async () => {
      try {
        await uploadAttachments(created.id, remainingFiles);
        if (revision !== credentialsRevision.value) return '';
        await submitMessage(created.id, initialText, randomUUID());
        removeStored(draftKey(created.id));
        return '';
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause);
      } finally {
        if (revision === credentialsRevision.value) void refreshHostedSessions().catch(() => undefined);
      }
    })();
    initialChats.set(sessionKey(created.id), { session: created, text: initialText, files: remainingFiles, submission });
    removeStored(draftKey(research ? 'research' : 'new'));
    if (research) {
      researchDraft.value = undefined;
      researchAttachments.value = [];
    } else resetDraft();
    emit('open', created.id);
  } catch (cause) {
    if (generation === currentGeneration) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    submitting.value = false;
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
  if (session.value?.status !== 'idle' || isPending.value || !text.trim()) return;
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
    if (!streamAbort || streamAbort.signal.aborted) void follow(id, currentGeneration);
  } catch (cause) {
    if (generation !== currentGeneration) return;
    error.value = cause instanceof Error ? cause.message : String(cause);
    await loadHistory(id, true).catch(() => undefined);
  } finally {
    pending.value = false;
  }
}

async function interrupt(): Promise<void> {
  if (!props.id || !busy.value || isPending.value) return;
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

async function rename(title: string): Promise<void> {
  const id = props.id;
  if (!id || !session.value || loadingHistory.value) return;
  try {
    const renamed = await hostedChatApi.rename(id, title);
    if (props.id === id) session.value = renamed;
    await refreshHostedSessions();
  } catch (cause) {
    if (props.id === id) error.value = cause instanceof Error ? cause.message : String(cause);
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
  if (!attachments.length || isPending.value) return;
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
  if (event.key === 'Enter' && !event.shiftKey && !isComposingKeyEvent(event)) {
    event.preventDefault();
    void send();
  }
}

function useStarter(text: string): void {
  if (isPending.value) return;
  draft.value = text;
  composerInput.value?.focus();
}
</script>

<template>
  <section class="hosted-chat yanxu-theme yanxu-compact-page">
    <div class="hosted-chat-main" :class="{ 'is-new': !id }">
      <div v-if="!id" class="hosted-chat-welcome yanxu-start-brand">
        <h1>{{ t('hostedChat.startTitle') }}</h1>
        <p>{{ t(`hostedChat.${welcomeContent}.intro`) }}</p>
      </div>

      <template v-else>
        <header class="chat-header hosted-chat-head" :class="{ 'macos-desktop': isMacosDesktop }">
          <div class="ch-id">
            <SessionHeaderTitle ref="editableTitle" heading :session-id="id" :title="sessionTitle ?? t('hostedChat.newChat')" :rename-label="t('hostedChat.rename')" @rename="rename" />
          </div>
          <IconButton v-if="session" size="sm" :disabled="loadingHistory" :label="t('hostedChat.rename')" :tooltip="t('hostedChat.rename')" @click="editableTitle?.startRename()">
            <Icon name="pencil" size="sm" />
          </IconButton>
          <div class="ch-spacer" />
          <span v-if="session" class="hosted-chat-status">{{ t(`hostedChat.${session.status}`) }}</span>
          <IconButton size="sm" :disabled="isPending || busy" :label="t('hostedChat.syncHistory')" :tooltip="t('hostedChat.syncHistory')" @click="syncHistory">
            <Icon name="refresh" size="sm" />
          </IconButton>
          <IconButton v-if="session" size="sm" :aria-expanded="showFiles" :label="t('hostedChat.outputs')" :tooltip="t('hostedChat.outputs')" @click="toggleFiles">
            <Icon name="file-text" size="sm" />
          </IconButton>
        </header>
        <div ref="messageScroll" class="hosted-chat-scroll">
          <div class="hosted-chat-messages">
            <p v-if="loadingHistory && !messages.length" role="status" class="hosted-chat-empty">{{ t('hostedChat.loadingHistory') }}</p>
            <p v-else-if="session && !messages.length && !busy" class="hosted-chat-empty">{{ t('hostedChat.empty') }}</p>
            <article
              v-for="message in transcript"
              :key="message.id"
              class="hosted-chat-message"
              :class="message.role"
              :aria-label="message.role === 'user' || message.role === 'assistant' ? t(`hostedChat.${message.role}`) : undefined"
            >
              <TurnFold
                v-if="message.role === 'work'"
                :items="message.blocks"
                :live="message.live"
                :created-ms="message.startedAt"
                :duration-ms="message.durationMs"
                :streaming-tail-index="message.streamingTailIndex"
                mobile
              />
              <template v-else-if="message.role === 'user' || message.role === 'assistant'">
                <p v-if="message.role === 'user'" class="hosted-chat-user-bubble">{{ message.text }}</p>
                <Markdown v-else :text="message.text" />
                <div class="hosted-chat-message-meta">
                  <IconButton size="xs" :label="t('filePreview.copy')" :tooltip="t('filePreview.copy')" @click="copyMessage(message)">
                    <Icon :name="copiedMessageId === message.id ? 'check' : 'copy'" size="sm" />
                  </IconButton>
                  <MessageTime v-if="message.createdAt" :time="message.createdAt" />
                </div>
              </template>
              <template v-else>
                <span class="hosted-chat-role">{{ t(`hostedChat.${message.role}`) }}</span>
                <p>{{ message.text }}</p>
              </template>
            </article>
            <article v-if="streamText" class="hosted-chat-message assistant" :aria-label="t('hostedChat.assistant')">
              <Markdown :text="streamText" :streaming="true" />
            </article>
            <WorkingIndicator v-if="busy || initialPrompt || (messages.length && !failed)" :idle="!busy && !initialPrompt" :label="busy || initialPrompt ? t('hostedChat.processing') : ''" />
            <Button v-if="failed && !busy" size="sm" variant="secondary" :disabled="isPending" @click="retry">{{ t('hostedChat.retry') }}</Button>
          </div>
        </div>
      </template>

      <div class="hosted-chat-dock securities-composer">
        <form class="hosted-chat-composer composer-card" @submit.prevent="send()">
          <ul v-if="stagedFiles.length" class="hosted-chat-staged">
            <li v-for="(file, index) in stagedFiles" :key="file.name">
              <Icon name="file-text" size="sm" />
              <span :title="file.name">{{ file.name }}</span>
              <IconButton size="xs" :label="t('hostedChat.removeFile', { name: file.name })" :disabled="isPending" @click="stagedFiles.splice(index, 1)">
                <Icon name="close" />
              </IconButton>
            </li>
          </ul>
          <div class="cin-wrap">
            <textarea
              ref="composerInput"
              v-model="draft"
              :aria-label="t('hostedChat.message')"
              :placeholder="t(id ? 'hostedChat.placeholder' : `hostedChat.${welcomeContent}.placeholder`)"
              :readonly="(!id && isPending) || (!!initialPrompt && loadingHistory)"
              :rows="id ? 2 : 3"
              maxlength="100000"
              @compositionstart="handleCompositionStart"
              @compositionend="handleCompositionEnd"
              @keydown="onComposerKeydown"
            />
          </div>
          <div class="toolbar">
            <input ref="uploadInput" type="file" multiple hidden @change="addAttachments" />
            <IconButton
              class="composer-attach"
              :disabled="isPending || (!!id && !session)"
              :label="t('hostedChat.attach')"
              :tooltip="t('hostedChat.attach')"
              @click="uploadInput?.click()"
            >
              <Icon name="plus" />
            </IconButton>
            <span v-if="session?.resources?.some((resource) => resource.type === 'file')" class="hosted-chat-bound">
              {{ t('hostedChat.attached', { count: session.resources.filter((resource) => resource.type === 'file').length }) }}
            </span>
            <div class="hosted-chat-toolbar-end toolbar-right">
              <div v-if="!id && !research && config?.configured" class="hosted-chat-agent-picker">
                <Select
                  v-model="agentId"
                  :options="agentOptions"
                  open-at-start
                  fit-menu-to-options
                  size="sm"
                  :aria-label="t('hostedChat.switchAgent')"
                  :placeholder="t('hostedChat.chooseAgent')"
                  :disabled="isPending"
                />
              </div>
              <span v-else-if="agentName" class="hosted-chat-bound">{{ agentName }}</span>
              <button v-if="busy" type="button" class="stop" :aria-label="t('hostedChat.stop')" :disabled="isPending" @click="interrupt">
                <Icon name="stop" />
              </button>
              <button v-else type="submit" class="send" :class="{ 'is-starting': isPending }" :aria-label="t(research ? 'hostedChat.research.send' : 'hostedChat.send')" :disabled="!canSend" :aria-busy="isPending">
                <Spinner v-if="isPending" size="sm" />
                <Icon v-else name="send" />
              </button>
            </div>
          </div>
        </form>

        <div v-if="!id || error || config?.configured === false" class="hosted-chat-dock-footer">
          <div v-if="config?.configured === false" class="hosted-chat-notice is-error">
            <span role="status">{{ t('hostedChat.unconfigured') }}</span>
            <Button size="sm" variant="ghost" @click="emit('configureCredentials')">{{ t('hostedChat.configureCredentials') }}</Button>
          </div>
          <p v-else-if="error" role="alert" class="hosted-chat-notice is-error">{{ error }}</p>
          <div v-if="!id" class="hosted-chat-home-footer">
            <p class="hosted-chat-home-context">
              <Icon :name="research ? 'microscope' : 'side-chat'" size="sm" aria-hidden="true" />
              {{ t(`hostedChat.${welcomeContent}.context`) }}
            </p>
            <p v-if="loadingConfig" role="status" class="hosted-chat-notice">{{ t('hostedChat.connecting') }}</p>
            <div v-else-if="configError" class="hosted-chat-notice is-error">
              <span role="alert">{{ configError }}</span>
              <Button size="sm" variant="ghost" @click="loadConfig">{{ t('hostedChat.refresh') }}</Button>
            </div>
            <div v-else-if="research && config?.configured && !targetAgentId" class="hosted-chat-notice">
              <span role="status">{{ t('hostedChat.research.agentUnavailable') }}</span>
              <Button size="sm" variant="ghost" @click="loadConfig">{{ t('hostedChat.refresh') }}</Button>
            </div>
            <p v-else-if="config?.configured && !hasSelection" role="status" class="hosted-chat-notice">{{ t(research ? 'hostedChat.research.environmentUnavailable' : 'hostedChat.chooseCapability') }}</p>
            <div class="hosted-chat-templates" role="group" :aria-label="t(`hostedChat.${welcomeContent}.templates`)">
              <button
                v-for="template in templates"
                :key="template.id"
                class="hosted-chat-template"
                type="button"
                :disabled="isPending"
                @click="useStarter(t(`hostedChat.${welcomeContent}.cards.${template.id}.prompt`))"
              >
                <span class="hosted-chat-template-icon"><Icon :name="template.icon" size="sm" aria-hidden="true" /></span>
                <span class="hosted-chat-template-copy">
                  <strong>{{ t(`hostedChat.${welcomeContent}.cards.${template.id}.title`) }}</strong>
                  <span>{{ t(`hostedChat.${welcomeContent}.cards.${template.id}.description`) }}</span>
                </span>
                <Icon class="hosted-chat-template-arrow" name="arrow-right" size="sm" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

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
  align-items: center;
  justify-content: safe center;
  overflow: auto;
  scrollbar-gutter: stable both-edges;
  padding: 44px 32px;
}
.hosted-chat-welcome { flex: none; padding-bottom: 46px; text-align: center; }
.hosted-chat-status, .hosted-chat-bound, .hosted-chat-role {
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
.hosted-chat-message { max-width: 100%; min-width: 0; overflow-wrap: anywhere; line-height: var(--leading-normal); }
.hosted-chat-message.work { width: 100%; }
.hosted-chat-message > p { white-space: pre-wrap; }
.hosted-chat-message.user {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  align-self: flex-end;
  max-width: min(640px, 78%);
}
.hosted-chat-user-bubble {
  max-width: 100%;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  background: var(--color-user-bubble-bg);
  font-size: var(--content-font-size);
}
.hosted-chat-message-meta {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin-top: 6px;
  user-select: none;
}
.hosted-chat-message.user .hosted-chat-message-meta { justify-content: flex-end; }
.hosted-chat-message-meta :deep(.msg-time) { color: var(--color-text-muted); opacity: 1; }
.hosted-chat-message.assistant, .hosted-chat-message.thinking { width: 100%; }
.hosted-chat-message.thinking + .hosted-chat-message.assistant { margin-top: calc(-1 * var(--space-2)); }
.hosted-chat-message.status { color: var(--color-text-muted); font-size: var(--text-sm); }
.hosted-chat-role { display: block; margin-bottom: 4px; }
.hosted-chat-dock { flex: none; box-sizing: border-box; width: min(100%, 760px); margin: 0 auto; padding: 0 16px 14px; }
.is-new .hosted-chat-dock { width: min(100%, 800px); margin: 0; padding: 0; container-type: inline-size; }
.hosted-chat-composer textarea {
  display: block;
  width: 100%;
  max-height: min(30vh, 240px);
  padding: 0;
  border: 0;
  outline: none;
  resize: none;
  field-sizing: content;
  min-height: 62px;
  font: inherit;
  font-size: 15px;
  line-height: 1.8;
  background: transparent;
  color: inherit;
}
.is-new .hosted-chat-composer textarea { min-height: 84px; font-size: 15px; }
.hosted-chat-composer textarea::placeholder { color: var(--color-yanxu-faint); }
.hosted-chat-dock.securities-composer .composer-card {
  background: var(--color-bg);
  border-color: var(--color-line-strong);
}
.hosted-chat-dock.securities-composer .composer-card:focus-within { border-color: var(--color-accent); }
.hosted-chat-dock.securities-composer .stop { border-radius: 8px; }
.hosted-chat-toolbar-end { display: flex; align-items: center; gap: 6px; min-width: 0; }
.hosted-chat-toolbar-end { margin-left: auto; }
.hosted-chat-agent-picker { width: auto; min-width: 0; max-width: min(48vw, 260px); }
.hosted-chat-agent-picker :deep(.ui-select__trigger:not(:hover):not(:focus-visible)) { border-color: transparent; background: transparent; }
.is-new .hosted-chat-agent-picker :deep(.ui-select__trigger) { border-radius: var(--yanxu-control-radius); }
.hosted-chat-composer .stop:disabled { cursor: not-allowed; opacity: var(--opacity-send-disabled); }
.hosted-chat-composer .send.is-starting:disabled { background: var(--color-send-bg); color: var(--color-send-icon); }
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
.hosted-chat-home-footer { display: grid; gap: var(--yanxu-card-gap); padding-top: 18px; }
.hosted-chat-home-context {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: var(--space-2);
  min-height: 36px;
  margin: 0;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  text-align: center;
}
.hosted-chat-home-context :deep(svg) { flex: none; }
.hosted-chat-templates {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--yanxu-card-gap);
}
.hosted-chat-template {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 78px;
  padding: 14px;
  border: 1px solid var(--color-line);
  border-radius: var(--yanxu-control-radius);
  background: var(--color-surface-raised);
  color: var(--color-text);
  font: inherit;
  font-size: var(--text-sm);
  text-align: start;
  cursor: pointer;
}
.hosted-chat-template:hover:not(:disabled) { background: var(--color-hover); border-color: var(--color-accent-bd); }
.hosted-chat-template:disabled { opacity: .5; cursor: not-allowed; }
.hosted-chat-template-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: var(--color-accent-soft);
  color: var(--color-accent);
}
.hosted-chat-template-copy { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; line-height: var(--leading-normal); }
.hosted-chat-template-copy strong { font-size: 14px; font-weight: var(--weight-medium); }
.hosted-chat-template-copy > span { color: var(--color-text-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hosted-chat-template-arrow { flex: none; margin-inline-start: auto; color: var(--color-text-muted); }
@media (max-width: 650px) {
  .hosted-chat-main.is-new { padding: 30px 16px; }
}
@container (max-width: 640px) {
  .hosted-chat-templates { grid-template-columns: minmax(0, 1fr); }
}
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

<style scoped src="../components/chat/session-header.css" />
<style scoped src="@moonshot-ai/app-components/composer-controls.css" />
<style scoped src="../components/chat/securities-composer.css" />
