import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { safeGetJson, safeSetJson } from '@moonshot-ai/app-core/lib';
import { getClientApi } from '../client/api';
import {
  newId,
} from '../lib/knowledgeAsset';
import {
  actionsOf,
  contextTextOf,
  displayDate,
  mergeRemotes,
  normalizeMeetingsState,
  provenanceOf,
  serviceLabel,
  transcriptOf,
} from '../lib/meetingLogic';
import type {
  MeetingAction,
  MeetingItem,
  MeetingsState,
  MeetingServicePhase,
} from '../lib/knowledgeTypes';
import type {
  MeetingServiceMeeting,
  MeetingServiceResult,
} from '@moonshot-ai/app-core/api';
import type { AddAssetSpec } from '../lib/knowledgeAsset';
import type { KnowledgeAsset } from '../lib/knowledgeTypes';
import { clientPinia } from './pinia';

const TOKEN_KEY = 'kimi.meetings.token.v1';

type ToastHandler = (message: string) => void;
type LibraryBridge = {
  create(spec: AddAssetSpec): KnowledgeAsset | null;
  select(assetId: string): void;
};

function emptyState(): MeetingsState {
  return normalizeMeetingsState(null);
}

export const useMeetingsStore = defineStore('kimi.meetings', () => {
  const state = ref<MeetingsState>(emptyState());
  const phase = ref<MeetingServicePhase>('idle');
  let writeChain: Promise<void> = Promise.resolve();
  const syncError = ref('');
  const rememberToken = ref(false);
  let token = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let epoch = 0;
  let inFlight = false;
  let toastHandler: ToastHandler | null = null;
  let libraryBridge: LibraryBridge | null = null;

  const items = computed(() => state.value.items);
  const active = computed(() => state.value.items.find((item) => item.id === state.value.activeId) ?? state.value.items[0] ?? null);
  const previewTab = computed(() => state.value.previewTab);
  const statusLabel = computed(() => serviceLabel(phase.value));

  function persist(): void {
    const snapshot: MeetingsState = JSON.parse(JSON.stringify(state.value)) as MeetingsState;
    writeChain = writeChain
      .then(() => getClientApi().knowledgeStoreWrite('meetings', snapshot))
      .then(() => undefined)
      .catch(() => undefined);
  }

  async function hydrate(): Promise<void> {
    try {
      const stored = await getClientApi().knowledgeStoreRead('meetings');
      if (stored && typeof stored === 'object') {
        state.value = normalizeMeetingsState(stored as Partial<MeetingsState>);
      }
    } catch {}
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

  function syncAssets(item: MeetingItem, scope?: 'mine' | 'team'): void {
    if (!libraryBridge) return;
    const source = {
      kind: 'meeting' as const,
      id: item.id,
      title: item.title,
    };
    const prefix = `${item.title}\n${item.date}\n来源：${provenanceOf(item)}${item.sourceFileName ? ` · ${item.sourceFileName}` : ''}\n\n`;
    const transcript = transcriptOf(item);
    if (transcript.trim()) {
      const spec = {
        title: `${item.title} · 会议转录`,
        body: `${prefix}${transcript}`,
        type: 'meeting' as const,
        source: { ...source, kind: 'meeting-transcript' as const },
        tags: ['会议转录', provenanceOf(item)],
        ...(scope || item.savedScope ? { scope: scope ?? item.savedScope } : {}),
      };
      const asset = libraryBridge.create(spec);
      if (asset) item.transcriptAssetId = asset.id;
    }
    if (item.minutes.trim()) {
      const spec = {
        title: `${item.title} · 会议纪要`,
        body: `${prefix}${item.minutes}`,
        type: 'meeting' as const,
        source,
        tags: ['会议纪要', provenanceOf(item)],
        ...(scope || item.savedScope ? { scope: scope ?? item.savedScope } : {}),
      };
      const asset = libraryBridge.create(spec);
      if (asset) item.savedAssetId = asset.id;
    }
    if (scope) item.savedScope = scope;
    persist();
  }

  function actions(item: MeetingItem): MeetingAction[] {
    return actionsOf(item);
  }

  function select(id: string): void {
    const target = state.value.items.find((item) => item.id === id);
    if (!target) return;
    state.value.activeId = id;
    state.value.previewTab = target.minutes ? 'minutes' : 'transcript';
    persist();
  }

  function setPreviewTab(tab: MeetingsState['previewTab']): void {
    state.value.previewTab = tab;
    persist();
  }

  function setSearch(): void {
    persist();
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
    state.value.items.unshift(item);
    state.value.activeId = id;
    state.value.previewTab = item.minutes ? 'minutes' : 'transcript';
    syncAssets(item);
    toast('已导入，并自动存入资料库');
    return item;
  }

  async function connect(baseUrl: string, secret: string, remember: boolean): Promise<void> {
    const api = getClientApi();
    const request = ++epoch;
    phase.value = 'connecting';
    syncError.value = '';
    inFlight = true;
    try {
      await api.meetingServiceConnect(baseUrl, secret);
      if (request !== epoch) return;
      token = secret;
      rememberToken.value = remember;
      if (remember) safeSetJson(TOKEN_KEY, secret);
      state.value.service.baseUrl = baseUrl;
      state.value.service.enabled = true;
      phase.value = 'syncing';
      await fetchRemote(false, request);
      state.value.service.enabled = true;
      state.value.service.lastSync = displayDate(Date.now());
      phase.value = 'connected';
      toast('已连接会议服务，自动同步已开启');
      schedule();
    } catch (error) {
      if (request !== epoch) return;
      phase.value = 'error';
      syncError.value = error instanceof Error ? error.message : '连接失败';
      state.value.service.enabled = false;
    } finally {
      if (request === epoch) inFlight = false;
    }
  }

  async function fetchRemote(initial: boolean, request: number): Promise<void> {
    const api = getClientApi();
    const remotes: MeetingServiceMeeting[] = [];
    const results = new Map<string, MeetingServiceResult | null>();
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
    for (const remote of remotes) {
      if (!remote.id) continue;
      try {
        results.set(remote.id, await api.meetingServiceResult(remote.id));
      } catch {
        results.set(remote.id, null);
      }
      if (request !== epoch) return;
    }
    const merged = mergeRemotes(state.value, remotes, results);
    state.value.items.forEach((item) => {
      if (item.kind === 'server' && (item.minutes || item.originalText || transcriptOf(item))) syncAssets(item);
    });
    persist();
    if (initial && merged.added > 0) toast(`已获取 ${merged.added} 场新会议，纪要与转录已入库`);
  }

  async function syncNow(): Promise<void> {
    if (inFlight || !state.value.service.enabled) return;
    const request = ++epoch;
    phase.value = 'syncing';
    syncError.value = '';
    inFlight = true;
    try {
      await fetchRemote(true, request);
      state.value.service.lastSync = displayDate(Date.now());
      phase.value = 'connected';
    } catch (error) {
      phase.value = 'error';
      syncError.value = error instanceof Error ? error.message : '同步失败';
    } finally {
      inFlight = false;
      schedule();
    }
  }

  function schedule(): void {
    if (timer) clearTimeout(timer);
    if (!state.value.service.enabled) return;
    timer = setTimeout(() => void syncNow(), 60000);
  }

  function pause(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  async function disconnect(): Promise<void> {
    epoch++;
    pause();
    inFlight = false;
    token = '';
    state.value.service.enabled = false;
    phase.value = 'paused';
    syncError.value = '';
    try {
      await getClientApi().meetingServiceDisconnect();
    } catch (error) {
      syncError.value = error instanceof Error ? error.message : '断开连接失败';
    }
    persist();
  }

  async function editMinutes(id: string, markdown: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.kind !== 'server') return false;
    try {
      const result = await getClientApi().meetingServiceEditMinutes(item.recordingId ?? item.remoteId ?? id, {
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
    } catch {
      toast('纪要已被更新，请刷新后再编辑');
      return false;
    }
  }

  async function review(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item?.reviewKey) return false;
    try {
      await getClientApi().meetingServiceReview(item.recordingId ?? item.remoteId ?? id, item.reviewKey);
      item.reviewed = true;
      persist();
      toast('纪要已复核');
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : '复核失败');
      return false;
    }
  }

  async function remove(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.kind !== 'server') return false;
    try {
      await getClientApi().meetingServiceDelete(item.recordingId ?? item.remoteId ?? id);
      state.value.items = state.value.items.filter((entry) => entry.id !== id);
      if (state.value.activeId === id) state.value.activeId = state.value.items[0]?.id ?? null;
      persist();
      toast('会议已删除，已入库资料保留');
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败');
      return false;
    }
  }

  async function retry(id: string): Promise<boolean> {
    const item = state.value.items.find((entry) => entry.id === id);
    if (!item || item.state !== 'failed') return false;
    try {
      await getClientApi().meetingServiceRetry(item.recordingId ?? item.remoteId ?? id);
      item.state = 'processing';
      item.processing = { ...item.processing, lastError: null };
      persist();
      toast('已重新提交处理');
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : '重试失败');
      return false;
    }
  }

  async function download(kind: 'audio' | 'minutes', id: string, filename: string): Promise<void> {
    try {
      const blob = await getClientApi().meetingServiceDownload(kind, id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(error instanceof Error ? error.message : '下载失败');
    }
  }

  function openAsset(assetId: string | undefined): void {
    if (!assetId || !libraryBridge) return;
    libraryBridge.select(assetId);
  }

  function context(meeting: MeetingItem): string {
    return contextTextOf(meeting);
  }

  return {
    state,
    items,
    active,
    previewTab,
    phase,
    syncError,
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
    openAsset,
    context,
  };
});

export function meetingsStore() {
  return useMeetingsStore(clientPinia);
}
