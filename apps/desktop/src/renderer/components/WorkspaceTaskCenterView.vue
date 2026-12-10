<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import type { AppSession, AppWorkspaceTaskResultRef, TaskSessionSource } from '@moonshot-ai/app-core/api';
import type { TaskCenterTarget } from '@moonshot-ai/app-core/lib';
import { ResolveImageKey } from '@moonshot-ai/app-core/contracts';
import { useKimiWebClient } from '@moonshot-ai/app-client/client';
import { OpenWithDefaultAppKey } from '@moonshot-ai/app-client/contracts';
import { taskSessionPages, canRunWorkspaceTask, useTaskHostCapability, useTaskResultPreview, useTaskSessionNames, useWorkspaceTasks } from '@moonshot-ai/app-client/composables';
import { connectionStore, hostsStore, sessionsStore, formatTime, workspacesStore } from '@moonshot-ai/app-client/stores';
import { FilePreview, MarketCardEvidence, SearchSessionsDialog, TaskRunDetail, WorkspaceTaskCenter } from '@moonshot-ai/app-components';
import { useKimiI18n } from '@moonshot-ai/app-i18n';

const emit = defineEmits<{ conversation: [source: TaskSessionSource, target?: { turnNumber?: number; toolId?: string; compose?: boolean }] }>();
const client = useKimiWebClient();
const projects = workspacesStore();
const { t, locale } = useKimiI18n();
const target = client.taskCenterTarget;
const project = computed(() => target.value && projects.workspaceById.get(target.value.workspaceId));
watch([target, project], ([page, workspace]) => {
  if (page && workspace && page.expectedHostId === undefined) client.openTaskCenter({ ...page, expectedHostId: workspace.hostId ?? null }, 'replace');
}, { immediate: true, flush: 'sync' });
const hostId = computed(() => target.value?.expectedHostId ?? undefined);
const hostChanged = computed(() => !!project.value && project.value.hostId !== hostId.value);
function selectWorkspace(workspaceId: string) {
  const workspace = projects.workspaceById.get(workspaceId);
  if (workspace) client.openTaskCenter({ workspaceId, expectedHostId: workspace.hostId ?? null });
}
function openTarget(page: TaskCenterTarget) {
  client.openTaskCenter({ ...page, expectedHostId: target.value?.expectedHostId });
}
const enabled = computed(() => client.experimentalFlags.value.workspace_task_center === true);
const connected = computed(() => connectionStore().connection === 'connected' && ['local', 'ready'].includes(hostsStore().displayState(hostId.value)));
const visible = ref(!document.hidden);
function visibility() { visible.value = !document.hidden; }
onMounted(() => document.addEventListener('visibilitychange', visibility));
onUnmounted(() => document.removeEventListener('visibilitychange', visibility));
const readable = computed(() => connected.value && enabled.value && visible.value && !!project.value && !hostChanged.value && target.value?.expectedHostId !== undefined);
const { supported, probeError, retryProbe } = useTaskHostCapability(hostId, computed(() => project.value?.id), readable);
const available = computed(() => supported.value === true && readable.value);
const context = computed(() => ({ target: target.value, hostId: hostId.value, enabled: available.value }));
const { tasks, runs, run, detail, sourceLoaded, incomplete, updatedAt, loading, notice, accepted, pending, error, actionError, reload, runNow, cancelSchedule } = useWorkspaceTasks(context);
const sourceSessions = computed(() => sessionsStore().sessions.filter(s => s.hostId === hostId.value && project.value && projects.sessionBelongsToWorkspace(s, project.value.id)));
const { names, sessionNamesError, retryNames } = useTaskSessionNames(context, tasks, computed(() => new Map(sourceSessions.value.map(s => [s.id, s.title]))));
const picker = ref(false);
const pickerRows = shallowRef<Array<AppSession & { time: string }>>([]);
const pickerError = ref('');
let pickerRequest: AbortController | undefined;
onUnmounted(() => pickerRequest?.abort());
const noSession = ref(false);
const result = shallowRef<AppWorkspaceTaskResultRef>();
watch(context, () => { pickerRequest?.abort(); pickerError.value = ''; result.value = undefined; picker.value = false; noSession.value = false; }, { flush: 'sync' });
async function createInChat() {
  if (!target.value || !available.value) return;
  pickerRequest?.abort();
  const request = new AbortController();
  pickerRequest = request;
  pickerError.value = '';
  noSession.value = false;
  const items: AppSession[] = [];
  try {
    for await (const page of taskSessionPages(hostId.value, { workspaceId: target.value.workspaceId, archived: false }, request.signal)) items.push(...page);
    request.signal.throwIfAborted();
    const selectable = items.filter(item => !item.archived && !item.parentSessionId);
    const active = selectable.find(item => item.id === client.activeSessionId.value);
    if (active) { conversation(active.id, { compose: true }); return; }
    pickerRows.value = selectable.map(row => ({ ...row, time: formatTime(t, row.updatedAt) }));
    picker.value = pickerRows.value.length > 0;
    noSession.value = !picker.value;
  } catch (cause) {
    if (!request.signal.aborted) pickerError.value = cause instanceof Error ? cause.message : String(cause);
  }
}
function conversation(sessionId: string, anchor?: { turnNumber?: number; toolId?: string; compose?: boolean }) {
  const page = target.value;
  if (!available.value || !page || page.expectedHostId === undefined) return;
  emit('conversation', { workspaceId: page.workspaceId, sessionId, expectedHostId: page.expectedHostId }, anchor);
}
function locate(anchor: { turnNumber?: number; toolId?: string }) {
  if (target.value?.sessionId) conversation(target.value.sessionId, anchor);
}
function showResult(value: AppWorkspaceTaskResultRef) {
  if (value.kind === 'session') locate({ turnNumber: value.turnNumber });
  else result.value = value;
}
provide(OpenWithDefaultAppKey, undefined);
const { blob, file, url, fileError, market } = useTaskResultPreview(context, result, id => {
  const workspace = projects.workspaceById.get(id);
  return !!workspace && workspace.hostId === hostId.value;
}, () => t('workspace.taskCenter.tooLarge'));
provide(ResolveImageKey, async src => result.value?.kind === 'file' && (src === url.value || src === 'kimi-file://' + result.value.artifactId) ? url.value : '');
</script>

<template>
  <main class="task-center-main dashboard-main conversation-layout">
    <div class="task-scroll conversation-scroll">
      <h1>{{ t('workspace.taskCenter.title') }}</h1>
      <label v-if="enabled && target">{{ t('workspace.taskCenter.workspace') }}
        <select :value="target.workspaceId" @change="selectWorkspace(($event.target as HTMLSelectElement).value)">
          <option v-for="ws in projects.workspacesView" :key="ws.id" :value="ws.id">{{ ws.name }}</option>
        </select>
      </label>
      <p v-if="!enabled">{{ t('workspace.taskCenter.disabled') }}</p>
      <p v-else-if="!target">{{ t('workspace.taskCenter.invalid') }}</p>
      <p v-else-if="!project">{{ t('workspace.taskCenter.missing') }}</p>
      <p v-else-if="hostChanged" role="alert">{{ t('workspace.taskCenter.workspaceHostChanged') }} <button @click="selectWorkspace(target.workspaceId)">{{ t('workspace.taskCenter.reload') }}</button></p>
      <template v-else>
        <p v-if="!connected">{{ t('workspace.taskCenter.offline') }}
          <span v-if="updatedAt !== undefined">{{ t('workspace.taskCenter.cache', { time: new Date(updatedAt).toLocaleString(locale) }) }}</span>
        </p>
        <p v-else-if="supported === false">{{ t('workspace.taskCenter.unsupported') }}</p>
        <p v-if="probeError || (available && error)" role="alert">{{ probeError || error }} <button @click="probeError ? retryProbe() : reload()">{{ t('workspace.taskCenter.reload') }}</button></p>
        <template v-if="supported !== false">
          <p v-if="connected && !updatedAt && !error && !probeError && (loading || supported === undefined)" role="status">{{ t('workspace.taskCenter.loading') }}</p>
          <button :disabled="!available" @click="createInChat">{{ t('workspace.taskCenter.create') }}</button>
          <p v-if="pickerError" role="alert">{{ pickerError }} <button @click="createInChat">{{ t('workspace.taskCenter.reload') }}</button></p>
          <p v-if="noSession">{{ t('workspace.taskCenter.noSession') }}</p>
          <button v-if="target.taskId" @click="openTarget(target.executionId ? { workspaceId: target.workspaceId, sessionId: target.sessionId, taskId: target.taskId } : { workspaceId: target.workspaceId })">{{ t('workspace.taskCenter.back') }}</button>
          <p v-if="sessionNamesError" role="alert">{{ sessionNamesError }} <button @click="retryNames">{{ t('workspace.taskCenter.reload') }}</button></p>
          <p v-if="incomplete.length" role="alert">{{ t('workspace.taskCenter.partial') }} · {{ incomplete.join(', ') }}</p>
          <p v-if="actionError" role="alert">{{ actionError }}</p>
          <p v-if="notice" role="status">{{ t('workspace.taskCenter.' + (notice === 'accepted' ? 'accepted' : 'cancelledNotice')) }} <button v-if="accepted" @click="openTarget(accepted)">{{ accepted.executionId }}</button></p>
          <p v-if="target.sessionId && (run || (!detail && runs.length))"><template v-if="detail">{{ detail.task.prompt }} · </template><button :disabled="!available" @click="conversation(target.sessionId)">{{ names.get(target.sessionId) || target.sessionId }}</button></p>
          <TaskRunDetail v-if="run" :run="run" :available="available" :source-loaded="sourceLoaded" @result="showResult" @locate="locate" />
          <WorkspaceTaskCenter v-else-if="!target.executionId" :task-ref="target.taskId ? target : undefined" :tasks="tasks" :detail="detail" :runs="runs" :available="available" :pending="pending" :names="names" :can-run="canRunWorkspaceTask" @open="openTarget" @session="conversation" @run="runNow" @cancel="cancelSchedule" />
          <p v-if="!target.taskId && updatedAt !== undefined && !tasks.length && !incomplete.length && !error">{{ t('workspace.taskCenter.empty') }}</p>
        </template>
      </template>
      <SearchSessionsDialog v-if="picker" :sessions="pickerRows" :workspaces="[]" :active-id="client.activeSessionId.value ?? ''" @close="picker = false" @select="conversation($event, { compose: true })" />
      <MarketCardEvidence v-if="market" :key="JSON.stringify([hostId, market.workspaceId, market.cardId, market.runId])" v-bind="market" mode="evidence" @close="result = undefined" />
      <p v-else-if="result?.kind === 'market'" role="alert">{{ t('workspace.taskCenter.missing') }}</p>
      <FilePreview v-if="result?.kind === 'file'" :file="file ?? null" :loading="!file && !fileError" :error="fileError" :media-url="url" :document-blob="blob" :external-actions="false" closable @close="result = undefined" />
    </div>
  </main>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.task-center-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.task-scroll { overflow: auto; padding: var(--space-6); }
h1 { font-size: 1.5rem; margin-block: var(--space-4); }
select, .task-scroll > button, :deep(.tasks button), .task-scroll > p > button { font: inherit; color: inherit; background: var(--color-bg); border: 1px solid var(--color-line); border-radius: 6px; padding: var(--space-2) var(--space-3); }
:deep(button:disabled) { opacity: .5; cursor: default; }
.task-scroll > button, select { margin: var(--space-2); }
</style>
