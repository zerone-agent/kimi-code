import { computed, reactive, ref, watch } from 'vue';
import { parseComposerSnapshot } from '@moonshot-ai/app-composer/model';
import { defineStore } from 'pinia';
import type { AppMessage, AppQueuedInput, PendingCompaction } from '@moonshot-ai/app-core/api';
import type { PromptEnvelope, QueuedPrompt } from '../client/types';
import { clientPinia } from './pinia';

const steerChainBySession = new Map<string, Promise<unknown>>();
const workbenchQueueKey = (sid: string) => `kimi-securities-paused-queue-v1:${encodeURIComponent(sid)}`;

function validSavedEntry(value: unknown): value is QueuedPrompt {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (typeof item.text !== 'string' || !Array.isArray(item.attachments) || !Array.isArray(item.skills)) return false;
  if (!item.attachments.every((a: unknown) => !!a && typeof a === 'object' && typeof (a as Record<string, unknown>).fileId === 'string' && ['image', 'video', 'file'].includes(String((a as Record<string, unknown>).kind)))) return false;
  if (!item.skills.every((skill: unknown) => !!skill && typeof skill === 'object' && typeof (skill as Record<string, unknown>).name === 'string')) return false;
  if (item.snapshot !== undefined && parseComposerSnapshot(item.snapshot) === null) return false;
  return item.kind === undefined || item.kind === 'prompt' || item.kind === 'compact';
}

export function chainSteer<T>(sid: string, fn: () => Promise<T>): Promise<T> {
  const prev = steerChainBySession.get(sid) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  steerChainBySession.set(sid, run);
  return run;
}

export function isCurrentSteerChain(sid: string, promise: Promise<unknown>): boolean {
  return steerChainBySession.get(sid) === promise;
}

export function movedQueue(
  entries: readonly AppQueuedInput[],
  promptId: string,
  beforePromptId: string | undefined,
): readonly AppQueuedInput[] | undefined {
  const moved = entries.find((entry) => entry.promptId === promptId);
  if (moved === undefined || promptId === beforePromptId) return undefined;
  const rest = entries.filter((entry) => entry.promptId !== promptId);
  const index = beforePromptId === undefined ? rest.length : rest.findIndex((entry) => entry.promptId === beforePromptId);
  if (index < 0) return undefined;
  return [...rest.slice(0, index), moved, ...rest.slice(index)];
}

export const usePromptStore = defineStore('kimi.prompt', () => {
  const queueBySession = ref<Record<string, readonly AppQueuedInput[]>>({});
  const confirmedQueueBySession = new Map<string, readonly AppQueuedInput[]>();
  const queueSnapshotWaiters = new Map<string, Set<string>>();
  const pendingCompactionBySession = ref<Record<string, PendingCompaction>>({});

  const queuedBySession = ref<Record<string, QueuedPrompt[]>>({});
  const inFlightBySession = ref<Record<string, boolean>>({});
  const optimisticMessagesBySession = ref<Record<string, AppMessage[]>>({});
  const heldFirstPromptBySession = ref<Record<string, AppMessage>>({});
  const draftEntry = ref<'newChat' | 'workspace'>('newChat');
  const draftEntryNonce = ref(0);

  const queueFlushFailures = new Map<string, { key: string; count: number }>();
  const compactFlushHeldSessions = new Set<string>();
  const serverQueuePaused = reactive(new Map<string, boolean>());
  const workbenchPausedSessions = reactive(new Set<string>());
  const workbenchQueueStorageFailures = reactive(new Set<string>());
  const workbenchQueuesSaved = new Set<string>();
  const workbenchQueuesUnrestorable = new Set<string>();
  const unsettledCompactionSessions = new Set<string>();
  const startingFirstPromptWorkspaces = reactive(new Set<string>());
  const continueStartingSessions = reactive(new Set<string>());
  const continueStartingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const compactStartingSessions = reactive(new Set<string>());
  const compactStartingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let queueEntryCounter = 0;

  const isStartingFirstPrompt = computed(() => startingFirstPromptWorkspaces.size > 0);

  function showQueue(sid: string, inputs: readonly AppQueuedInput[]): void {
    queueBySession.value = { ...queueBySession.value, [sid]: inputs };
  }

  function restoreConfirmedQueue(sid: string): void {
    const confirmed = confirmedQueueBySession.get(sid);
    if (confirmed !== undefined) showQueue(sid, confirmed);
  }

  function confirmQueueMove(sid: string, promptId: string, beforePromptId: string | undefined): void {
    const moved = movedQueue(confirmedQueueBySession.get(sid) ?? [], promptId, beforePromptId);
    if (moved !== undefined) confirmedQueueBySession.set(sid, moved);
  }

  function awaitQueueSnapshots(): void {
    queueSnapshotWaiters.clear();
    for (const [sid, messages] of Object.entries(optimisticMessagesBySession.value)) {
      const accepted = messages.flatMap((message) =>
        message.metadata?.['kimiWeb.queued'] === true ? [message.metadata['kimiWeb.promptId'] as string] : [],
      );
      if (accepted.length > 0) queueSnapshotWaiters.set(sid, new Set(accepted));
    }
  }

  function setQueue(sid: string, inputs: readonly AppQueuedInput[], canceledPromptIds: readonly string[] = [], paused?: boolean): void {
    const withdrawn = queueSnapshotWaiters.get(sid);
    queueSnapshotWaiters.delete(sid);
    const previous = queueBySession.value[sid] ?? [];
    if (inputs.length === 0) clearQueue(sid);
    else {
      confirmedQueueBySession.set(sid, inputs);
      showQueue(sid, inputs);
    }
    if (paused === undefined) serverQueuePaused.delete(sid);
    else serverQueuePaused.set(sid, paused);
    const current = optimisticMessagesBySession.value[sid];
    if (current === undefined) return;
    const listed = new Set(inputs.map((input) => input.promptId));
    const dequeued = new Set(previous.flatMap((input) => (listed.has(input.promptId) ? [] : [input.promptId])));
    const canceled = new Set(canceledPromptIds.filter((id) => !listed.has(id)));
    let changed = false;
    const remaining: AppMessage[] = [];
    for (const message of current) {
      const promptId = message.metadata?.['kimiWeb.promptId'] as string;
      if (!listed.has(promptId) && (canceled.has(promptId) || withdrawn?.has(promptId) === true)) {
        changed = true;
        continue;
      }
      if (dequeued.has(promptId) && message.metadata?.['kimiWeb.queued'] === true && message.metadata?.['kimiWeb.dequeued'] !== true) {
        changed = true;
        remaining.push({ ...message, metadata: { ...message.metadata, 'kimiWeb.dequeued': true } });
        continue;
      }
      remaining.push(message);
    }
    if (changed) setOptimisticMessages(sid, remaining);
  }

  function dropQueueEntry(sid: string, promptId: string): void {
    const confirmed = confirmedQueueBySession.get(sid);
    if (confirmed !== undefined) confirmedQueueBySession.set(sid, confirmed.filter((entry) => entry.promptId !== promptId));
    const shown = queueBySession.value[sid];
    if (shown !== undefined) showQueue(sid, shown.filter((entry) => entry.promptId !== promptId));
  }

  function clearQueue(sid: string): void {
    serverQueuePaused.delete(sid);
    confirmedQueueBySession.delete(sid);
    if (queueBySession.value[sid] === undefined) return;
    const next = { ...queueBySession.value };
    delete next[sid];
    queueBySession.value = next;
  }

  function setPendingCompaction(sid: string, pending: PendingCompaction | undefined): void {
    const next = { ...pendingCompactionBySession.value };
    if (pending === undefined) delete next[sid];
    else next[sid] = pending;
    pendingCompactionBySession.value = next;
  }

  function nextQueueEntryId(): string {
    queueEntryCounter += 1;
    return `${Date.now().toString(36)}-${queueEntryCounter}`;
  }

  function enqueueForSession(sid: string, prompt: PromptEnvelope, editText?: string): void {
    const current = queuedBySession.value[sid] ?? [];
    const entry = {
      ...prompt,
      editText,
      enqueuedAt: Date.now(),
      id: nextQueueEntryId(),
    };
    queuedBySession.value = {
      ...queuedBySession.value,
      [sid]: [...current, entry],
    };
  }

  function removeQueuedAt(
    sid: string,
    index: number,
  ): { previousHead: QueuedPrompt | undefined; nextHead: QueuedPrompt | undefined } | null {
    const current = queuedBySession.value[sid] ?? [];
    if (index < 0 || index >= current.length) return null;
    const next = [...current];
    next.splice(index, 1);
    queuedBySession.value = { ...queuedBySession.value, [sid]: next };
    return { previousHead: current[0], nextHead: next[0] };
  }

  function removeQueuedById(sid: string, id: string): QueuedPrompt | undefined {
    const current = queuedBySession.value[sid] ?? [];
    const index = current.findIndex((entry) => entry.id === id);
    if (index < 0) return undefined;
    const next = [...current];
    const [removed] = next.splice(index, 1);
    queuedBySession.value = { ...queuedBySession.value, [sid]: next };
    return removed;
  }

  function moveQueued(
    sid: string,
    from: number,
    to: number,
  ): { previousHead: QueuedPrompt | undefined; nextHead: QueuedPrompt | undefined } | null {
    const current = queuedBySession.value[sid] ?? [];
    if (from === to) return null;
    if (from < 0 || from >= current.length || to < 0 || to >= current.length) return null;
    const next = [...current];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return null;
    next.splice(to, 0, moved);
    queuedBySession.value = { ...queuedBySession.value, [sid]: next };
    return { previousHead: current[0], nextHead: next[0] };
  }

  function dropQueueHead(sid: string): QueuedPrompt | undefined {
    const [next, ...rest] = queuedBySession.value[sid] ?? [];
    if (next === undefined) return undefined;
    queuedBySession.value = { ...queuedBySession.value, [sid]: rest };
    return next;
  }

  function restoreQueueEntry(sid: string, entry: QueuedPrompt, index = 0): void {
    const current = queuedBySession.value[sid] ?? [];
    const restored = [...current];
    restored.splice(Math.min(index, restored.length), 0, entry);
    queuedBySession.value = { ...queuedBySession.value, [sid]: restored };
  }

  function queueFlushFailureFor(sid: string): { key: string; count: number } | undefined {
    return queueFlushFailures.get(sid);
  }

  function noteQueueFlushFailure(sid: string, key: string, count: number): void {
    queueFlushFailures.set(sid, { key, count });
  }

  function clearQueueFlushFailure(sid: string): void {
    queueFlushFailures.delete(sid);
  }

  function saveWorkbenchQueue(sid: string): boolean {
    if (workbenchQueuesUnrestorable.has(sid)) {
      workbenchQueueStorageFailures.add(sid);
      return false;
    }
    try {
      const entries = queuedBySession.value[sid] ?? [];
      if (entries.length) {
        globalThis.localStorage.setItem(workbenchQueueKey(sid), JSON.stringify({ version: 1, entries }));
        workbenchQueuesSaved.add(sid);
      } else {
        globalThis.localStorage.removeItem(workbenchQueueKey(sid));
        workbenchQueuesSaved.delete(sid);
      }
      workbenchQueueStorageFailures.delete(sid);
      return true;
    } catch {
      workbenchQueueStorageFailures.add(sid);
      return false;
    }
  }

  function pauseWorkbenchQueue(sid: string): boolean {
    workbenchPausedSessions.add(sid);
    return saveWorkbenchQueue(sid);
  }

  function retainFailedWorkbenchPrompt(sid: string, prompt: PromptEnvelope, editText?: string): boolean {
    pauseWorkbenchQueue(sid);
    restoreQueueEntry(sid, { ...prompt, editText, enqueuedAt: Date.now(), id: nextQueueEntryId() });
    return !workbenchQueueStorageFailures.has(sid);
  }

  function restoreWorkbenchQueue(sid: string): 'restored' | 'missing' | 'invalid' | 'conflict' | 'unavailable' {
    if (workbenchPausedSessions.has(sid)) return 'restored';
    try {
      const raw = globalThis.localStorage.getItem(workbenchQueueKey(sid));
      if (raw === null) return 'missing';
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { workbenchQueuesUnrestorable.add(sid); return 'invalid'; }
      if (!parsed || typeof parsed !== 'object') { workbenchQueuesUnrestorable.add(sid); return 'invalid'; }
      const saved = parsed as Record<string, unknown>;
      if (saved.version !== 1 || !Array.isArray(saved.entries) || saved.entries.length === 0 || !saved.entries.every(validSavedEntry)) { workbenchQueuesUnrestorable.add(sid); return 'invalid'; }
      if ((queuedBySession.value[sid] ?? []).length) { workbenchQueuesUnrestorable.add(sid); return 'conflict'; }
      workbenchQueuesSaved.add(sid);
      workbenchPausedSessions.add(sid);
      queuedBySession.value = { ...queuedBySession.value, [sid]: saved.entries as QueuedPrompt[] };
      workbenchQueueStorageFailures.delete(sid);
      return 'restored';
    } catch {
      workbenchQueueStorageFailures.add(sid);
      return 'unavailable';
    }
  }

  function resumeWorkbenchQueue(sid: string): boolean {
    if (workbenchQueuesUnrestorable.has(sid)) {
      workbenchPausedSessions.delete(sid);
      return true;
    }
    try {
      globalThis.localStorage.removeItem(workbenchQueueKey(sid));
    } catch {
      workbenchQueueStorageFailures.add(sid);
      if (workbenchQueuesSaved.has(sid)) return false;
    }
    workbenchQueuesSaved.delete(sid);
    workbenchQueueStorageFailures.delete(sid);
    workbenchPausedSessions.delete(sid);
    return true;
  }

  watch(queuedBySession, () => {
    for (const sid of workbenchPausedSessions) {
      if (saveWorkbenchQueue(sid) && !(queuedBySession.value[sid] ?? []).length) workbenchPausedSessions.delete(sid);
    }
  }, { deep: true, flush: 'sync' });

  function holdCompactFlush(sid: string): void {
    compactFlushHeldSessions.add(sid);
  }

  function releaseCompactFlush(sid: string): boolean {
    return compactFlushHeldSessions.delete(sid);
  }

  function isCompactFlushHeld(sid: string): boolean {
    return compactFlushHeldSessions.has(sid);
  }

  function noteCompactionStarted(sid: string): void {
    settleCompactStart(sid);
    unsettledCompactionSessions.add(sid);
  }

  function noteCompactionSettled(sid: string): void {
    settleCompactStart(sid);
    unsettledCompactionSessions.delete(sid);
  }

  function hasUnsettledCompaction(sid: string): boolean {
    return unsettledCompactionSessions.has(sid);
  }

  function setInFlight(sid: string, value: boolean): void {
    inFlightBySession.value = { ...inFlightBySession.value, [sid]: value };
  }

  function addOptimisticMessage(sid: string, message: AppMessage): void {
    optimisticMessagesBySession.value = {
      ...optimisticMessagesBySession.value,
      [sid]: [...(optimisticMessagesBySession.value[sid] ?? []), message],
    };
  }

  function setOptimisticMessages(sid: string, messages: AppMessage[]): void {
    const next = { ...optimisticMessagesBySession.value };
    if (messages.length > 0) next[sid] = messages;
    else delete next[sid];
    optimisticMessagesBySession.value = next;
  }

  function removeOptimisticMessage(sid: string, id: string): void {
    const remaining = (optimisticMessagesBySession.value[sid] ?? []).filter((m) => m.id !== id);
    const next = { ...optimisticMessagesBySession.value };
    if (remaining.length > 0) next[sid] = remaining;
    else delete next[sid];
    optimisticMessagesBySession.value = next;
  }

  function patchOptimisticMessage(sid: string, id: string, patch: Record<string, unknown>): void {
    const current = optimisticMessagesBySession.value[sid];
    if (current === undefined) return;
    optimisticMessagesBySession.value = {
      ...optimisticMessagesBySession.value,
      [sid]: current.map((m) => (m.id === id ? { ...m, metadata: { ...m.metadata, ...patch } } : m)),
    };
  }

  function clearOptimisticMessages(sid: string): void {
    if (optimisticMessagesBySession.value[sid] === undefined) return;
    const next = { ...optimisticMessagesBySession.value };
    delete next[sid];
    optimisticMessagesBySession.value = next;
  }

  function holdFirstPrompt(sid: string, message: AppMessage): void {
    heldFirstPromptBySession.value = { ...heldFirstPromptBySession.value, [sid]: message };
  }

  function releaseHeldFirstPrompt(sid: string): AppMessage | undefined {
    const held = heldFirstPromptBySession.value[sid];
    if (held === undefined) return undefined;
    const next = { ...heldFirstPromptBySession.value };
    delete next[sid];
    heldFirstPromptBySession.value = next;
    return held;
  }

  function hasHeldFirstPrompt(sid: string): boolean {
    return heldFirstPromptBySession.value[sid] !== undefined;
  }

  function tryBeginStartingFirstPrompt(workspaceId: string): boolean {
    if (startingFirstPromptWorkspaces.has(workspaceId)) return false;
    startingFirstPromptWorkspaces.add(workspaceId);
    return true;
  }

  function endStartingFirstPrompt(workspaceId: string): void {
    startingFirstPromptWorkspaces.delete(workspaceId);
  }

  function clearTimedSession(
    sessions: Set<string>,
    timers: Map<string, ReturnType<typeof setTimeout>>,
    sid: string,
  ): void {
    const existing = timers.get(sid);
    if (existing !== undefined) {
      clearTimeout(existing);
      timers.delete(sid);
    }
    sessions.delete(sid);
  }

  function armTimedSession(
    sessions: Set<string>,
    timers: Map<string, ReturnType<typeof setTimeout>>,
    sid: string,
    ms: number,
  ): void {
    const existing = timers.get(sid);
    if (existing !== undefined) clearTimeout(existing);
    sessions.add(sid);
    timers.set(
      sid,
      setTimeout(() => {
        timers.delete(sid);
        sessions.delete(sid);
      }, ms),
    );
  }

  function beginContinueTurnStart(sid: string): void {
    armTimedSession(continueStartingSessions, continueStartingTimers, sid, 2000);
  }

  function settleContinueTurnStart(sid: string): void {
    clearTimedSession(continueStartingSessions, continueStartingTimers, sid);
  }

  function isContinueTurnStarting(sid: string): boolean {
    return continueStartingSessions.has(sid);
  }

  function beginCompactStart(sid: string): void {
    clearTimedSession(compactStartingSessions, compactStartingTimers, sid);
    compactStartingSessions.add(sid);
  }

  function holdCompactStartGrace(sid: string): void {
    if (!compactStartingSessions.has(sid)) return;
    armTimedSession(compactStartingSessions, compactStartingTimers, sid, 500);
  }

  function settleCompactStart(sid: string): void {
    clearTimedSession(compactStartingSessions, compactStartingTimers, sid);
  }

  function isCompactStarting(sid: string): boolean {
    return compactStartingSessions.has(sid);
  }

  function setDraftEntry(entry: 'newChat' | 'workspace'): void {
    draftEntry.value = entry;
    draftEntryNonce.value += 1;
  }

  function forgetPromptState(sid: string): void {
    queueFlushFailures.delete(sid);
    compactFlushHeldSessions.delete(sid);
    workbenchPausedSessions.delete(sid);
    workbenchQueueStorageFailures.delete(sid);
    workbenchQueuesSaved.delete(sid);
    workbenchQueuesUnrestorable.delete(sid);
    unsettledCompactionSessions.delete(sid);
    releaseHeldFirstPrompt(sid);
    settleContinueTurnStart(sid);
    settleCompactStart(sid);
    clearQueue(sid);
    setPendingCompaction(sid, undefined);
  }

  function forgetLocalTurnState(sid: string): void {
    forgetPromptState(sid);
  }

  function clearQueued(sid: string): void {
    if (queuedBySession.value[sid] === undefined) return;
    const next = { ...queuedBySession.value };
    delete next[sid];
    queuedBySession.value = next;
  }

  function clearInFlight(sid: string): void {
    if (inFlightBySession.value[sid] === undefined) return;
    const next = { ...inFlightBySession.value };
    delete next[sid];
    inFlightBySession.value = next;
  }

  return {
    queueBySession,
    pendingCompactionBySession,
    queuedBySession,
    inFlightBySession,
    optimisticMessagesBySession,
    heldFirstPromptBySession,
    draftEntry,
    draftEntryNonce,
    isStartingFirstPrompt,
    showQueue,
    setQueue,
    clearQueue,
    dropQueueEntry,
    restoreConfirmedQueue,
    confirmQueueMove,
    awaitQueueSnapshots,
    setPendingCompaction,
    enqueueForSession,
    removeQueuedAt,
    removeQueuedById,
    moveQueued,
    dropQueueHead,
    restoreQueueEntry,
    queueFlushFailureFor,
    noteQueueFlushFailure,
    clearQueueFlushFailure,
    serverQueuePaused,
    workbenchPausedSessions,
    workbenchQueueStorageFailures,
    pauseWorkbenchQueue,
    retainFailedWorkbenchPrompt,
    restoreWorkbenchQueue,
    resumeWorkbenchQueue,
    holdCompactFlush,
    releaseCompactFlush,
    isCompactFlushHeld,
    noteCompactionStarted,
    noteCompactionSettled,
    hasUnsettledCompaction,
    setInFlight,
    addOptimisticMessage,
    setOptimisticMessages,
    removeOptimisticMessage,
    patchOptimisticMessage,
    clearOptimisticMessages,
    holdFirstPrompt,
    releaseHeldFirstPrompt,
    hasHeldFirstPrompt,
    tryBeginStartingFirstPrompt,
    endStartingFirstPrompt,
    beginContinueTurnStart,
    settleContinueTurnStart,
    isContinueTurnStarting,
    beginCompactStart,
    holdCompactStartGrace,
    settleCompactStart,
    isCompactStarting,
    setDraftEntry,
    forgetPromptState,
    forgetLocalTurnState,
    clearQueued,
    clearInFlight,
  };
});

export function promptStore() {
  return usePromptStore(clientPinia);
}
