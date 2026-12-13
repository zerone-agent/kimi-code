<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { meetingsStore } from '@moonshot-ai/app-client/stores';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { Markdown } from '@moonshot-ai/app-markdown';
import { Button, Dialog, EmptyState, Icon, IconButton, SegmentedControl } from '@moonshot-ai/app-ui';
import {
  actionsOf,
  defaultMeetingServiceUrl,
  hasMeetingContent,
  meetingDownloadTargetId,
  meetingImportAccept,
  meetingImportExtensions,
  provenanceOf,
  readMeetingFile,
  transcriptOf,
} from '@moonshot-ai/app-client/lib';
import type { MeetingItem, MeetingPreviewTab } from '@moonshot-ai/app-client/lib';

const PAGE_SIZE = 10;

const props = defineProps<{ mobile?: boolean }>();
const emit = defineEmits<{ startConversation: [meeting: MeetingItem] }>();

const { t } = useKimiI18n();
const meetings = meetingsStore();

const searchInput = ref('');
const page = ref(1);
const showImport = ref(false);
const showConnect = ref(false);
const showSave = ref(false);
const showEdit = ref(false);
const showClear = ref(false);
const clearMode = ref<'empty' | 'server' | 'all'>('empty');
const importBusy = ref(false);
const importFeedback = ref('');
const connectToken = ref('');
const serviceUrl = ref(defaultMeetingServiceUrl);
const remember = ref(false);
const editBody = ref('');
const saveScope = ref<'mine' | 'team'>('mine');
const fileDraft = ref<{ title: string; body: string; minutes: string; segments?: MeetingItem['segments']; sourceFileName?: string; sourceFormat?: string } | null>(null);

const importForm = reactive({ title: '', type: 'transcript', body: '', minutes: '' });

const active = computed(() => meetings.active);
const filteredItems = computed(() => meetings.items.filter((item) => {
  const query = searchInput.value.trim().toLowerCase();
  return hasMeetingContent(item) && (!query || item.title.toLowerCase().includes(query));
}));
const totalPages = computed(() => Math.max(1, Math.ceil(filteredItems.value.length / PAGE_SIZE)));
const items = computed(() => {
  const start = (page.value - 1) * PAGE_SIZE;
  return filteredItems.value.slice(start, start + PAGE_SIZE);
});
const actions = computed(() => (active.value ? actionsOf(active.value) : []));
const transcript = computed(() => (active.value ? transcriptOf(active.value) : ''));
const tabOptions = computed(() => [
  { label: t('meeting.tab.minutes'), value: 'minutes' },
  { label: t('meeting.tab.transcript'), value: 'transcript' },
  { label: `${t('meeting.tab.actions')} ${actions.value.length}`, value: 'actions' },
]);
const dotClass = computed(() => `mt-connection-dot ${meetings.phase}`);
const pageLabel = computed(() => t('meeting.pageLabel', { page: page.value, total: totalPages.value }));
const syncProgressLabel = computed(() => {
  const progress = meetings.syncProgress;
  if (!progress || progress.total <= 0) return t('meeting.syncing');
  return `${t('meeting.syncProgress')} ${progress.current}/${progress.total}`;
});

watch([() => searchInput.value, () => filteredItems.value.length], () => {
  page.value = 1;
});

watch(totalPages, (total) => {
  if (page.value > total) page.value = total;
});

function setTab(value: string): void {
  meetings.setPreviewTab(value as MeetingPreviewTab);
}

function selectItem(id: string): void {
  meetings.select(id);
}

function openImport(): void {
  importForm.title = '';
  importForm.type = 'transcript';
  importForm.body = '';
  importForm.minutes = '';
  importFeedback.value = '';
  fileDraft.value = null;
  showImport.value = true;
}

async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importBusy.value = true;
  importFeedback.value = t('meeting.import.reading');
  try {
    const parsed = await readMeetingFile(file);
    fileDraft.value = parsed;
    importForm.title = parsed.title;
    importForm.body = parsed.body || parsed.minutes;
    importForm.minutes = parsed.minutes;
    importForm.type = parsed.body && parsed.minutes ? 'both' : parsed.minutes ? 'minutes' : 'transcript';
    importFeedback.value = t('meeting.import.readOk');
  } catch (error) {
    importFeedback.value = error instanceof Error ? error.message : t('meeting.import.readFail');
  } finally {
    importBusy.value = false;
  }
}

function submitImport(): void {
  if (!importForm.title.trim() || !importForm.body.trim()) return;
  meetings.importMeeting({
    title: importForm.title.trim(),
    body: importForm.body,
    minutes: importForm.minutes,
    kind: importForm.type === 'minutes' ? 'minutes' : 'transcript',
    segments: fileDraft.value?.segments,
    sourceFileName: fileDraft.value?.sourceFileName,
    sourceFormat: fileDraft.value?.sourceFormat,
  });
  showImport.value = false;
}

function openConnect(): void {
  connectToken.value = meetings.loadRememberedToken();
  serviceUrl.value = meetings.state.service.baseUrl || defaultMeetingServiceUrl;
  showConnect.value = true;
}

async function submitConnect(): Promise<void> {
  const baseUrl = serviceUrl.value.trim();
  const secret = connectToken.value.trim();
  if (!baseUrl) return;
  if (!secret) {
    if (typeof window !== 'undefined') window.alert(t('meeting.tokenRequired'));
    return;
  }
  showConnect.value = false;
  await meetings.connect(baseUrl, secret, remember.value);
  connectToken.value = '';
}

function openSave(): void {
  saveScope.value = active.value?.savedScope ?? 'mine';
  showSave.value = true;
}

function submitSave(): void {
  if (active.value) meetings.syncAssets(active.value, saveScope.value);
  showSave.value = false;
}

function openEdit(): void {
  editBody.value = active.value?.minutesMarkdown ?? active.value?.minutes ?? '';
  showEdit.value = true;
}

async function submitEdit(): Promise<void> {
  if (!active.value) return;
  const ok = await meetings.editMinutes(active.value.id, editBody.value);
  if (ok) showEdit.value = false;
}

async function review(): Promise<void> {
  if (!active.value) return;
  if (typeof window !== 'undefined' && !window.confirm(t('meeting.reviewConfirm'))) return;
  await meetings.review(active.value.id);
}

function confirmDelete(): void {
  const item = active.value;
  if (!item) return;
  if (typeof window !== 'undefined' && !window.confirm(t('meeting.deleteConfirm'))) return;
  void meetings.remove(item.id);
}

async function retry(): Promise<void> {
  if (active.value) await meetings.retry(active.value.id);
}

function startChat(): void {
  if (!active.value) return;
  if (!hasMeetingContent(active.value)) {
    if (typeof window !== 'undefined') window.alert(t('meeting.discussEmpty'));
    return;
  }
  emit('startConversation', active.value);
}

function download(kind: 'audio' | 'minutes'): void {
  const item = active.value;
  if (!item) return;
  if (kind === 'minutes') {
    const filename = `会议纪要_${item.title}.md`;
    if (meetings.downloadLocalMinutes(item, filename)) return;
    const id = meetingDownloadTargetId('minutes', item);
    if (!id) {
      if (typeof window !== 'undefined') window.alert(t('meeting.noMinutes'));
      return;
    }
    void meetings.download('minutes', id, filename);
    return;
  }
  const id = meetingDownloadTargetId('audio', item);
  if (!id) return;
  void meetings.download('audio', id, `${item.title}.ogg`);
}

function submitClear(): void {
  if (typeof window !== 'undefined' && !window.confirm(t('meeting.clearConfirm'))) return;
  void meetings.clearLocalHistory(clearMode.value).then(() => {
    showClear.value = false;
    page.value = 1;
  });
}

function prevPage(): void {
  if (page.value > 1) page.value -= 1;
}

function nextPage(): void {
  if (page.value < totalPages.value) page.value += 1;
}

onMounted(() => {
  void meetings.hydrate();
});
</script>

<template>
  <main class="meeting-main yanxu-theme yanxu-compact-page dashboard-main conversation-layout" :class="{ 'meeting-macos': props.mobile === false }">
    <div class="mt-shell" :class="{ 'mt-syncing': meetings.syncing }">
      <aside class="mt-list" :aria-label="t('meeting.title')">
        <div class="mt-list-head"><h2>{{ t('meeting.title') }}</h2></div>
        <div class="mt-entry-actions">
          <Button variant="primary" size="sm" icon="plus" :disabled="meetings.writesLocked" @click="openImport">{{ t('meeting.import') }}</Button>
          <IconButton :label="t('meeting.connect')" :tooltip="t('meeting.connect')" :disabled="meetings.writesLocked" @click="openConnect"><Icon name="link" /></IconButton>
          <IconButton :label="t('meeting.clearHistory')" :tooltip="t('meeting.clearHistory')" :disabled="meetings.writesLocked" @click="showClear = true"><Icon name="trash" /></IconButton>
        </div>
        <section class="mt-service-status" :class="meetings.phase" aria-live="polite">
          <span :class="dotClass" />
          <div>
            <strong>{{ meetings.syncing ? syncProgressLabel : meetings.statusLabel }}</strong>
            <small>{{ meetings.state.service.lastSync ? `${t('meeting.lastSync')} ${meetings.state.service.lastSync}` : t('meeting.connectHint') }}</small>
          </div>
          <button
            v-if="meetings.state.service.enabled"
            type="button"
            class="mt-sync-btn"
            :class="{ spinning: meetings.syncing }"
            :aria-label="t('meeting.syncNow')"
            :disabled="meetings.syncing"
            @click="meetings.syncNow()"
          >↻</button>
        </section>
        <div v-if="meetings.syncing" class="mt-sync-bar" aria-hidden="true"><span /></div>
        <p v-if="meetings.syncError" class="mt-sync-error">{{ meetings.syncError }}</p>
        <label class="mt-search">
          <Icon name="search" size="sm" aria-hidden="true" />
          <input v-model="searchInput" type="search" :placeholder="t('meeting.searchPlaceholder')" :aria-label="t('meeting.searchPlaceholder')">
        </label>
        <p class="mt-list-label">{{ t('meeting.recent') }} · {{ filteredItems.length }}</p>
        <div class="mt-meeting-list">
          <button
            v-for="item in items"
            :key="item.id"
            type="button"
            class="mt-list-item"
            :class="{ active: active?.id === item.id }"
            @click="selectItem(item.id)"
          >
            <strong :title="item.title">{{ item.title }}</strong>
            <small :title="[item.date, provenanceOf(item), item.savedAssetId ? t('meeting.savedInLibrary') : ''].filter(Boolean).join(' · ')">
              {{ item.date }} · {{ provenanceOf(item) }}<template v-if="item.savedAssetId"> · {{ t('meeting.savedInLibrary') }}</template>
            </small>
          </button>
          <p v-if="!items.length" class="mt-muted">{{ t('meeting.noMatch') }}</p>
        </div>
        <div v-if="filteredItems.length > PAGE_SIZE" class="mt-pager">
          <button type="button" :disabled="page <= 1" @click="prevPage">{{ t('common.prevPage') }}</button>
          <span>{{ pageLabel }}</span>
          <button type="button" :disabled="page >= totalPages" @click="nextPage">{{ t('common.nextPage') }}</button>
        </div>
      </aside>

      <section class="mt-workspace">
        <p v-if="meetings.syncing" class="mt-sync-banner" aria-live="polite">{{ syncProgressLabel }} · {{ t('meeting.syncReadOnly') }}</p>
        <template v-if="!active">
          <EmptyState size="lg" :title="t('meeting.emptyTitle')" :hint="t('meeting.emptyDesc')">
            <template #icon><Icon name="microphone" size="lg" /></template>
          </EmptyState>
        </template>
        <template v-else>
          <header class="mt-meeting-head">
            <div>
              <h1>{{ active.title }}</h1>
              <p>
                {{ active.date }}
                <span v-if="active.sourceFileName"> · {{ active.sourceFileName }}</span>
                <span v-if="active.savedAssetId" class="mt-status">{{ t('meeting.savedInLibrary') }}</span>
              </p>
            </div>
            <div class="mt-head-actions">
              <Button variant="secondary" size="sm" icon="download" :disabled="meetings.writesLocked" @click="download('minutes')">{{ t('meeting.exportMinutes') }}</Button>
              <Button variant="secondary" size="sm" icon="settings" :disabled="meetings.writesLocked" @click="openSave">{{ t('meeting.saveSettings') }}</Button>
            </div>
          </header>
          <nav class="mt-preview-tabs" :aria-label="t('meeting.content')">
            <SegmentedControl :model-value="meetings.previewTab" :options="tabOptions" @update:model-value="setTab" />
          </nav>
          <div class="mt-document-scroll">
            <div class="mt-document-wrap">
              <p v-if="active.warning" class="mt-warning">{{ active.warning }}</p>

              <article v-if="meetings.previewTab === 'minutes'" class="mt-document">
                <Markdown v-if="active.minutes" :text="active.minutes" />
                <EmptyState v-else :title="t('meeting.noMinutes')" :hint="t('meeting.noMinutesHint')">
                  <Button variant="secondary" @click="setTab('transcript')">{{ t('meeting.tab.transcript') }}</Button>
                </EmptyState>
              </article>

              <article v-else-if="meetings.previewTab === 'transcript'" class="mt-document">
                <pre class="mt-transcript">{{ transcript || t('meeting.noTranscript') }}</pre>
              </article>

              <article v-else class="mt-document">
                <p class="mt-document-label">{{ t('meeting.actions') }} · {{ actions.length }}</p>
                <h2>{{ t('meeting.actionsTitle') }}</h2>
                <section v-for="(action, index) in actions" :key="index" class="mt-preview-action">
                  <span>{{ String(index + 1).padStart(2, '0') }}</span>
                  <div><h3>{{ action.text }}</h3><p>{{ action.owner }} · {{ action.due }}</p></div>
                </section>
                <p v-if="!actions.length" class="mt-muted">{{ t('meeting.noActions') }}</p>
              </article>

              <div class="mt-work-actions">
                <Button variant="primary" size="sm" icon="message" :disabled="meetings.writesLocked" @click="startChat">{{ t('meeting.discuss') }}</Button>
                <template v-if="active.kind === 'server'">
                  <Button v-if="active.minutes" variant="secondary" size="sm" icon="pencil" :disabled="meetings.writesLocked" @click="openEdit">{{ t('meeting.editMinutes') }}</Button>
                  <Button v-if="!active.reviewed && active.reviewKey" variant="secondary" size="sm" icon="check" :disabled="meetings.writesLocked" @click="review">{{ t('meeting.review') }}</Button>
                  <Button v-if="active.state === 'failed'" variant="secondary" size="sm" :disabled="meetings.writesLocked" @click="retry">{{ t('meeting.retry') }}</Button>
                  <Button variant="secondary" size="sm" icon="download" :disabled="meetings.writesLocked" @click="download('audio')">{{ t('meeting.downloadAudio') }}</Button>
                  <Button variant="danger" size="sm" icon="trash" :disabled="meetings.writesLocked" @click="confirmDelete">{{ t('meeting.delete') }}</Button>
                </template>
              </div>
            </div>
          </div>
        </template>
      </section>
    </div>

    <Dialog v-model:open="showImport" :title="t('meeting.import')" size="md">
      <div class="mt-form">
        <p class="mt-hint">{{ t('meeting.importHint') }}</p>
        <label class="mt-file-drop">
          <strong>{{ t('meeting.chooseFile') }}</strong>
          <span>{{ t('meeting.formatHint') }} {{ meetingImportExtensions.map((ext) => `.${ext}`).join('、') }} · 10 MB</span>
          <input type="file" :accept="meetingImportAccept" :disabled="importBusy" @change="onFile">
        </label>
        <p class="mt-feedback">{{ importFeedback }}</p>
        <label class="input-label" for="mt-import-title">{{ t('meeting.titleField') }}</label>
        <input id="mt-import-title" v-model="importForm.title" class="text-input" maxlength="160">
        <label class="input-label" for="mt-import-type">{{ t('meeting.contentType') }}</label>
        <select id="mt-import-type" v-model="importForm.type" class="text-input">
          <option value="transcript">{{ t('meeting.type.transcript') }}</option>
          <option value="minutes">{{ t('meeting.type.minutes') }}</option>
          <option value="both" disabled>{{ t('meeting.type.both') }}</option>
        </select>
        <label class="input-label" for="mt-import-body">{{ t('meeting.bodyField') }}</label>
        <textarea id="mt-import-body" v-model="importForm.body" class="text-input mt-import-text" rows="8" maxlength="100000" />
        <div class="modal-footer">
          <Button variant="secondary" @click="showImport = false">{{ t('common.cancel') }}</Button>
          <Button variant="primary" :disabled="importBusy" @click="submitImport">{{ t('meeting.importAndPreview') }}</Button>
        </div>
      </div>
    </Dialog>

    <Dialog v-model:open="showConnect" :title="t('meeting.connect')" size="md">
      <div class="mt-form">
        <p class="mt-hint">{{ t('meeting.connectHint') }}</p>
        <label class="input-label" for="mt-service-url">{{ t('meeting.serviceUrl') }}</label>
        <input id="mt-service-url" v-model="serviceUrl" class="text-input" type="url" autocomplete="off" spellcheck="false">
        <label class="input-label" for="mt-service-token">{{ t('meeting.adminToken') }}</label>
        <input id="mt-service-token" v-model="connectToken" class="text-input" type="password" autocomplete="off">
        <label class="mt-remember"><input v-model="remember" type="checkbox"> {{ t('meeting.rememberToken') }}</label>
        <p class="mt-hint">{{ t('meeting.tokenHint') }}</p>
        <div class="modal-footer">
          <Button v-if="meetings.state.service.enabled" variant="secondary" @click="showConnect = false; meetings.disconnect()">{{ t('meeting.disconnect') }}</Button>
          <Button variant="secondary" @click="showConnect = false">{{ t('common.cancel') }}</Button>
          <Button variant="primary" :disabled="!connectToken.trim()" @click="submitConnect">{{ t('meeting.connectAndFetch') }}</Button>
        </div>
      </div>
    </Dialog>

    <Dialog v-model:open="showSave" :title="t('meeting.saveSettings')" size="sm">
      <div class="mt-form">
        <label class="input-label" for="mt-save-scope">{{ t('meeting.savePosition') }}</label>
        <select id="mt-save-scope" v-model="saveScope" class="text-input">
          <option value="mine">{{ t('library.scope.mine') }}</option>
          <option value="team">{{ t('library.scope.team') }}</option>
        </select>
        <p class="mt-hint">{{ t('meeting.saveHint') }}</p>
        <div class="modal-footer">
          <Button variant="primary" @click="submitSave">{{ t('common.save') }}</Button>
        </div>
      </div>
    </Dialog>

    <Dialog v-model:open="showEdit" :title="t('meeting.editMinutes')" size="lg">
      <div class="mt-form">
        <textarea v-model="editBody" class="text-input mt-edit-text" spellcheck="false" />
        <div class="modal-footer">
          <Button variant="secondary" @click="showEdit = false">{{ t('common.cancel') }}</Button>
          <Button variant="primary" @click="submitEdit">{{ t('common.save') }}</Button>
        </div>
      </div>
    </Dialog>

    <Dialog v-model:open="showClear" :title="t('meeting.clearHistory')" size="sm">
      <div class="mt-form">
        <p class="mt-hint">{{ t('meeting.clearHint') }}</p>
        <label class="input-label" for="mt-clear-mode">{{ t('meeting.clearHistory') }}</label>
        <select id="mt-clear-mode" v-model="clearMode" class="text-input">
          <option value="empty">{{ t('meeting.clearEmpty') }}</option>
          <option value="server">{{ t('meeting.clearServer') }}</option>
          <option value="all">{{ t('meeting.clearAll') }}</option>
        </select>
        <div class="modal-footer">
          <Button variant="secondary" @click="showClear = false">{{ t('common.cancel') }}</Button>
          <Button variant="danger" @click="submitClear">{{ t('meeting.clearHistory') }}</Button>
        </div>
      </div>
    </Dialog>
  </main>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.mt-search:focus-within, .text-input:focus-visible { border-color: var(--color-accent); box-shadow: var(--p-focus-ring); }
.meeting-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.mt-shell { display: grid; grid-template-columns: 250px minmax(0, 1fr); height: 100%; min-height: 0; text-align: left; position: relative; }
.mt-list { padding: 14px var(--yanxu-page-gutter); min-width: 0; overflow-y: auto; border-right: 1px solid var(--color-line); background: var(--color-surface); }
.mt-list-head { margin-bottom: 12px; }
.mt-list-head h2 { font-size: 18px; font-weight: 600; margin: 0; }
.mt-entry-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.mt-entry-actions :deep(.ui-icon-button) { border: 1px solid var(--color-line); border-radius: var(--yanxu-control-radius); background: var(--color-bg); }
.mt-entry-actions :deep(.ui-icon-button:hover) { background: var(--color-hover); }
.mt-service-status { display: flex; align-items: center; gap: 8px; padding: 9px; border-radius: var(--yanxu-card-radius); background: var(--color-fill-1); margin-bottom: 10px; }
.mt-connection-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--color-text-faint); flex: none; }
.mt-connection-dot.connected { background: var(--color-success); }
.mt-connection-dot.error { background: var(--color-danger); }
.mt-connection-dot.syncing, .mt-connection-dot.connecting { background: var(--color-warning); animation: mt-pulse 1s ease-in-out infinite; }
.mt-service-status strong { display: block; font-size: 11px; font-weight: 500; }
.mt-service-status small { display: block; font-size: 9px; color: var(--color-text-muted); margin-top: 2px; }
.mt-sync-btn { margin-left: auto; border: 0; background: transparent; font-size: 17px; color: var(--color-text); cursor: pointer; }
.mt-sync-btn.spinning { animation: mt-spin 1s linear infinite; }
.mt-sync-bar { height: 2px; background: var(--color-line); margin: 0 0 10px; overflow: hidden; border-radius: 999px; }
.mt-sync-bar span { display: block; height: 100%; width: 40%; background: var(--color-warning); animation: mt-bar 1.2s ease-in-out infinite; }
.mt-sync-error { font-size: 10px; color: var(--color-danger); margin: 0 4px 10px; overflow-wrap: anywhere; }
.mt-search { display: flex; align-items: center; gap: 6px; box-sizing: border-box; min-height: var(--yanxu-control-height); padding: 0 10px; border: 1px solid var(--color-line); border-radius: var(--yanxu-control-radius); background: var(--color-bg); color: var(--color-text-muted); margin-bottom: 10px; }
.mt-search :deep(svg) { flex: none; }
.mt-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--color-text); font: inherit; font-size: 13px; }
.mt-list-label { font-size: 12px; color: var(--color-text-muted); margin: 0 6px 8px; }
.mt-meeting-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
.mt-list-item { display: block; width: 100%; min-width: 0; text-align: left; box-sizing: border-box; height: 44px; padding: 4px 8px; border-radius: var(--yanxu-control-radius); border: 0; background: transparent; color: var(--color-text); cursor: pointer; }
.mt-list-item:hover { background: var(--color-hover); }
.mt-list-item.active { background: var(--color-accent-soft); color: var(--color-accent); }
.mt-list-item strong, .mt-list-item small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mt-list-item strong { font-size: 13px; font-weight: 500; line-height: 18px; }
.mt-list-item small { font-variant-numeric: tabular-nums; font-size: 11px; line-height: 16px; color: var(--color-text-muted); }
.mt-pager { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 12px 4px 0; font-size: 10px; color: var(--color-text-muted); }
.mt-pager button { border: 1px solid var(--color-line); background: var(--color-bg); color: var(--color-text); border-radius: 5px; padding: 4px 8px; cursor: pointer; }
.mt-pager button:disabled { opacity: 0.45; cursor: default; }
.mt-muted { font-size: 12px; color: var(--color-text-muted); }
.mt-workspace { display: flex; flex-direction: column; min-width: 0; min-height: 0; position: relative; }
.mt-sync-banner { margin: 0; padding: 8px 14px; border-bottom: 1px solid var(--color-line); background: color-mix(in srgb, var(--color-warning) 12%, var(--color-bg)); color: var(--color-text-2); font-size: 11px; }
.mt-meeting-head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; padding: 14px 16px 10px; border-bottom: 1px solid var(--color-line); flex: none; }
.mt-meeting-head > div:first-child { flex: 1 1 300px; min-width: 0; }
.mt-meeting-head h1 { font-size: 20px; font-weight: 600; line-height: 1.35; margin: 0 0 6px; overflow-wrap: anywhere; }
.mt-meeting-head > div > p:last-child { font-size: 11px; color: var(--color-text-muted); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 0; }
.mt-status { color: var(--color-accent); font-size: 11px; padding: 2px 6px; border-radius: 4px; background: var(--color-accent-soft); }
.mt-head-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.mt-preview-tabs { padding: 6px 16px; border-bottom: 1px solid var(--color-line); flex: none; }
.mt-preview-tabs :deep(.ui-seg__item.is-on) { background: var(--color-accent-soft); color: var(--color-accent); }
.mt-document-scroll { background: var(--color-surface); overflow: auto; min-height: 0; flex: 1; }
.mt-document-wrap { box-sizing: border-box; max-width: var(--yanxu-page-width); margin: 0 auto; padding: 12px var(--yanxu-page-gutter) 32px; }
.mt-warning { margin: 0 0 8px; font-size: 12px; color: var(--color-warning); background: var(--color-warning-soft); padding: 10px 12px; border-radius: 6px; }
.mt-document { padding: 16px clamp(14px, 3vw, 24px) 20px; border: 1px solid var(--color-line); border-radius: var(--yanxu-card-radius); background: var(--color-bg); }
.mt-document { min-width: 0; overflow-wrap: anywhere; }
.mt-transcript { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 14px; line-height: 1.65; }
.mt-document-label { font-size: 10px; color: var(--color-text-muted); margin: 0 0 8px; }
.mt-document h2 { font-size: 22px; font-weight: 600; margin: 0 0 12px; }
.mt-preview-action { display: flex; gap: 14px; padding: 16px 0; border-top: 1px solid var(--color-line); }
.mt-preview-action > span { font-size: 12px; color: var(--color-text-muted); }
.mt-preview-action h3 { font-size: 13px; margin: 0 0 6px; font-weight: 500; }
.mt-preview-action p { font-size: 11px; color: var(--color-text-muted); margin: 0; }
.mt-work-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
.mt-form { display: grid; gap: 6px; }
.mt-hint { font-size: 12px; color: var(--color-text-muted); line-height: 1.7; margin: 0 0 10px; }
.mt-file-drop { display: flex; flex-direction: column; gap: 6px; padding: 16px; border: 1px dashed var(--color-line); border-radius: 8px; }
.mt-file-drop strong { font-size: 13px; }
.mt-file-drop span { font-size: 10px; color: var(--color-text-muted); }
.mt-feedback { font-size: 11px; color: var(--color-text-muted); min-height: 16px; }
.input-label { font-size: 12px; font-weight: 600; margin-top: 10px; }
.text-input { border: 1px solid var(--color-line); background: var(--color-bg); color: var(--color-text); border-radius: 8px; padding: 9px 11px; font: inherit; width: 100%; box-sizing: border-box; }
.mt-import-text, .mt-edit-text { min-height: 150px; resize: vertical; }
.mt-edit-text { min-height: 360px; }
.mt-remember { display: flex; gap: 8px; align-items: center; font-size: 12px; margin-top: 12px; }
.modal-footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
@keyframes mt-spin { to { transform: rotate(360deg); } }
@keyframes mt-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
@keyframes mt-bar { 0% { transform: translateX(-100%); } 100% { transform: translateX(350%); } }
@media (max-width: 900px) { .mt-shell { grid-template-columns: 200px minmax(0, 1fr); } }
</style>
