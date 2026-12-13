import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { getClientApi } from '../client/api';
import {
  activeAsset,
  addAsset,
  commitAsset,
  createSnapshot,
  filteredAssets,
  localAssets,
  makeAsset,
  normalizeLibraryState,
} from '../lib/knowledgeAsset';
import type {
  AddAssetSpec,
} from '../lib/knowledgeAsset';
import type {
  ContainerRef,
  KnowledgeAsset,
  LibraryState,
  SharedNoteSnapshot,
} from '../lib/knowledgeTypes';
import { clientPinia } from './pinia';

type AttachHandler = (snapshot: SharedNoteSnapshot, containerId: string) => boolean;
type ToastHandler = (message: string) => void;

function emptyState(): LibraryState {
  return normalizeLibraryState(null);
}

export const useLibraryStore = defineStore('kimi.library', () => {
  const state = ref<LibraryState>(emptyState());
  const references = ref<SharedNoteSnapshot[]>([]);
  let writeChain: Promise<void> = Promise.resolve();
  const containers = ref<ContainerRef[]>([]);
  let attachHandler: AttachHandler | null = null;
  let toastHandler: ToastHandler | null = null;

  const assets = computed(() => state.value.assets);
  const visibleAssets = computed(() => filteredAssets(state.value, containers.value));
  const selected = computed(() => activeAsset(state.value, containers.value));
  const serviceLocalAssets = computed(() => localAssets(containers.value));

  function persist(): void {
    const snapshot: LibraryState = JSON.parse(JSON.stringify(state.value)) as LibraryState;
    writeChain = writeChain
      .then(() => getClientApi().knowledgeStoreWrite('library', snapshot))
      .then(() => undefined)
      .catch(() => undefined);
  }

  function persistReferences(): void {
    const snapshot = JSON.parse(JSON.stringify(references.value)) as SharedNoteSnapshot[];
    writeChain = writeChain
      .then(() => getClientApi().knowledgeStoreWrite('references', snapshot))
      .then(() => undefined)
      .catch(() => undefined);
  }

  async function hydrate(): Promise<void> {
    try {
      await writeChain;
      const api = getClientApi();
      const [storedLibrary, storedReferences] = await Promise.all([
        api.knowledgeStoreRead('library'),
        api.knowledgeStoreRead('references'),
      ]);
      if (storedLibrary && typeof storedLibrary === 'object') {
        state.value = normalizeLibraryState(storedLibrary as Partial<LibraryState>);
      }
      if (Array.isArray(storedReferences)) {
        references.value = storedReferences as SharedNoteSnapshot[];
      }
    } catch {}
  }

  async function flush(): Promise<void> {
    await writeChain;
  }

  function setContainers(next: ContainerRef[]): void {
    containers.value = next;
  }

  function setAttachHandler(handler: AttachHandler | null): void {
    attachHandler = handler;
  }

  function setToast(handler: ToastHandler | null): void {
    toastHandler = handler;
  }

  function notifyReadOnly(): void {
    toastHandler?.('这份团队资料为只读，原内容已保留。');
  }

  function create(spec: AddAssetSpec): KnowledgeAsset | null {
    const asset = addAsset(state.value, spec, notifyReadOnly);
    if (!asset) return null;
    state.value.activeId = asset.id;
    state.value.filter = 'all';
    state.value.query = '';
    state.value.collapsed[asset.scope] = false;
    persist();
    return asset;
  }

  function saveLocalAsMine(id: string): KnowledgeAsset | null {
    const source = serviceLocalAssets.value.find((asset) => asset.id === id);
    if (!source) return null;
    return create({
      title: source.title,
      body: source.body,
      type: source.type,
      scope: 'mine',
      source: source.source ?? undefined,
      tags: source.tags,
    });
  }

  function beginEdit(id: string): void {
    const asset = state.value.assets.find((item) => item.id === id);
    if (!asset || asset.access === 'read' || asset.local) return;
    state.value.editingId = id;
  }

  function commitEdit(id: string, title: string, body: string, change?: string): boolean {
    const asset = state.value.assets.find((item) => item.id === id) ?? null;
    const changed = commitAsset(asset, title, body, change);
    if (changed) persist();
    state.value.editingId = null;
    return changed;
  }

  function cancelEdit(): void {
    state.value.editingId = null;
  }

  function moveScope(id: string): boolean {
    const asset = state.value.assets.find((item) => item.id === id);
    if (!asset || asset.access === 'read' || asset.local) return false;
    const next = asset.scope === 'mine' ? 'team' : 'mine';
    const previous = asset.scope;
    asset.scope = next;
    const committed = commitAsset(asset, asset.title, asset.body, `移至${next === 'team' ? '团队空间' : '我的资料'}`);
    if (!committed) asset.scope = previous;
    state.value.collapsed[next] = false;
    persist();
    return committed;
  }

  function select(id: string): void {
    state.value.activeId = id;
    persist();
  }

  function setFilter(filter: LibraryState['filter']): void {
    state.value.filter = filter;
    state.value.activeId = null;
    persist();
  }

  function setQuery(query: string): void {
    state.value.query = query;
    persist();
  }

  function toggleSection(scope: string): void {
    state.value.collapsed[scope] = !state.value.collapsed[scope];
    persist();
  }

  function ensureAsset(id: string): KnowledgeAsset | null {
    const found = state.value.assets.find((asset) => asset.id === id);
    if (found) return found;
    const fromLocal = serviceLocalAssets.value.find((asset) => asset.id === id);
    return fromLocal ?? null;
  }

  function getSnapshotVersions(id: string): ReturnType<typeof createSnapshot>[] {
    const asset = ensureAsset(id);
    if (!asset) return [];
    return asset.versions.toSorted((a, b) => b.version - a.version);
  }

  function attachToWorkspace(assetId: string, containerId: string): boolean {
    const asset = ensureAsset(assetId);
    if (!asset) return false;
    const snapshot: SharedNoteSnapshot = {
      id: `library-${asset.id}`,
      title: asset.title,
      text: asset.body,
      revision: asset.version,
      updatedAt: Date.now(),
      libraryAssetId: asset.id,
      libraryVersion: asset.version,
      sourceScope: asset.scope,
      sourceTitle: asset.source?.title ?? '资料库',
    };
    const handled = attachHandler?.(snapshot, containerId) ?? false;
    if (!handled) {
      const previous = references.value.findIndex((item) => item.id === snapshot.id);
      if (previous >= 0) references.value[previous] = snapshot;
      else references.value.unshift(snapshot);
      persistReferences();
    }
    return true;
  }

  function removeAsset(id: string): boolean {
    const index = state.value.assets.findIndex((asset) => asset.id === id);
    if (index < 0) return false;
    state.value.assets.splice(index, 1);
    if (state.value.activeId === id) state.value.activeId = state.value.assets[0]?.id ?? null;
    persist();
    toastHandler?.('资料已删除');
    return true;
  }

  function removeAssets(ids: readonly string[]): number {
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const before = state.value.assets.length;
    state.value.assets = state.value.assets.filter((asset) => !idSet.has(asset.id));
    const removed = before - state.value.assets.length;
    if (removed === 0) return 0;
    if (state.value.activeId && idSet.has(state.value.activeId)) {
      state.value.activeId = state.value.assets[0]?.id ?? null;
    }
    persist();
    return removed;
  }

  function removeByMeetingIds(meetingIds: readonly string[]): number {
    if (meetingIds.length === 0) return 0;
    const idSet = new Set(meetingIds);
    const matched = state.value.assets
      .filter((asset) => asset.source
        && (asset.source.kind === 'meeting' || asset.source.kind === 'meeting-transcript')
        && idSet.has(asset.source.id))
      .map((asset) => asset.id);
    return removeAssets(matched);
  }

  return {
    state,
    assets,
    visibleAssets,
    selected,
    serviceLocalAssets,
    references,
    hydrate,
    flush,
    setContainers,
    setAttachHandler,
    setToast,
    create,
    saveLocalAsMine,
    beginEdit,
    commitEdit,
    cancelEdit,
    moveScope,
    select,
    setFilter,
    setQuery,
    toggleSection,
    ensureAsset,
    getSnapshotVersions,
    attachToWorkspace,
    removeAsset,
    removeAssets,
    removeByMeetingIds,
    makeAsset,
  };
});

export function libraryStore() {
  return useLibraryStore(clientPinia);
}
