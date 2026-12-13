<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { libraryStore } from '@moonshot-ai/app-client/stores';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { Button, Dialog, EmptyState, Icon, IconButton, SegmentedControl } from '@moonshot-ai/app-ui';
import {
  displayMeta,
  libraryFileObjectUrl,
  libraryUploadAccept,
  newUploadSourceId,
  readLibraryUpload,
  scopeLabel,
  sourceLabel,
  typeLabel,
} from '@moonshot-ai/app-client/lib';
import type { KnowledgeAsset, LibraryFilter } from '@moonshot-ai/app-client/lib';
import LibraryAssetRow from './LibraryAssetRow.vue';

const PAGE_SIZE = 10;

const props = defineProps<{ mobile?: boolean }>();
const emit = defineEmits<{
  navigateWorkspace: [assetId: string];
  referenceAsset: [payload: { assetId: string; containerId: string }];
}>();

const { t } = useKimiI18n();
const library = libraryStore();

const searchInput = ref('');
const minePage = ref(1);
const teamPage = ref(1);
const flatPage = ref(1);
const showCreate = ref(false);
const showVersions = ref(false);
const showReference = ref(false);
const versionTarget = ref<number | null>(null);
const referenceTarget = ref('current');
const createForm = reactive({ title: '', body: '', scope: 'mine' as 'mine' | 'team' });
const editForm = reactive({ title: '', body: '' });
const uploadInput = ref<HTMLInputElement | null>(null);
const uploadBusy = ref(false);
const uploadFeedback = ref('');
const uploadScope = ref<'mine' | 'team'>('mine');
const previewUrl = ref('');

const selected = computed(() => library.selected);
const editing = computed(() => library.state.editingId !== null);
const selectedFile = computed(() => selected.value?.file ?? null);
const selectedIsImage = computed(() => Boolean(selectedFile.value?.mediaType.startsWith('image/')));
const selectedIsPdf = computed(() => selectedFile.value?.mediaType === 'application/pdf'
  || selectedFile.value?.fileName.toLowerCase().endsWith('.pdf'));
const selectedIsLegacyDoc = computed(() => {
  const name = selectedFile.value?.fileName.toLowerCase() ?? '';
  return name.endsWith('.doc') && !name.endsWith('.docx');
});
const filterOptions = computed(() => [
  { label: t('library.filter.all'), value: 'all' },
  { label: t('library.filter.recent'), value: 'recent' },
  { label: t('library.filter.local'), value: 'local' },
]);

const groupedTotals = computed(() => {
  const list = library.visibleAssets;
  return {
    mine: list.filter((asset) => asset.scope === 'mine').length,
    team: list.filter((asset) => asset.scope === 'team').length,
  };
});

const mineTotalPages = computed(() => Math.max(1, Math.ceil(groupedTotals.value.mine / PAGE_SIZE)));
const teamTotalPages = computed(() => Math.max(1, Math.ceil(groupedTotals.value.team / PAGE_SIZE)));

const grouped = computed(() => {
  const list = library.visibleAssets;
  if (library.state.filter !== 'all') return [];
  return [
    {
      scope: 'mine' as const,
      label: t('library.scope.mine'),
      assets: paginate(list.filter((asset) => asset.scope === 'mine'), minePage.value),
      page: minePage.value,
      totalPages: mineTotalPages.value,
      total: groupedTotals.value.mine,
    },
    {
      scope: 'team' as const,
      label: t('library.scope.team'),
      assets: paginate(list.filter((asset) => asset.scope === 'team'), teamPage.value),
      page: teamPage.value,
      totalPages: teamTotalPages.value,
      total: groupedTotals.value.team,
    },
  ];
});

const flatList = computed(() => paginate(library.visibleAssets, flatPage.value));
const flatTotal = computed(() => library.visibleAssets.length);
const flatTotalPages = computed(() => Math.max(1, Math.ceil(flatTotal.value / PAGE_SIZE)));

const versionList = computed(() => {
  const asset = selected.value;
  if (!asset) return [];
  return asset.versions.toSorted((a, b) => b.version - a.version);
});

const versionCurrent = computed(() => selected.value?.version ?? 0);
const versionSelected = computed(() => {
  const asset = selected.value;
  if (!asset) return null;
  return versionList.value.find((entry) => entry.version === versionTarget.value) ?? versionList.value[1] ?? versionList.value[0] ?? null;
});

function paginate(list: KnowledgeAsset[], page: number): KnowledgeAsset[] {
  const start = (page - 1) * PAGE_SIZE;
  return list.slice(start, start + PAGE_SIZE);
}

function pageLabelOf(page: number, totalPages: number): string {
  return t('library.pageLabel', { page, total: totalPages });
}

watch(() => library.state.query, (value) => {
  if (searchInput.value !== value) searchInput.value = value;
  minePage.value = 1;
  teamPage.value = 1;
  flatPage.value = 1;
});

watch(() => library.state.filter, () => {
  minePage.value = 1;
  teamPage.value = 1;
  flatPage.value = 1;
});

watch(mineTotalPages, (total) => {
  if (minePage.value > total) minePage.value = total;
});

watch(teamTotalPages, (total) => {
  if (teamPage.value > total) teamPage.value = total;
});

watch(flatTotalPages, (total) => {
  if (flatPage.value > total) flatPage.value = total;
});

watch(() => selected.value?.id, (id) => {
  if (id && library.state.editingId === id) {
    editForm.title = selected.value?.title ?? '';
    editForm.body = selected.value?.body ?? '';
  }
});

function onSearch(event: Event): void {
  library.setQuery((event.target as HTMLInputElement).value);
}

function onFilter(value: string): void {
  library.setFilter(value as LibraryFilter);
}

function openCreate(scope: 'mine' | 'team' = 'mine'): void {
  createForm.title = '';
  createForm.body = '';
  createForm.scope = scope;
  showCreate.value = true;
}

function defaultUploadScope(): 'mine' | 'team' {
  if (library.state.filter === 'all' && selected.value?.scope === 'team') return 'team';
  return 'mine';
}

function openUpload(scope?: 'mine' | 'team'): void {
  uploadScope.value = scope ?? defaultUploadScope();
  uploadFeedback.value = '';
  uploadInput.value?.click();
}

async function onUploadFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  uploadBusy.value = true;
  uploadFeedback.value = t('library.uploadReading');
  try {
    const parsed = await readLibraryUpload(file);
    const asset = library.create({
      title: parsed.title,
      body: parsed.body,
      scope: uploadScope.value,
      type: 'report',
      source: {
        kind: 'upload',
        id: newUploadSourceId(),
        title: parsed.title,
      },
      tags: parsed.tags,
      file: parsed.file,
    });
    uploadFeedback.value = t('library.uploadOk');
    if (asset) library.select(asset.id);
  } catch (error) {
    uploadFeedback.value = error instanceof Error ? error.message : t('library.uploadFail');
  } finally {
    uploadBusy.value = false;
  }
}

function downloadSelectedFile(): void {
  const file = selectedFile.value;
  if (!file || !previewUrl.value) return;
  const link = document.createElement('a');
  link.href = previewUrl.value;
  link.download = file.fileName;
  link.click();
}

watch(selectedFile, (file) => {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = '';
  }
  if (file) previewUrl.value = libraryFileObjectUrl(file);
});

onBeforeUnmount(() => {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
});

function submitCreate(): void {
  if (!createForm.title.trim()) return;
  library.create({ title: createForm.title, body: createForm.body, scope: createForm.scope, type: 'note' });
  showCreate.value = false;
}

function openAsset(id: string): void {
  library.select(id);
}

function beginEdit(): void {
  const asset = selected.value;
  if (!asset) return;
  editForm.title = asset.title;
  editForm.body = asset.body;
  library.beginEdit(asset.id);
}

function saveEdit(): void {
  const asset = selected.value;
  if (!asset) return;
  library.commitEdit(asset.id, editForm.title, editForm.body);
}

function cancelEdit(): void {
  library.cancelEdit();
}

function moveScope(): void {
  const asset = selected.value;
  if (asset) library.moveScope(asset.id);
}

function saveLocal(): void {
  const asset = selected.value;
  if (asset) library.saveLocalAsMine(asset.id);
}

function openVersions(): void {
  versionTarget.value = null;
  showVersions.value = true;
}

function onVersionChange(event: Event): void {
  versionTarget.value = Number((event.target as HTMLSelectElement).value);
}

function openReference(): void {
  referenceTarget.value = 'current';
  showReference.value = true;
}

function submitReference(): void {
  const asset = selected.value;
  if (!asset) return;
  emit('referenceAsset', { assetId: asset.id, containerId: referenceTarget.value });
  showReference.value = false;
}

function confirmDelete(): void {
  const asset = selected.value;
  if (!asset || asset.local) return;
  if (typeof window !== 'undefined' && !window.confirm(t('library.deleteConfirm'))) return;
  library.removeAsset(asset.id);
}



function prevGroupPage(scope: 'mine' | 'team'): void {
  if (scope === 'mine' && minePage.value > 1) minePage.value -= 1;
  if (scope === 'team' && teamPage.value > 1) teamPage.value -= 1;
}

function nextGroupPage(scope: 'mine' | 'team'): void {
  if (scope === 'mine' && minePage.value < mineTotalPages.value) minePage.value += 1;
  if (scope === 'team' && teamPage.value < teamTotalPages.value) teamPage.value += 1;
}

function prevFlatPage(): void {
  if (flatPage.value > 1) flatPage.value -= 1;
}

function nextFlatPage(): void {
  if (flatPage.value < flatTotalPages.value) flatPage.value += 1;
}

onMounted(() => {
  void library.hydrate().then(() => {
    searchInput.value = library.state.query;
  });
});
</script>

<template>
  <main class="library-main yanxu-theme dashboard-main conversation-layout" :class="{ 'library-macos': props.mobile === false }">
    <div class="knowledge-shell">
      <aside class="kb-nav" :aria-label="t('library.title')">
        <div class="kb-nav-top">
          <div class="kb-nav-title">
            <h2>{{ t('library.title') }}</h2>
            <span class="kb-mini-label">{{ t('library.assetLabel') }}</span>
          </div>
          <label class="kb-search">
            <Icon name="search" />
            <input
              id="kb-search"
              :value="searchInput"
              :placeholder="t('library.searchPlaceholder')"
              :aria-label="t('library.searchPlaceholder')"
              @input="onSearch"
            >
          </label>
        </div>
        <div class="kb-nav-actions">
          <div class="kb-nav-actions-row">
            <button type="button" @click="openCreate()"><Icon name="plus" />{{ t('library.new') }}</button>
            <button type="button" :disabled="uploadBusy" @click="openUpload()"><Icon name="attachment" />{{ t('library.upload') }}</button>
          </div>
          <input
            ref="uploadInput"
            class="kb-upload-input"
            type="file"
            :accept="libraryUploadAccept"
            :disabled="uploadBusy"
            @change="onUploadFile"
          >
          <SegmentedControl
            :model-value="library.state.filter"
            :options="filterOptions"
            size="sm"
            @update:model-value="onFilter"
          />
        </div>
        <p v-if="uploadFeedback" class="kb-upload-feedback">{{ uploadFeedback }}</p>
        <div class="kb-nav-list">
          <template v-if="library.state.filter === 'all'">
            <section v-for="group in grouped" :key="group.scope" class="kb-nav-section">
              <div class="kb-section-head">
                <button type="button" @click="library.toggleSection(group.scope)">
                  <span>{{ group.label }}</span>
                  <span class="kb-count">{{ group.scope === 'mine' ? groupedTotals.mine : groupedTotals.team }}</span>
                </button>
                <div class="kb-section-actions">
                  <IconButton size="sm" :label="t('library.upload')" :disabled="uploadBusy" @click="openUpload(group.scope)">
                    <Icon name="attachment" />
                  </IconButton>
                  <IconButton size="sm" :label="t('library.new')" @click="openCreate(group.scope)">
                    <Icon name="plus" />
                  </IconButton>
                </div>
              </div>
              <template v-if="!library.state.collapsed[group.scope]">
                <LibraryAssetRow
                  v-for="asset in group.assets"
                  :key="asset.id"
                  :asset="asset"
                  :active="selected?.id === asset.id"
                  @select="openAsset"
                />
                <p v-if="!group.total" class="kb-section-empty">{{ t('library.emptyGroup') }}</p>
                <div v-if="group.total > PAGE_SIZE" class="kb-pager">
                  <button type="button" :disabled="group.page <= 1" @click="prevGroupPage(group.scope)">{{ t('common.prevPage') }}</button>
                  <span>{{ pageLabelOf(group.page, group.totalPages) }}</span>
                  <button type="button" :disabled="group.page >= group.totalPages" @click="nextGroupPage(group.scope)">{{ t('common.nextPage') }}</button>
                </div>
              </template>
            </section>
          </template>
          <template v-else>
            <p class="kb-list-label">
              <span>{{ library.state.filter === 'local' ? t('library.localHint') : t('library.recentHint') }}</span>
              <span>{{ flatTotal }}</span>
            </p>
            <LibraryAssetRow
              v-for="asset in flatList"
              :key="asset.id"
              :asset="asset"
              :active="selected?.id === asset.id"
              @select="openAsset"
            />
            <p v-if="!flatList.length" class="kb-section-empty">{{ t('library.emptySearch') }}</p>
            <div v-if="flatTotal > PAGE_SIZE" class="kb-pager">
              <button type="button" :disabled="flatPage <= 1" @click="prevFlatPage">{{ t('common.prevPage') }}</button>
              <span>{{ pageLabelOf(flatPage, flatTotalPages) }}</span>
              <button type="button" :disabled="flatPage >= flatTotalPages" @click="nextFlatPage">{{ t('common.nextPage') }}</button>
            </div>
          </template>
        </div>
      </aside>

      <section class="kb-reader">
        <template v-if="!selected">
          <EmptyState size="lg" :title="t('library.emptyTitle')" :hint="t('library.emptyDesc')">
            <template #icon><Icon name="ft-database" size="lg" /></template>
            <Button variant="primary" icon="plus" @click="openCreate()">{{ t('library.new') }}</Button>
          </EmptyState>
        </template>
        <template v-else>
          <header class="kb-reader-bar">
            <div class="kb-breadcrumb">
              <Icon name="ft-database" />
              <span>{{ scopeLabel(selected) }}</span>
              <span>/</span>
              <strong :title="selected.title">{{ selected.title }}</strong>
            </div>
            <div class="kb-toolbar">
              <template v-if="editing">
                <Button variant="secondary" @click="cancelEdit">{{ t('common.cancel') }}</Button>
                <Button variant="primary" icon="check" @click="saveEdit">{{ t('library.saveVersion') }}</Button>
              </template>
              <template v-else-if="selected.local">
                <Button variant="primary" icon="plus" @click="saveLocal">{{ t('library.saveToMine') }}</Button>
                <Button variant="secondary" icon="arrow-up-right" @click="openReference">{{ t('library.reference') }}</Button>
              </template>
              <template v-else>
                <Button variant="secondary" @click="openVersions">{{ t('library.version') }} {{ selected.version }}</Button>
                <Button v-if="selected.access === 'edit'" variant="secondary" @click="moveScope">
                  {{ selected.scope === 'mine' ? t('library.moveToTeam') : t('library.moveToMine') }}
                </Button>
                <Button v-if="selected.access === 'edit'" variant="secondary" icon="pencil" @click="beginEdit">{{ t('library.edit') }}</Button>
                <span v-else class="kb-readonly">{{ t('library.readonly') }}</span>
                <Button variant="primary" icon="arrow-up-right" @click="openReference">{{ t('library.reference') }}</Button>
                <Button variant="danger" icon="trash" @click="confirmDelete">{{ t('library.delete') }}</Button>
              </template>
            </div>
          </header>
          <div class="kb-document-scroll">
            <article class="kb-document">
              <div class="kb-document-kicker">
                <strong>{{ editing ? t('library.editing') : t('library.preview') }}</strong>
                <span>·</span>
                <span>{{ typeLabel(selected) }}</span>
                <span>·</span>
                <span>{{ selected.local ? t('library.rawArtifact') : `v${selected.version} · ${displayMeta(selected)}` }}</span>
              </div>
              <input
                v-if="editing"
                v-model="editForm.title"
                class="kb-title-editor"
                :aria-label="t('library.titleField')"
              >
              <h1 v-else>{{ selected.title }}</h1>
              <div class="kb-doc-tags"><span v-for="tag in selected.tags" :key="tag">{{ tag }}</span></div>
              <div class="kb-source">
                <span>{{ t('library.source') }}</span>
                <strong>{{ sourceLabel(selected) }}</strong>
              </div>
              <div v-if="selectedFile && !editing" class="kb-file-preview">
                <div class="kb-file-preview-head">
                  <strong>{{ t('library.filePreview') }}</strong>
                  <Button variant="secondary" size="sm" @click="downloadSelectedFile">{{ t('library.fileDownload') }}</Button>
                </div>
                <p v-if="selectedIsLegacyDoc" class="kb-file-hint">{{ t('library.docLegacyHint') }}</p>
                <img v-else-if="selectedIsImage && previewUrl" class="kb-file-image" :src="previewUrl" :alt="selectedFile.fileName">
                <iframe
                  v-else-if="selectedIsPdf && previewUrl"
                  class="kb-file-frame"
                  :src="previewUrl"
                  :title="selectedFile.fileName"
                />
              </div>
              <textarea
                v-if="editing"
                v-model="editForm.body"
                class="kb-editor-body"
                spellcheck="false"
                :aria-label="t('library.bodyField')"
              />
              <pre v-else class="kb-document-text">{{ selected.body }}</pre>
            </article>
          </div>
        </template>
      </section>
    </div>

    <Dialog v-model:open="showCreate" :title="t('library.new')" size="md">
      <div class="kb-form">
        <label class="input-label" for="kb-new-title">{{ t('library.titleField') }}</label>
        <input id="kb-new-title" v-model="createForm.title" class="text-input" maxlength="120">
        <label class="input-label" for="kb-new-scope">{{ t('library.savePosition') }}</label>
        <select id="kb-new-scope" v-model="createForm.scope" class="text-input">
          <option value="mine">{{ t('library.scope.mine') }}</option>
          <option value="team">{{ t('library.scope.team') }}</option>
        </select>
        <label class="input-label" for="kb-new-body">{{ t('library.bodyField') }}</label>
        <textarea id="kb-new-body" v-model="createForm.body" class="text-input kb-new-body" />
        <div class="modal-footer">
          <Button variant="secondary" @click="showCreate = false">{{ t('common.cancel') }}</Button>
          <Button variant="primary" @click="submitCreate">{{ t('library.create') }}</Button>
        </div>
      </div>
    </Dialog>

    <Dialog v-model:open="showVersions" :title="t('library.version')" size="xl">
      <div v-if="selected" class="kb-version-top">
        <div><strong>{{ selected.title }}</strong><p>{{ t('library.versionHint') }}</p></div>
        <label for="kb-version-select">
          {{ t('library.compareVersion') }}
          <select id="kb-version-select" class="text-input" :value="versionTarget ?? versionCurrent" @change="onVersionChange">
            <option v-for="entry in versionList" :key="entry.version" :value="entry.version">
              v{{ entry.version }} · {{ entry.change }}
            </option>
          </select>
        </label>
      </div>
      <div class="kb-version-grid">
        <section>
          <header><strong>v{{ versionSelected?.version }} · {{ versionSelected?.version === versionCurrent ? t('library.currentVersion') : t('library.historyVersion') }}</strong></header>
          <h3>{{ versionSelected?.title }}</h3>
          <div class="kb-version-body">{{ versionSelected?.body }}</div>
        </section>
        <section>
          <header><strong>v{{ versionCurrent }} · {{ t('library.currentVersion') }}</strong></header>
          <h3>{{ selected?.title }}</h3>
          <div class="kb-version-body">{{ selected?.body }}</div>
        </section>
      </div>
    </Dialog>

    <Dialog v-model:open="showReference" :title="t('library.referenceTitle')" size="sm">
      <div class="kb-form">
        <p class="kb-hint">{{ selected?.title }} · v{{ selected?.version }}</p>
        <label class="input-label" for="kb-reference-target">{{ t('library.referenceTarget') }}</label>
        <select id="kb-reference-target" v-model="referenceTarget" class="text-input">
          <option value="current">{{ t('library.referenceCurrent') }}</option>
        </select>
        <p class="kb-hint">{{ t('library.referenceHint') }}</p>
        <div class="modal-footer">
          <Button variant="secondary" @click="showReference = false">{{ t('common.cancel') }}</Button>
          <Button variant="primary" @click="submitReference">{{ t('library.referenceConfirm') }}</Button>
        </div>
      </div>
    </Dialog>
  </main>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.kb-search:focus-within, .kb-title-editor:focus-visible, .kb-editor-body:focus-visible, .text-input:focus-visible { border-color: var(--color-accent); box-shadow: var(--p-focus-ring); }
.kb-nav :deep(.kb-asset-row:hover) { background: var(--color-hover); }
.kb-nav :deep(.kb-asset-row.active) { background: var(--color-accent-soft); color: var(--color-accent); }
.kb-nav :deep(.kb-file-icon) { background: var(--color-bg); color: var(--color-accent); }
.library-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.knowledge-shell { display: grid; grid-template-columns: 270px minmax(0, 1fr); width: 100%; height: 100%; min-height: 0; background: var(--color-bg); }
.kb-nav { display: flex; min-height: 0; flex-direction: column; border-right: 1px solid var(--color-line); background: var(--color-surface); }
.kb-nav-top { padding: 22px 18px 12px; }
.kb-nav-title { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.kb-nav-title h2 { font-size: 19px; margin: 0; }
.kb-mini-label { font-size: 10px; letter-spacing: 1px; color: var(--color-text-muted); }
.kb-search { display: flex; gap: 8px; align-items: center; padding: 8px 10px; background: var(--color-bg); border: 1px solid var(--color-line); border-radius: 8px; }
.kb-search :deep(svg) { width: 15px; height: 15px; }
.kb-search input { min-width: 0; width: 100%; background: transparent; border: 0; outline: 0; font: inherit; font-size: 12px; color: var(--color-text); }
.kb-nav-actions { padding: 0 12px 12px; display: grid; gap: 6px; }
.kb-nav-actions-row { display: flex; gap: 6px; }
.kb-nav-actions-row > button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; border: 0; background: transparent; color: var(--color-text); text-align: center; padding: 9px 8px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 12px; }
.kb-nav-actions-row > button:hover { background: var(--color-fill-1); }
.kb-nav-actions-row > button:disabled { opacity: 0.45; cursor: default; }
.kb-upload-input { display: none; }
.kb-upload-feedback { margin: 0 18px 8px; font-size: 11px; color: var(--color-text-muted); }
.kb-section-actions { display: flex; gap: 2px; }
.kb-file-preview { margin: 0 0 20px; padding: 12px; border: 1px solid var(--color-line); border-radius: 8px; background: var(--color-surface); }
.kb-file-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; font-size: 12px; }
.kb-file-hint { margin: 0 0 10px; font-size: 12px; color: var(--color-text-muted); line-height: 1.6; }
.kb-file-image { display: block; max-width: 100%; max-height: 480px; margin: 0 auto; border-radius: 6px; }
.kb-file-frame { width: 100%; height: 520px; border: 0; border-radius: 6px; background: var(--color-bg); }
.kb-nav-list { flex: 1; overflow: auto; padding: 0 10px 16px; }
.kb-nav-section { margin: 6px 0 20px; }
.kb-section-head { display: flex; align-items: center; justify-content: space-between; margin: 0 6px 6px; }
.kb-section-head > button { display: flex; gap: 7px; align-items: center; border: 0; background: transparent; color: var(--color-text-muted); font-size: 12px; cursor: pointer; }
.kb-count { font-size: 10px; }
.kb-section-empty, .kb-list-label { color: var(--color-text-muted); font-size: 11px; padding: 8px; }
.kb-list-label { display: flex; justify-content: space-between; }
.kb-pager { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 10px 4px 0; font-size: 10px; color: var(--color-text-muted); }
.kb-pager button { border: 1px solid var(--color-line); background: var(--color-bg); color: var(--color-text); border-radius: 5px; padding: 4px 8px; cursor: pointer; }
.kb-pager button:disabled { opacity: 0.45; cursor: default; }
.kb-hint { font-size: 12px; color: var(--color-text-muted); line-height: 1.7; margin: 0 0 10px; }
.kb-reader { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--color-bg); }
.kb-reader-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 60px; padding: 12px 22px; border-bottom: 1px solid var(--color-line); flex-wrap: wrap; }
.kb-breadcrumb { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--color-text-muted); min-width: 0; }
.kb-breadcrumb :deep(svg) { width: 16px; height: 16px; }
.kb-breadcrumb strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; font-weight: 500; color: var(--color-text); }
.kb-toolbar { display: flex; gap: 6px; flex-wrap: wrap; }
.kb-readonly { font-size: 10px; padding: 6px 8px; border: 1px solid var(--color-line); border-radius: 5px; color: var(--color-text-muted); }
.kb-document-scroll { background: var(--color-surface); overflow: auto; min-height: 0; flex: 1; }
.kb-document { max-width: 860px; margin: 0 auto; padding: 40px 44px 56px; background: var(--color-bg); box-shadow: 0 0 0 1px var(--color-line); }
.kb-document-kicker { display: flex; gap: 8px; flex-wrap: wrap; color: var(--color-text-muted); font-size: 10px; }
.kb-document-kicker strong { color: var(--color-text); font-weight: 500; }
.kb-document h1, .kb-title-editor { font-size: 30px; font-weight: 600; margin: 14px 0 18px; }
.kb-title-editor { display: block; width: 100%; background: transparent; border: 0; border-bottom: 1px solid var(--color-line); outline: 0; color: var(--color-text); }
.kb-doc-tags { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 18px; }
.kb-doc-tags span { font-size: 12px; padding: 4px 7px; border-radius: 4px; background: var(--color-accent-soft); color: var(--color-accent); }
.kb-source { display: grid; grid-template-columns: 48px 1fr; gap: 6px; padding: 12px 0 18px; border-bottom: 1px solid var(--color-line); margin-bottom: 24px; font-size: 11px; }
.kb-source span { color: var(--color-text-muted); }
.kb-source strong { font-weight: 400; overflow-wrap: anywhere; }
.kb-document-text { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 14px; line-height: 2; color: var(--color-text); margin: 0; }
.kb-editor-body { display: block; box-sizing: border-box; width: 100%; min-height: 420px; resize: vertical; padding: 16px; border: 1px solid var(--color-line); border-radius: 7px; background: var(--color-surface); color: var(--color-text); outline: 0; font: 14px/2 inherit; }
.kb-form { display: grid; gap: 6px; }
.input-label { font-size: 12px; font-weight: 600; margin-top: 12px; }
.text-input { border: 1px solid var(--color-line); background: var(--color-surface); color: var(--color-text); border-radius: 8px; padding: 9px 11px; font: inherit; width: 100%; box-sizing: border-box; }
.kb-new-body { min-height: 140px; resize: vertical; }
.modal-footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.kb-version-top { display: flex; justify-content: space-between; gap: 16px; align-items: center; margin-bottom: 16px; }
.kb-version-top p { font-size: 11px; color: var(--color-text-muted); margin: 6px 0 0; }
.kb-version-top label { font-size: 11px; }
.kb-version-top select { margin-top: 6px; max-width: 260px; }
.kb-version-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; max-height: 60vh; overflow: auto; }
.kb-version-grid section { border: 1px solid var(--color-line); border-radius: 8px; min-width: 0; }
.kb-version-grid header { padding: 10px 12px; border-bottom: 1px solid var(--color-line); font-size: 11px; }
.kb-version-grid h3 { font-size: 13px; margin: 14px 12px 8px; }
.kb-version-body { padding: 0 12px 20px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.9; color: var(--color-text-muted); }
@media (max-width: 900px) { .knowledge-shell { grid-template-columns: 200px minmax(0, 1fr); } .kb-document { padding: 24px 20px; } .kb-version-grid { grid-template-columns: 1fr; } }
</style>
