<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { meetingsStore } from '@moonshot-ai/app-client/stores';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { Button, Dialog, EmptyState, Icon, SegmentedControl } from '@moonshot-ai/app-ui';
import {
  actionsOf,
  defaultMeetingServiceUrl,
  meetingImportAccept,
  meetingImportExtensions,
  provenanceOf,
  readMeetingFile,
  transcriptOf,
} from '@moonshot-ai/app-client/lib';
import type { MeetingItem, MeetingPreviewTab } from '@moonshot-ai/app-client/lib';

const props = defineProps<{ mobile?: boolean }>();
const emit = defineEmits<{ navigateWorkspace: [assetId?: string]; startConversation: [meeting: MeetingItem] }>();

const { t } = useKimiI18n();
const meetings = meetingsStore();

const searchInput = ref('');
const showImport = ref(false);
const showConnect = ref(false);
const showSave = ref(false);
const showEdit = ref(false);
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
const items = computed(() => meetings.items.filter((item) => {
  const query = searchInput.value.trim().toLowerCase();
  return !query || item.title.toLowerCase().includes(query);
}));
const actions = computed(() => (active.value ? actionsOf(active.value) : []));
const transcript = computed(() => (active.value ? transcriptOf(active.value) : ''));
const tabOptions = computed(() => [
  { label: t('meeting.tab.minutes'), value: 'minutes' },
  { label: t('meeting.tab.transcript'), value: 'transcript' },
  { label: `${t('meeting.tab.actions')} ${actions.value.length}`, value: 'actions' },
]);
const dotClass = computed(() => `mt-connection-dot ${meetings.phase}`);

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
  if (!baseUrl) return;
  showConnect.value = false;
  await meetings.connect(baseUrl, connectToken.value, remember.value);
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
  if (active.value) await meetings.review(active.value.id);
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

function openAsset(): void {
  emit('navigateWorkspace', active.value?.savedAssetId);
}

function openTranscriptAsset(): void {
  emit('navigateWorkspace', active.value?.transcriptAssetId);
}

function startChat(): void {
  if (active.value) emit('startConversation', active.value);
}

function download(kind: 'audio' | 'minutes'): void {
  const item = active.value;
  if (!item) return;
  const id = item.recordingId ?? item.remoteId;
  if (!id) return;
  const suffix = kind === 'audio' ? `${item.title}.ogg` : `会议纪要_${item.title}.md`;
  void meetings.download(kind, id, suffix);
}

onMounted(() => {
  meetings.pause();
  void meetings.hydrate();
});
</script>

<template>
  <main class="meeting-main dashboard-main conversation-layout" :class="{ 'meeting-macos': props.mobile === false }">
    <div class="mt-shell">
      <aside class="mt-list" :aria-label="t('meeting.title')">
        <div class="mt-list-head"><h2>{{ t('meeting.title') }}</h2><button type="button" aria-label="导入会议" @click="openImport">＋</button></div>
        <div class="mt-entry-actions">
          <button type="button" @click="openImport">＋ {{ t('meeting.import') }}</button>
          <button type="button" @click="openConnect">⌁ {{ t('meeting.connect') }}</button>
        </div>
        <section class="mt-service-status" :class="meetings.phase" aria-live="polite">
          <span :class="dotClass" />
          <div>
            <strong>{{ meetings.statusLabel }}</strong>
            <small>{{ meetings.state.service.lastSync ? `${t('meeting.lastSync')} ${meetings.state.service.lastSync}` : t('meeting.connectHint') }}</small>
          </div>
          <button v-if="meetings.state.service.enabled" type="button" :aria-label="t('meeting.syncNow')" :disabled="meetings.phase === 'syncing'" @click="meetings.syncNow()">↻</button>
        </section>
        <p v-if="meetings.syncError" class="mt-sync-error">{{ meetings.syncError }}</p>
        <input v-model="searchInput" class="mt-search" :placeholder="t('meeting.searchPlaceholder')" :aria-label="t('meeting.searchPlaceholder')">
        <p class="mt-list-label">{{ t('meeting.recent') }} · {{ items.length }}</p>
        <div class="mt-meeting-list">
          <button
            v-for="item in items"
            :key="item.id"
            type="button"
            class="mt-list-item"
            :class="{ active: active?.id === item.id }"
            @click="selectItem(item.id)"
          >
            <strong>{{ item.title }}</strong>
            <span>{{ item.date }}</span>
            <small>{{ provenanceOf(item) }} · {{ item.minutes ? t('meeting.hasMinutes') : t('meeting.hasTranscript') }}</small>
          </button>
          <p v-if="!items.length" class="mt-muted">{{ t('meeting.noMatch') }}</p>
        </div>
        <p class="mt-local-note">{{ t('meeting.localNote') }}</p>
      </aside>

      <section class="mt-workspace">
        <template v-if="!active">
          <EmptyState size="lg" :title="t('meeting.emptyTitle')" :hint="t('meeting.emptyDesc')">
            <template #icon><Icon name="microphone" size="lg" /></template>
          </EmptyState>
        </template>
        <template v-else>
          <header class="mt-meeting-head">
            <div>
              <p class="mt-eyebrow">{{ provenanceOf(active) }} · {{ t('meeting.preview') }}</p>
              <h1>{{ active.title }}</h1>
              <p>
                {{ active.date }}
                <span v-if="active.sourceFileName"> · {{ active.sourceFileName }}</span>
                <span class="mt-status">{{ active.minutes ? t('meeting.hasMinutes') : t('meeting.hasTranscript') }}</span>
              </p>
            </div>
            <div class="mt-head-actions">
              <Button variant="secondary" size="sm" icon="download" @click="download('minutes')">{{ t('meeting.exportMinutes') }}</Button>
              <Button variant="secondary" size="sm" icon="settings" @click="openSave">{{ t('meeting.saveSettings') }}</Button>
            </div>
          </header>
          <nav class="mt-preview-tabs" :aria-label="t('meeting.content')">
            <SegmentedControl :model-value="meetings.previewTab" :options="tabOptions" @update:model-value="setTab" />
          </nav>
          <div class="mt-document-scroll">
            <div class="mt-document-wrap">
              <div v-if="active.savedAssetId || active.transcriptAssetId" class="mt-auto-saved">
                <span>✓ {{ t('meeting.autoSaved') }}</span>
                <div>
                  <button v-if="active.transcriptAssetId" type="button" @click="openTranscriptAsset">{{ t('meeting.viewTranscript') }} ↗</button>
                  <button v-if="active.savedAssetId" type="button" @click="openAsset">{{ t('meeting.viewMinutes') }} ↗</button>
                </div>
              </div>
              <p v-if="active.warning" class="mt-warning">{{ active.warning }}</p>

              <article v-if="meetings.previewTab === 'minutes'" class="mt-document">
                <template v-if="active.minutes">
                  <p class="mt-document-label">{{ t('meeting.minutes') }}</p>
                  <h2>{{ active.title }}</h2>
                  <pre class="kb-document-text">{{ active.minutes }}</pre>
                </template>
                <EmptyState v-else :title="t('meeting.noMinutes')" :hint="t('meeting.noMinutesHint')">
                  <Button variant="secondary" @click="setTab('transcript')">{{ t('meeting.tab.transcript') }}</Button>
                </EmptyState>
              </article>

              <article v-else-if="meetings.previewTab === 'transcript'" class="mt-document">
                <p class="mt-document-label">{{ t('meeting.transcriptLabel') }}</p>
                <h2>{{ active.title }}</h2>
                <pre class="kb-document-text">{{ transcript || t('meeting.noTranscript') }}</pre>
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
                <Button variant="primary" size="sm" icon="message" @click="startChat">{{ t('meeting.discuss') }}</Button>
                <template v-if="active.kind === 'server'">
                  <Button v-if="active.minutes" variant="secondary" size="sm" icon="pencil" @click="openEdit">{{ t('meeting.editMinutes') }}</Button>
                  <Button v-if="!active.reviewed && active.reviewKey" variant="secondary" size="sm" icon="check" @click="review">{{ t('meeting.review') }}</Button>
                  <Button v-if="active.state === 'failed'" variant="secondary" size="sm" @click="retry">{{ t('meeting.retry') }}</Button>
                  <Button variant="secondary" size="sm" icon="download" @click="download('audio')">{{ t('meeting.downloadAudio') }}</Button>
                  <Button variant="danger" size="sm" icon="trash" @click="confirmDelete">{{ t('meeting.delete') }}</Button>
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
          <Button variant="primary" @click="submitConnect">{{ t('meeting.connectAndFetch') }}</Button>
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
  </main>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.meeting-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.mt-shell { display: grid; grid-template-columns: 250px minmax(0, 1fr); height: 100%; min-height: 0; text-align: left; }
.mt-list { padding: 20px 14px; min-width: 0; overflow: auto; border-right: 1px solid var(--color-border); background: var(--color-bg-1); }
.mt-list-head { display: flex; justify-content: space-between; align-items: center; padding: 0 6px 14px; }
.mt-list-head h2 { font-size: 18px; margin: 0; }
.mt-list-head button { font-size: 22px; color: var(--color-text-muted); border: 0; background: transparent; cursor: pointer; }
.mt-entry-actions { display: grid; gap: 6px; margin-bottom: 12px; }
.mt-entry-actions button { padding: 8px 10px; border: 1px solid var(--color-border); border-radius: 7px; background: var(--color-bg-body); text-align: left; font-size: 12px; color: var(--color-text); cursor: pointer; }
.mt-entry-actions button:hover { background: var(--color-fill-1); }
.mt-service-status { display: flex; align-items: center; gap: 8px; padding: 9px; border-radius: 7px; background: var(--color-fill-1); margin-bottom: 10px; }
.mt-connection-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--color-text-faint); flex: none; }
.mt-connection-dot.connected { background: #4b8965; }
.mt-connection-dot.error { background: #c1825c; }
.mt-connection-dot.syncing, .mt-connection-dot.connecting { background: #9f9856; }
.mt-service-status strong { display: block; font-size: 11px; font-weight: 500; }
.mt-service-status small { display: block; font-size: 9px; color: var(--color-text-muted); margin-top: 2px; }
.mt-service-status button { margin-left: auto; border: 0; background: transparent; font-size: 17px; color: var(--color-text); cursor: pointer; }
.mt-sync-error { font-size: 10px; color: #c1825c; margin: 0 4px 10px; overflow-wrap: anywhere; }
.mt-search { width: 100%; box-sizing: border-box; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-bg-body); padding: 8px 10px; font-size: 11px; color: var(--color-text); margin-bottom: 14px; }
.mt-list-label { font-size: 10px; color: var(--color-text-muted); margin: 0 6px 8px; }
.mt-meeting-list { display: grid; gap: 5px; }
.mt-list-item { display: block; width: 100%; text-align: left; padding: 10px; border-radius: 7px; border: 0; background: transparent; color: var(--color-text); cursor: pointer; }
.mt-list-item:hover { background: var(--color-fill-1); }
.mt-list-item.active { background: var(--color-fill-2, var(--color-fill-1)); }
.mt-list-item strong { display: block; font-size: 12px; font-weight: 500; }
.mt-list-item span, .mt-list-item small { display: block; font-size: 10px; color: var(--color-text-muted); }
.mt-muted { font-size: 12px; color: var(--color-text-muted); }
.mt-local-note { font-size: 10px; color: var(--color-text-muted); border-top: 1px solid var(--color-border); margin: 20px 6px 0; padding-top: 14px; line-height: 1.7; }
.mt-workspace { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.mt-meeting-head { padding: 22px 28px 18px; border-bottom: 1px solid var(--color-border); flex: none; }
.mt-eyebrow { font-size: 10px; color: var(--color-text-muted); letter-spacing: 1px; margin: 0 0 8px; }
.mt-meeting-head h1 { font-size: 23px; margin: 0 0 8px; }
.mt-meeting-head > div > p:last-child { font-size: 11px; color: var(--color-text-muted); display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 0; }
.mt-status { font-size: 9px; padding: 2px 6px; border-radius: 4px; background: var(--color-fill-1); }
.mt-head-actions { display: flex; gap: 8px; margin-top: 12px; }
.mt-preview-tabs { padding: 0 28px; border-bottom: 1px solid var(--color-border); flex: none; }
.mt-document-scroll { overflow: auto; min-height: 0; flex: 1; }
.mt-document-wrap { max-width: 1000px; margin: 0 auto; padding: 22px 28px 44px; }
.mt-auto-saved { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; background: var(--color-fill-1); border-radius: 6px; padding: 9px 12px; margin-bottom: 16px; font-size: 10px; }
.mt-auto-saved button { border: 0; background: transparent; color: var(--color-text); font-size: 10px; cursor: pointer; margin-left: 10px; }
.mt-warning { font-size: 11px; color: #c1825c; background: var(--color-fill-1); padding: 10px 12px; border-radius: 6px; }
.mt-document { padding: 30px 36px 40px; border: 1px solid var(--color-border); border-radius: 9px; min-height: 320px; background: var(--color-bg-body); }
.mt-document-label { font-size: 10px; color: var(--color-text-muted); margin: 0 0 8px; }
.mt-document h2 { font-size: 24px; margin: 0 0 22px; }
.mt-preview-action { display: flex; gap: 14px; padding: 16px 0; border-top: 1px solid var(--color-border); }
.mt-preview-action > span { font-size: 12px; color: var(--color-text-muted); }
.mt-preview-action h3 { font-size: 13px; margin: 0 0 6px; font-weight: 500; }
.mt-preview-action p { font-size: 11px; color: var(--color-text-muted); margin: 0; }
.mt-work-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
.mt-form { display: grid; gap: 6px; }
.mt-hint { font-size: 12px; color: var(--color-text-muted); line-height: 1.7; margin: 0 0 10px; }
.mt-file-drop { display: flex; flex-direction: column; gap: 6px; padding: 16px; border: 1px dashed var(--color-border); border-radius: 8px; }
.mt-file-drop strong { font-size: 13px; }
.mt-file-drop span { font-size: 10px; color: var(--color-text-muted); }
.mt-feedback { font-size: 11px; color: var(--color-text-muted); min-height: 16px; }
.input-label { font-size: 12px; font-weight: 600; margin-top: 10px; }
.text-input { border: 1px solid var(--color-border); background: var(--color-bg-body); color: var(--color-text); border-radius: 8px; padding: 9px 11px; font: inherit; width: 100%; box-sizing: border-box; }
.mt-import-text, .mt-edit-text { min-height: 150px; resize: vertical; }
.mt-edit-text { min-height: 360px; }
.mt-remember { display: flex; gap: 8px; align-items: center; font-size: 12px; margin-top: 12px; }
.modal-footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
@media (max-width: 900px) { .mt-shell { grid-template-columns: 200px minmax(0, 1fr); } }
</style>
