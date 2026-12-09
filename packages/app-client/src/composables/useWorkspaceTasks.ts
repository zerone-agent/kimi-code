import { FILE_PREVIEW_MAX_BYTES, type FileData } from '@moonshot-ai/app-core/client';
import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { v4 as uuid } from 'uuid';
import type { AppMarketArtifactKind, AppWorkspaceTaskResultRef, AppWorkspaceTask, AppWorkspaceTaskPage, AppWorkspaceTaskRef, AppWorkspaceTaskRun, AppWorkspaceTaskRunRef } from '@moonshot-ai/app-core/api';
import type { TaskCenterTarget } from '@moonshot-ai/app-core/lib';
import { getClientApi, getDeviceApi } from '../client/api';

interface TaskPageContext {
  target: TaskCenterTarget | null;
  hostId?: string;
  enabled: boolean;
}

async function allPages<T>(read: (before?: string) => Promise<AppWorkspaceTaskPage<T>>, signal: AbortSignal) {
  const items: T[] = [];
  const incomplete = new Set<string>();
  const seen = new Set<string>();
  let before: string | undefined;
  do {
    signal.throwIfAborted();
    const page = await read(before);
    items.push(...page.items);
    for (const id of page.incompleteSessionIds) incomplete.add(id);
    before = page.nextCursor;
    if (before && seen.has(before)) throw new Error('Task pagination did not advance');
    if (before) seen.add(before);
  } while (before);
  return { items, incomplete };
}

export function canRunWorkspaceTask(task: AppWorkspaceTask): boolean {
  const state = task.latestExecution?.state;
  return task.planState === 'active' && (task.runCondition === 'idle' || task.runCondition === 'busy')
    && (!state || ['finished', 'interrupted', 'failed', 'cancelled'].includes(state));
}

export function useWorkspaceTasks(context: Readonly<Ref<TaskPageContext>>, api = getClientApi()) {
  const tasks = shallowRef<AppWorkspaceTask[]>([]);
  const detail = shallowRef<AppWorkspaceTask>();
  const run = shallowRef<AppWorkspaceTaskRun>();
  const runs = shallowRef<AppWorkspaceTaskRun[]>([]);
  const incomplete = shallowRef<string[]>([]);
  const updatedAt = ref<number>();
  const loading = ref(false);
  const pending = ref(false);
  const accepted = shallowRef<AppWorkspaceTaskRunRef>();
  const notice = ref<'accepted' | 'cancelled'>();
  const error = ref('');
  const actionError = ref('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let readController: AbortController | undefined;
  let scope = new AbortController();

  async function reload() {
    clearTimeout(timer);
    readController?.abort();
    const { enabled, target } = context.value;
    if (!enabled || !target || scope.signal.aborted) return;
    readController = new AbortController();
    const signal = AbortSignal.any([scope.signal, readController.signal]);
    const options = { signal };
    loading.value = true;
    try {
      const [page, task, history, execution] = await Promise.all([
        allPages(before => api.listWorkspaceTasks(target.workspaceId, { before }, options), signal),
        target.taskId ? api.getWorkspaceTask(target, options) : undefined,
        target.taskId ? allPages(before => api.listWorkspaceTaskRuns(target, { before }, options), signal) : undefined,
        target.executionId ? api.getWorkspaceTaskRun({ ...target, executionId: target.executionId }, options) : undefined,
      ]);
      if (signal.aborted) return;
      tasks.value = page.items;
      detail.value = task;
      runs.value = history?.items ?? [];
      run.value = execution;
      incomplete.value = [...new Set([...page.incomplete, ...(history?.incomplete ?? [])])];
      updatedAt.value = Date.now();
      error.value = '';
    } catch (cause) {
      if (!signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (!signal.aborted) {
        loading.value = false;
        timer = setTimeout(() => void reload(), 3000);
      }
    }
  }

  async function act(task: AppWorkspaceTaskRef, kind: 'run' | 'cancel') {
    const { enabled, target } = context.value;
    if (pending.value || !enabled || task.workspaceId !== target?.workspaceId) return;
    const { signal } = scope;
    pending.value = true;
    notice.value = undefined;
    accepted.value = undefined;
    actionError.value = '';
    try {
      if (kind === 'run') {
        const { executionId } = await api.runWorkspaceTask(task, { idempotencyKey: uuid() }, { signal });
        if (!signal.aborted) accepted.value = { workspaceId: task.workspaceId, sessionId: task.sessionId, taskId: task.taskId, executionId };
      } else await api.cancelWorkspaceTask(task, { signal });
      if (!signal.aborted) notice.value = kind === 'run' ? 'accepted' : 'cancelled';
    } catch (cause) {
      if (!signal.aborted) actionError.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (!signal.aborted) {
        await reload();
        if (!signal.aborted) pending.value = false;
      }
    }
  }

  function stop() {
    scope.abort();
    clearTimeout(timer);
    readController?.abort();
  }
  watch(context, (next, previous) => {
    stop();
    scope = new AbortController();
    if (next.hostId !== previous?.hostId || next.target?.workspaceId !== previous?.target?.workspaceId ||
        next.target?.sessionId !== previous?.target?.sessionId || next.target?.taskId !== previous?.target?.taskId ||
        next.target?.executionId !== previous?.target?.executionId) {
      tasks.value = [];
      detail.value = undefined;
      run.value = undefined;
      runs.value = [];
      updatedAt.value = undefined;
      incomplete.value = [];
    }
    error.value = '';
    pending.value = false;
    loading.value = false;
    notice.value = undefined;
    accepted.value = undefined;
    actionError.value = '';
    void reload();
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(stop);
  return { tasks, detail, runs, run, incomplete, updatedAt, loading, pending, notice, accepted, error, actionError, reload,
    runNow: (task: AppWorkspaceTaskRef) => act(task, 'run'), cancelSchedule: (task: AppWorkspaceTaskRef) => act(task, 'cancel') };
}

export function useTaskHostCapability(hostId: Readonly<Ref<string | undefined>>, workspaceId: Readonly<Ref<string | undefined>>, readable: Readonly<Ref<boolean>>) {
  const probe = ref(0);
  const supported = ref<boolean>();
  const probeError = ref('');
  watch([hostId, workspaceId, readable, probe], async (_, __, cleanup) => {
    supported.value = undefined;
    probeError.value = '';
    if (!readable.value) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    try {
      const meta = await getDeviceApi(hostId.value).getMeta({ signal: controller.signal });
      if (!controller.signal.aborted) supported.value = meta.capabilities?.workspace_task_center === true;
    } catch (cause) {
      if (!controller.signal.aborted) probeError.value = cause instanceof Error ? cause.message : String(cause);
    }
  }, { immediate: true, flush: 'sync' });
  return { supported, probeError, retryProbe: () => { probe.value++; } };
}

export function useTaskResultPreview(
  context: Readonly<Ref<TaskPageContext>>,
  result: Readonly<Ref<AppWorkspaceTaskResultRef | undefined>>,
  sameHost: (workspaceId: string) => boolean,
  sizeError: () => string,
) {
  const blob = shallowRef<Blob>();
  const file = shallowRef<FileData>();
  const url = ref('');
  const fileError = ref('');
  watch(result, async (value, _, cleanup) => {
    blob.value = undefined;
    file.value = undefined;
    url.value = '';
    fileError.value = '';
    if (value?.kind !== 'file' || !context.value.target?.sessionId) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    cleanup(() => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); });
    try {
      const data = await getDeviceApi(context.value.hostId).getSessionMediaBlob(context.value.target.sessionId, value.artifactId, { signal: controller.signal, prefixBytes: FILE_PREVIEW_MAX_BYTES + 1 });
      controller.signal.throwIfAborted();
      if (data.size > FILE_PREVIEW_MAX_BYTES) throw new Error(sizeError());
      const mime = data.type.split(';')[0] || 'application/octet-stream';
      const text = mime.startsWith('text/') || /json|xml/.test(mime);
      const content = text ? await data.text() : '';
      controller.signal.throwIfAborted();
      blob.value = data;
      objectUrl = URL.createObjectURL(data);
      url.value = objectUrl;
      file.value = { path: value.artifactId, mime, size: data.size, isBinary: !text, encoding: text ? 'utf-8' : 'base64', content };
    } catch (cause) {
      if (!controller.signal.aborted) fileError.value = cause instanceof Error ? cause.message : String(cause);
    }
  }, { flush: 'sync' });
  const market = computed(() => {
    const value = result.value;
    if (value?.kind !== 'market' || !sameHost(value.workspaceId)) return;
    const api = getClientApi();
    return { ...value,
      getRun: (card: string, id: string, signal?: AbortSignal) => api.getMarketCardRun(value.workspaceId, card, id, { signal }),
      readArtifact: (card: string, id: string, kind: AppMarketArtifactKind, signal?: AbortSignal) => api.readMarketCardArtifact(value.workspaceId, card, id, kind, { signal }) };
  });
  return { blob, file, url, fileError, market };
}

export function useTaskSessionNames(
  context: Readonly<Ref<TaskPageContext>>,
  tasks: Readonly<Ref<AppWorkspaceTask[]>>,
  known: Readonly<Ref<ReadonlyMap<string, string>>>,
) {
  const stored = shallowRef(new Map<string, string>());
  watch([() => context.value.target?.workspaceId, () => context.value.hostId], () => {
    stored.value = new Map();
  }, { flush: 'sync' });
  const names = computed(() => new Map([...stored.value, ...known.value]));
  const missing = computed(() => JSON.stringify([...new Set(tasks.value.map(row => row.sessionId).filter(id => !names.value.has(id)))].toSorted()));
  const error = ref('');
  const retry = ref(0);
  watch([context, missing, retry], async (_, __, cleanup) => {
    const { target, enabled, hostId } = context.value;
    const ids = new Set(tasks.value.map(task => task.sessionId).filter(id => !names.value.has(id)));
    error.value = '';
    if (!target || !enabled || !ids.size) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    const resolved = new Map(stored.value);
    let pageToken: string | undefined;
    const seen = new Set<string>();
    try {
      const api = getDeviceApi(hostId);
      do {
        const page = await api.listSessions({ workspaceId: target.workspaceId, archived: 'all', pageToken }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        for (const session of page.items) if (ids.delete(session.id)) resolved.set(session.id, session.title);
        pageToken = page.nextPageToken ?? undefined;
        if (pageToken && seen.has(pageToken)) throw new Error('Session pagination did not advance');
        if (pageToken) seen.add(pageToken);
      } while (pageToken && ids.size);
      stored.value = resolved;
    } catch (cause) {
      if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
    }
  }, { immediate: true, flush: 'sync' });
  return { names, sessionNamesError: error, retryNames: () => { retry.value++; } };
}
