import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { safeGetJson, safeSetJson } from '@moonshot-ai/app-core/lib';
import { isDaemonApiError, type MeetingServiceMeeting, type MeetingServiceResult } from '@moonshot-ai/app-core/api';
import { getClientApi } from '../client/api';
import {
  newId,
  type AddAssetSpec,
} from '../lib/knowledgeAsset';
import {
  actionsOf,
  aggregateRemote,
  appendNewServerMeetings,
  compactMeetingsStateForPersist,
  contextTextOf,
  defaultMeetingServiceUrl,
  displayDate,
  hasMeetingContent,
  meetingLibraryBody,
  meetingLibraryTitle,
  meetingMinutesExportText,
  normalizeMeetingsState,
  pendingRemoteMeetings,
  provenanceOf,
  pruneEmptyMeetings,
  removeServerMeetingsOutsideRemotes,
  serviceLabel,
} from '../lib/meetingLogic';
import type {
  MeetingAction,
  MeetingItem,
  MeetingsState,
  MeetingServicePhase,
  KnowledgeAsset,
} from '../lib/knowledgeTypes';
import { clientPinia } from './pinia';

const TOKEN_KEY = 'kimi.meetings.token.v1';

type ToastHandler = (message: string) => void;
type LibraryBridge = {
  create(spec: AddAssetSpec): KnowledgeAsset | null;
  select(assetId: string): void;
  removeAssets(ids: readonly string[]): number;
  removeByMeetingIds(meetingIds: readonly string[]): number;
  flush(): Promise<void>;
};

function emptyState(): MeetingsState {
  return normalizeMeetingsState(null);
}

function upstreamMessage(error: unknown): string {
  if (isDaemonApiError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return '';
}

export const useMeetingsStore = defineStore('kimi.meetings', () => {
  const state = ref<MeetingsState>(emptyState());
  const phase = ref<MeetingServicePhase>('idle');
  let writeChain: Promise<void> = Promise.resolve();
  const syncError = ref('');
  const syncProgress = ref<{ current: number; total: number } | null>(null);
  const rememberToken = ref(false);
  let token = '';
  let epoch = 0;
  let inFlight = false;
  let hydrated = false;
  let toastHandler: ToastHandler | null = null;
  let libraryBridge: LibraryBridge | null = null;

  const items = computed(() => state.value.items.filter((item) => hasMeetingContent(item)));
  const active = computed(() => items.value.find((item) => item.id === state.value.activeId) ?? items.value[0] ?? null);
  const previewTab = computed(() => state.value.previewTab);
  const statusLabel = computed(() => serviceLabel(phase.value));
  const syncing = computed(() => phase.value === 'syncing' || phase.value === 'connecting');
  const writesLocked = computed(() => syncing.value);

  function persist(): Promise<void> {
    const snapshot: MeetingsState = compactMeetingsStateForPersist(
      JSON.parse(JSON.stringify(state.value)) as MeetingsState,
    );
    const write = writeChain
      .catch(() => undefined)
      .then(() => getClientApi().knowledgeStoreWrite('meetings', snapshot))
      .then(() => undefined);
    writeChain = write.catch(() => undefined);
    return write;
  }

  function dropLinkedAssets(meetingIds: readonly string[], assetIds: readonly string[]): void {
    if (!libraryBridge) return;
    if (meetingIds.length > 0) libraryBridge.removeByMeetingIds(meetingIds);
    if (assetIds.length > 0) libraryBridge.removeAssets(assetIds);
  }

  function mergeHydratedState(stored: Partial<MeetingsState>): void {
    const incoming = normalizeMeetingsState(stored);
    if (!hydrated || state.value.items.length === 0) {
      state.value = incoming;
      return;
    }
    const memoryIds = new Set(state.value.items.map((item) => item.id));
    const merged = [...state.value.items];
    for (const item of incoming.items) {
      if (memoryIds.has(item.id)) continue;
      merged.push(item);
    }
    state.value = {
      ...incoming,
      items: merged.filter((item) => hasMeetingContent(item)),
      activeId: state.value.activeId
        && merged.some((item) => item.id === state.value.activeId)
        ? state.value.activeId
        : incoming.activeId,
      service: {
        ...incoming.service,
        baseUrl: state.value.service.baseUrl || incoming.service.baseUrl,
        lastSync: state.value.service.lastSync ?? incoming.service.lastSync,
        enabled: state.value.service.enabled,
      },
    };
  }

  async function hydrate(): Promise<void> {
    try {
      await writeChain;
      const stored = await getClientApi().knowledgeStoreRead('meetings');
      if (stored && typeof stored === 'object') {
        mergeHydratedState(stored as Partial<MeetingsState>);
      }
      const pruned = pruneEmptyMeetings(state.value);
      if (pruned.removedIds.length > 0) {
        dropLinkedAssets(pruned.removedIds, pruned.removedAssetIds);
        await persist();
      }
      hydrated = true;
    } catch {
      hydrated = true;
    }
  }

  function toast(message: string): void {
    toastHandler?.(message);
  }

  function setToast(handler: ToastHandler | null): void {
    toastHandler = handler;
  }

  function setLibraryBridge(bridge: LibraryBridge | null): void {
    libraryBridge = bridge;
  }

  function loadRememberedToken(): string {
    try {
      return safeGetJson<string>(TOKEN_KEY) ?? '';
    } catch {
      return '';
    }
  }

  function syncAssets(item: MeetingItem, scope?: 'mine' | 'team', options?: { persist?: boolean }): void {
    if (!libraryBridge) return;
    if (!hasMeetingContent(item)) return;
    const asset = libraryBridge.create({
      title: meetingLibraryTitle(item.title),
      body: meetingLibraryBody(item),
      type: 'meeting',
      source: {
        kind: 'meeting',
        id: item.id,
        title: item.title,
      },
      tags: ['会议记录', provenanceOf(item)],
      ...(scope || item.savedScope ? { scope: scope ?? item.savedScope } : {}),
    });
    if (asset) {
      item.savedAssetId = asset.id;
      item.transcriptAssetId = undefined;
    }
    if (scope) item.savedScope = scope;
    if (options?.persist === false) return;
    void persist();
  }

  async function ensureServerMeetingAssets(): Promise<{ created: number; updated: number }> {
    let created = 0;
    let updated = 0;
    for (const item of state.value.items) {
      if (item.kind !== 'server' || !hasMeetingContent(item)) continue;
      const before = item.savedAssetId;
      syncAssets(item, undefined, { persist: false });
      if (!item.savedAssetId) continue;
      if (!before) created += 1;
      else if (before !== item.savedAssetId) created += 1;
      else updated += 1;
    }
    await libraryBridge?.flush();
    return { created, updated };
  }

  function actions(item: MeetingItem): MeetingAction[] {
    return actionsOf(item);
  }

  function select(id: string): void {
    const target = state.value.items.find((item) => item.id === id);
    if (!target || !hasMeetingContent(target)) return;
    state.value.activeId = id;
    state.value.previewTab = target.minutes ? 'minutes' : 'transcript';
    void persist();
  }

  function setPreviewTab(tab: MeetingsState['previewTab']): void {
    state.value.previewTab = tab;
    void persist();
  }

  function setSearch(): void {
    void persist();
  }

  function importMeeting(spec: {
    title: string;
    body: string;
    minutes: string;
    kind: string;
    segments?: MeetingItem['segments'];
    sourceFileName?: string;
    sourceFormat?: string;
  }): MeetingItem {
    const id = newId('meeting-import');
    const item: MeetingItem = {
      id,
      title: spec.title,
      date: `导入于 ${displayDate(Date.now())}`,
      kind: 'import',
      state: 'completed',
      status: 'completed',
      segments: spec.segments ?? [],
      minutes: spec.kind === 'minutes' ? spec.body : spec.minutes,
      minutesMarkdown: spec.kind === 'minutes' ? spec.body : spec.minutes,
      originalText: spec.kind === 'minutes' ? '' : spec.body,
      actionDone: {},
      updatedAt: Date.now(),
      revision: '',
      sourceFileName: spec.sourceFileName ?? '',
      sourceFormat: spec.sourceFormat ?? 'text',
    };
    if (!hasMeetingContent(item)) {
      toast('请先提供转写记录或纪要');
      return item;
    }
    state.value.items.unshift(item);
    state.value.activeId = id;
    state.value.previewTab = item.minutes ? 'minutes' : 'transcript';
    syncAssets(item);
    toast('已导入，并自动存入资料库');
    return item;
  }

  function describeConnectError(error: unknown): string {
    const message = upstreamMessage(error);
    if (!message) return '连接失败';
    if (/token.*Too small|Too small.*token|token.*min/i.test(message) || message.includes('token:')) {
      return '请填写管理员令牌后再连接';
    }
    if (message === 'not_connected') return '尚未连接会议服务，请先连接';
    return message;
  }

  async function connect(baseUrl: string, secret: string, remember: boolean): Promise<void> {
    const trimmed = secret.trim();
    if (!trimmed) {
      phase.value = 'error';
      syncError.value = '请填写管理员令牌后再连接';
      state.value.service.enabled = false;
      toast('请填写管理员令牌后再连接');
      return;
    }
    const api = getClientApi();
    const request = ++epoch;
    phase.value = 'connecting';
    syncError.value = '';
    inFlight = true;
    syncProgress.value = null;
    try {
      await api.meetingServiceConnect(baseUrl, trimmed);
      if (request !== epoch) return;
      token = trimmed;
      rememberToken.value = remember;
      if (remember) safeSetJson(TOKEN_KEY, trimmed);
      else {
        try {
          safeSetJson(TOKEN_KEY, '');
        } catch {}
      }
      state.value.service.baseUrl = baseUrl;
      state.value.service.enabled = true;
      phase.value = 'syncing';
      await fetchRemote(request);
      if (request !== epoch) return;
      state.value.service.enabled = true;
      state.value.service.lastSync = displayDate(Date.now());
      phase.value = 'connected';
      await persist();
      toast('已连接会议服务');
    } catch (error) {
      if (request !== epoch) return;
      phase.value = 'error';
      syncError.value = describeConnectError(error);
      state.value.service.enabled = false;
      try {
        await persist();
      } catch {}
    } finally {
      if (request === epoch) {
        inFlight = false;
        syncProgress.value = null;
        if (phase.value === 'syncing' || phase.value === 'connecting') {
          phase.value = state.value.service.enabled ? 'connected' : 'error';
        }
      }
    }
  }

  async function fetchRemote(request: number): Promise<void> {
    const api = getClientApi();
    const remotes: MeetingServiceMeeting[] = [];
    const pageSize = 100;
    let page = 1;
    let totalPages = 1;
    const seenPages = new Set<number>();
    do {
      const batch = await api.meetingServiceList({ page, pageSize });
      if (request !== epoch) return;
      remotes.push(...batch.meetings);
      totalPages = batch.totalPages ?? (Math.ceil((batch.total ?? batch.meetings.length) / pageSize) || 1);
      seenPages.add(page);
      page += 1;
    } while (page <= totalPages && !seenPages.has(page));
    const outside = removeServerMeetingsOutsideRemotes(state.value, remotes);
    dropLinkedAssets(outside.removedIds, outside.removedAssetIds);
    const pending = pendingRemoteMeetings(state.value, remotes);
    if (pending.length === 0) {
      const ensured = await ensureServerMeetingAssets();
      if (request !== epoch) return;
      syncProgress.value = null;
      await persist();
      const parts: string[] = [];
      if (outside.removedIds.length > 0) parts.push(`移除 ${outside.removedIds.length} 场非完成记录`);
      if (ensured.created > 0) parts.push(`入库 ${ensured.created} 场`);
      toast(parts.length > 0 ? `已对齐已完成会议：${parts.join('，')}` : '已是最新，没有需要同步的新会议');
      return;
    }
    let total = pending.length;
    let current = 0;
    syncProgress.value = { current: 0, total: Math.max(total, 1) };
    const results = new Map<string, MeetingServiceResult | null>();
    for (const remote of pending) {
      if (!remote.id) continue;
      let result: MeetingServiceResult | null = null;
      try {
        result = await api.meetingServiceResult(remote.id);
      } catch {
        result = null;
      }
      if (request !== epoch) return;
      results.set(remote.id, result);
      const fresh = aggregateRemote(remote, result);
      if (!hasMeetingContent(fresh)) {
        total = Math.max(0, total - 1);
        syncProgress.value = { current, total: Math.max(total, 1) };
        continue;
      }
      current += 1;
      syncProgress.value = { current, total: Math.max(total, 1) };
    }
    const appended = appendNewServerMeetings(state.value, pending, results);
    const pruned = pruneEmptyMeetings(state.value);
    dropLinkedAssets(pruned.removedIds, pruned.removedAssetIds);
    const ensured = await ensureServerMeetingAssets();
    syncProgress.value = null;
    if (request !== epoch) return;
    await persist();
    const parts: string[] = [];
    if (appended.added > 0) parts.push(`新增 ${appended.added} 场`);
    if (outside.removedIds.length > 0) parts.push(`移除 ${outside.removedIds.length} 场非完成记录`);
    if (ensured.created > 0) parts.push(`入库 ${ensured.created} 场`);
    toast(parts.length > 0 ? `已同步已完成会议：${parts.join('，')}` : '没有可入库的新会议');
  }

  async function ensureSession(): Promise<boolean> {
    if (token.trim()) {
      try {
        await getClientApi().meetingServiceConnect(state.value.service.baseUrl || defaultMeetingServiceUrl, token.trim());
        return true;
      } catch {
        return false;
      }
    }
    const remembered = loadRememberedToken().trim();
    if (!remembered) return false;
    try {
      await getClientApi().meetingServiceConnect(state.value.service.baseUrl || defaultMeetingServiceUrl, remembered);
      token = remembered;
      return true;
    } catch {
      return false;
    }
  }

  async function syncNow(): Promise<void> {
    if (inFlight || !state.value.service.enabled) return;
    const request = ++epoch;
    phase.value = 'syncing';
    syncError.value = '';
    inFlight = true;
    syncProgress.value = null;
    try {
      const ready = await ensureSession();
      if (request !== epoch) return;
      if (!ready) {
        phase.value = 'error';
        syncError.value = '尚未连接会议服务，请先填写令牌并连接';
        state.value.service.enabled = false;
        await persist();
        return;
      }
      await fetchRemote(request);
      if (request !== epoch) return;
      state.value.service.lastSync = displayDate(Date.now());
      phase.value = 'connected';
      await persist();
    } catch (error) {
      if (request !== epoch) return;
      phase.value = 'error';
      const message = upstreamMessage(error);
      syncError.value = message === 'not_connected'
        ? '尚未连接会议服务，请先填写令牌并连接'
        : describeConnectError(error);
      try {
        await persist();
      } catch {}
    } finally {
      if (request === epoch) {
        inFlight = false;
        syncProgress.value = null;
        if (syncing.value) {
          phase.value = state.value.service.enabled ? 'connected' : 'error';
        }
      }
    }
  }

  function pause(): void {
    epoch += 1;
  }

  async function disconnect(): Promise<void> {
    epoch++;
    inFlight = false;
    syncProgress.value = null;
    token = '';
    state.value.service.enabled = false;
    phase.value = 'paused';
    syncError.value = '';
    try {
      await getClientApi().meetingServiceDisconnect();
    } catch (error) {
      syncError.value = error instanceof Error ? error.message : '断开连接失败';
    }
    await persist();
  }

  async function refreshMeetingResult(item: MeetingItem): Promise<boolean> {
    if (!item.remoteId) return false;
    try {
      const result = await getClientApi().meetingServiceResult(item.remoteId);
      item.recordingId = result.recordingId ?? result.transcriptParts?.[0]?.recordingId ?? item.recordingId;
      item.reviewKey = result.reviewKey ?? null;
      item.reviewed = result.reviewed ?? item.reviewed;
      item.minutes = result.minutesMarkdown ?? item.minutes;
      item.minutesMarkdown = result.minutesMarkdown ?? item.minutesMarkdown;
      item.minutesRevision = result.minutesRevision ?? item.minutesRevision;
      item.minutesSourceHash = result.minutesSourceHash ?? item.minutesSourceHash;
      item.warning = result.warning ?? item.warning;
      void persist();
      return true;
    } catch {
      return false;
    }
  }

  function recordingTargetId(item: MeetingItem): string | null {
    return item.recordingId ?? null;
  }

  async function editMinutes(id: string, markdown: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.kind !== 'server') return false;
    await refreshMeetingResult(item);
    const targetId = recordingTargetId(item);
    if (!targetId) {
      toast('缺少录音 ID，请先同步后再编辑');
      return false;
    }
    try {
      const result = await getClientApi().meetingServiceEditMinutes(targetId, {
        markdown,
        revision: item.minutesRevision ?? 0,
        sourceHash: item.minutesSourceHash ?? null,
      });
      item.minutes = markdown;
      item.minutesMarkdown = markdown;
      item.minutesRevision = result.revision;
      syncAssets(item);
      toast('纪要已保存并同步到资料库');
      return true;
    } catch (error) {
      const message = upstreamMessage(error);
      if (message.includes('upstream_409') || message.includes('conflict')) {
        toast('纪要已被更新，请刷新后再编辑');
      } else {
        toast(message || '保存纪要失败');
      }
      return false;
    }
  }

  async function review(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item) return false;
    await refreshMeetingResult(item);
    if (item.reviewed) {
      toast('该会议已复核');
      void persist();
      return true;
    }
    const targetId = recordingTargetId(item);
    if (!targetId) {
      toast('缺少录音 ID，请先同步后再复核');
      return false;
    }
    if (!item.reviewKey) {
      toast('缺少复核凭证，请先同步后再试');
      return false;
    }
    try {
      await getClientApi().meetingServiceReview(targetId, item.reviewKey);
      item.reviewed = true;
      item.reviewKey = null;
      void persist();
      toast('纪要已复核');
      return true;
    } catch (error) {
      const message = upstreamMessage(error);
      if (message.includes('upstream_409') || message.includes('conflict')) {
        await refreshMeetingResult(item);
        if (item.reviewed) {
          toast('该会议已复核');
          return true;
        }
        toast('复核冲突，请刷新后重试');
        return false;
      }
      toast(message || '复核失败');
      return false;
    }
  }

  async function remove(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.kind !== 'server') return false;
    const assetIds = [item.savedAssetId, item.transcriptAssetId].filter((assetId): assetId is string => Boolean(assetId));
    state.value.items = state.value.items.filter((entry) => entry.id !== id);
    if (state.value.activeId === id) state.value.activeId = state.value.items[0]?.id ?? null;
    dropLinkedAssets([id], assetIds);
    await persist();
    toast('已从本地移除会议及关联资料，再次同步可重新拉取');
    return true;
  }

  async function retry(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.state !== 'failed') return false;
    await refreshMeetingResult(item);
    const targetId = recordingTargetId(item);
    if (!targetId) {
      toast('缺少录音 ID，请先同步后再重试');
      return false;
    }
    try {
      await getClientApi().meetingServiceRetry(targetId);
      item.state = 'processing';
      item.processing = { ...item.processing, lastError: null };
      void persist();
      toast('已重新提交处理');
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : '重试失败');
      return false;
    }
  }

  function triggerBlobDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function downloadLocalMinutes(item: MeetingItem, filename: string): boolean {
    const markdown = meetingMinutesExportText(item);
    if (!markdown) return false;
    triggerBlobDownload(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), filename);
    return true;
  }

  async function download(kind: 'audio' | 'minutes', id: string, filename: string): Promise<void> {
    try {
      const blob = await getClientApi().meetingServiceDownload(kind, id);
      triggerBlobDownload(blob, filename);
    } catch (error) {
      const message = upstreamMessage(error);
      if (message.includes('collection_minutes_only')) {
        toast('此段仅有转录，纪要在合集上；请使用已同步的本地纪要导出');
        return;
      }
      toast(message || '下载失败');
    }
  }

  function openAsset(assetId: string | undefined): void {
    if (!assetId || !libraryBridge) return;
    libraryBridge.select(assetId);
  }

  function context(meeting: MeetingItem): string {
    return contextTextOf(meeting);
  }

  async function clearLocalHistory(mode: 'empty' | 'server' | 'all'): Promise<{ meetings: number; assets: number }> {
    let removedMeetings: MeetingItem[] = [];
    if (mode === 'empty') {
      const pruned = pruneEmptyMeetings(state.value);
      dropLinkedAssets(pruned.removedIds, pruned.removedAssetIds);
      await persist();
      toast(`已清理 ${pruned.removedIds.length} 场无效会议及关联资料`);
      return { meetings: pruned.removedIds.length, assets: pruned.removedAssetIds.length };
    }
    if (mode === 'server') {
      removedMeetings = state.value.items.filter((item) => item.kind === 'server');
      state.value.items = state.value.items.filter((item) => item.kind !== 'server');
    } else {
      removedMeetings = [...state.value.items];
      state.value.items = [];
    }
    const meetingIds = removedMeetings.map((item) => item.id);
    const assetIds = removedMeetings.flatMap((item) => [item.savedAssetId, item.transcriptAssetId]).filter((id): id is string => Boolean(id));
    dropLinkedAssets(meetingIds, assetIds);
    state.value.activeId = state.value.items[0]?.id ?? null;
    await persist();
    toast(`已清理 ${meetingIds.length} 场会议及关联资料`);
    return { meetings: meetingIds.length, assets: assetIds.length };
  }

  return {
    state,
    items,
    active,
    previewTab,
    phase,
    syncError,
    syncProgress,
    syncing,
    writesLocked,
    statusLabel,
    rememberToken,
    tokenLength: computed(() => token.length),
    hydrate,
    setToast,
    setLibraryBridge,
    loadRememberedToken,
    actions,
    select,
    setPreviewTab,
    setSearch,
    importMeeting,
    syncAssets,
    connect,
    syncNow,
    pause,
    disconnect,
    editMinutes,
    review,
    remove,
    retry,
    download,
    downloadLocalMinutes,
    openAsset,
    context,
    clearLocalHistory,
  };
});

export function meetingsStore() {
  return useMeetingsStore(clientPinia);
}
