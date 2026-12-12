<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Banner, Button, Checkbox, Field, Icon, Input, SegmentedControl, Select, Spinner } from '@moonshot-ai/app-ui';
import { PluginIcon } from '@moonshot-ai/app-components';
import { isReadyEnvironment } from './defaults';
import { HostedChatRequestError, hostedChatApi, type HostedCapabilitySelection } from './api';
import type { HostedAgentEditor, HostedChatSetup } from './setup';

const props = defineProps<{ setup: HostedChatSetup }>();
const emit = defineEmits<{ openDraft: []; configureCredentials: [] }>();
const { t } = useI18n();
const {
  config, loadingConfig, configError, loadConfig, agentId, agentOptions, environmentId, agentEditors, submitting,
} = props.setup;

const editingAgentId = ref(config.value ? agentId.value : '');
const catalog = ref<'skills' | 'plugins'>('skills');
const query = ref('');
const catalogList = ref<HTMLUListElement>();
const editor = computed(() => agentEditors.get(editingAgentId.value));
const capabilityKey = computed(() => catalog.value === 'skills' ? 'skill_ids' : 'plugin_ids');
const selection = computed(() => editor.value?.changes[capabilityKey.value] ?? editor.value?.base?.[capabilityKey.value] ?? []);
const dirty = computed(() => editor.value && hasChanges(editor.value));
const environmentOptions = computed(() => config.value?.environments.map((environment) => ({
  value: environment.id,
  label: environment.name,
  disabled: !isReadyEnvironment(environment),
  description: isReadyEnvironment(environment) ? '' : t('hostedChat.environmentUnavailable'),
})) ?? []);
const tabs = computed(() => [
  { value: 'skills', label: tabLabel(t('hostedChat.skills'), 'skill_ids'), icon: 'skill' },
  { value: 'plugins', label: tabLabel(t('hostedChat.plugins'), 'plugin_ids'), icon: 'plugin' },
]);
const filterText = computed(() => query.value.trim().toLocaleLowerCase());
const items = computed(() => {
  const base = editor.value?.base;
  if (!base) return [];
  const attached = new Set(base[capabilityKey.value]);
  const entries = config.value?.[catalog.value] ?? [];
  const published = entries.map((entry) => {
    const handle = 'name' in entry ? entry.name : '';
    const name = entry.display_name?.trim() || handle;
    return { id: entry.id, name, handle, description: entry.description ?? '', icon: catalogIcon(entry.icon_url) };
  });
  const publishedIds = new Set(published.map((entry) => entry.id));
  const missing = [...attached].filter((id) => !publishedIds.has(id)).map((id) => ({
    id, name: id, handle: '', description: t('hostedChat.missingCapability'), icon: undefined,
  }));
  return [...published, ...missing]
    .filter((item) => [item.name, item.handle, item.description]
      .some((text) => text.toLocaleLowerCase().includes(filterText.value)))
    .toSorted((left, right) => Number(attached.has(right.id)) - Number(attached.has(left.id)));
});

watch([editingAgentId, catalog, filterText], () => {
  if (catalogList.value) catalogList.value.scrollTop = 0;
});

watch([config, agentId], ([next, id]) => {
  if (next && !next.agents.some((agent) => agent.id === editingAgentId.value)) editingAgentId.value = id;
});

watch(editingAgentId, (id) => {
  query.value = '';
  if (!id) return;
  if (!agentEditors.has(id)) agentEditors.set(id, { changes: {}, loading: false, saving: false, error: '', saved: false });
  const state = agentEditors.get(id);
  if (state && !hasChanges(state)) void loadAgent(id, state);
}, { immediate: true });

onMounted(() => {
  if (!config.value) void loadConfig();
});

function tabLabel(label: string, key: keyof HostedCapabilitySelection): string {
  const count = (editor.value?.changes[key] ?? editor.value?.base?.[key])?.length ?? 0;
  return count ? t('hostedChat.catalogCount', { label, count }) : label;
}

function hasChanges(state: HostedAgentEditor): boolean {
  return state.changes.skill_ids !== undefined || state.changes.plugin_ids !== undefined;
}

async function loadAgent(id: string, state: HostedAgentEditor): Promise<void> {
  if (state.loading || state.saving) return;
  state.loading = true;
  state.error = '';
  state.saved = false;
  try {
    state.base = await hostedChatApi.agentCapabilities(id);
    state.changes = {};
  } catch (cause) {
    state.error = cause instanceof Error ? cause.message : String(cause);
  } finally {
    state.loading = false;
  }
}

async function saveCapabilities(): Promise<void> {
  const state = editor.value;
  if (!state?.base?.editable || state.saving || state.loading || !hasChanges(state)) return;
  state.saving = true;
  state.error = '';
  try {
    state.base = await hostedChatApi.saveAgentCapabilities(state.base.id, state.base.version, state.changes);
    state.changes = {};
    state.saved = true;
  } catch (cause) {
    state.error = cause instanceof HostedChatRequestError && cause.status === 409
      ? t('hostedChat.changedCapabilities')
      : cause instanceof Error ? cause.message : String(cause);
  } finally {
    state.saving = false;
  }
}

function catalogIcon(url?: string): string | undefined {
  if (url?.startsWith('https://') || /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml)(?:;[^,]*)?,/i.test(url ?? '')) return url;
}

function openCatalog(next: string): void {
  catalog.value = next === 'plugins' ? 'plugins' : 'skills';
  query.value = '';
}

function toggleSelection(id: string, checked: boolean): void {
  const state = editor.value;
  if (!state?.base?.editable || state.loading || state.saving) return;
  const key = capabilityKey.value;
  const original = state.base[key];
  const next = checked ? [...new Set([...selection.value, id])] : selection.value.filter((value) => value !== id);
  if (next.length === original.length && next.every((value) => original.includes(value))) delete state.changes[key];
  else state.changes[key] = next;
  state.saved = false;
}
</script>

<template>
  <section class="hosted-chat-plugins">
    <header class="hosted-chat-plugins-head">
      <h1>{{ t('hostedChat.sections.plugins') }}</h1>
      <Button variant="secondary" size="sm" icon="chat-new" @click="emit('openDraft')">{{ t('hostedChat.returnToChat') }}</Button>
    </header>
    <div class="hosted-chat-plugins-scroll">
      <div class="hosted-chat-plugins-content">
        <div v-if="loadingConfig" class="hosted-chat-plugins-loading" role="status">
          <Spinner size="sm" />{{ t('hostedChat.connecting') }}
        </div>
        <Banner v-else-if="configError" variant="danger">
          {{ configError }}
          <Button variant="ghost" size="sm" @click="loadConfig">{{ t('hostedChat.refresh') }}</Button>
        </Banner>
        <Banner v-else-if="config && !config.configured" variant="warning">
          {{ t('hostedChat.unconfigured') }}
          <Button variant="ghost" size="sm" @click="emit('configureCredentials')">{{ t('hostedChat.configureCredentials') }}</Button>
        </Banner>
        <template v-else-if="config?.configured">
          <div class="hosted-chat-plugins-fields">
            <Field :label="t('hostedChat.agent')">
              <Select
                v-model="editingAgentId"
                :options="agentOptions"
                open-at-start
                :placeholder="t('hostedChat.chooseAgent')"
                :aria-label="t('hostedChat.agent')"
              />
            </Field>
            <Field :label="t('hostedChat.environment')">
              <Select
                v-model="environmentId"
                :options="environmentOptions"
                :placeholder="t('hostedChat.chooseEnvironment')"
                :aria-label="t('hostedChat.environment')"
                :disabled="submitting"
              />
            </Field>
          </div>

          <p v-if="editor?.base && !editor.base.editable" class="hosted-chat-plugins-empty">{{ t('hostedChat.readOnlyAgent') }}</p>

          <Banner v-if="editor?.error" variant="danger">
            {{ editor.error }}
            <Button v-if="!dirty" variant="ghost" size="sm" @click="loadAgent(editingAgentId, editor)">{{ t('hostedChat.refresh') }}</Button>
          </Banner>
          <Banner v-if="config.capability_error && editor?.base" variant="warning">
            {{ t('hostedChat.capabilityUnavailable') }}. {{ config.capability_error }}
            <Button variant="ghost" size="sm" @click="loadConfig">{{ t('hostedChat.refresh') }}</Button>
          </Banner>
          <div v-if="editor?.loading" class="hosted-chat-plugins-loading" role="status">
            <Spinner size="sm" />{{ t('hostedChat.loadingCapabilities') }}
          </div>
          <div v-if="editor?.base && !editor.loading" class="hosted-chat-plugins-toolbar">
            <SegmentedControl :model-value="catalog" :options="tabs" size="sm" @update:model-value="openCatalog" />
            <div class="hosted-chat-plugins-search">
              <Icon name="search" size="sm" />
              <Input v-model="query" size="sm" :placeholder="t('hostedChat.searchCapabilities')" :aria-label="t('hostedChat.searchCapabilities')" />
            </div>
          </div>
          <ul
            v-if="editor?.base && !editor.loading && items.length"
            ref="catalogList"
            class="hosted-chat-plugins-list"
            :class="{ 'is-read-only': !editor.base.editable }"
            :aria-label="t(`hostedChat.${catalog}`)"
            tabindex="0"
          >
            <li v-for="item in items" :key="item.id" :class="{ 'is-selected': selection.includes(item.id) }">
              <Checkbox
                :label="item.name"
                :model-value="selection.includes(item.id)"
                :disabled="!editor.base.editable || editor.saving"
                @update:model-value="toggleSelection(item.id, $event)"
              >
                <span class="hosted-chat-plugins-summary">
                  <PluginIcon :src="item.icon" :fallback-icon="catalog === 'skills' ? 'skill' : 'plugin'" loading="lazy" />
                  <span class="hosted-chat-plugins-name">{{ item.name }}</span>
                </span>
                <span v-if="item.description" class="hosted-chat-plugins-description">{{ item.description }}</span>
              </Checkbox>
            </li>
          </ul>
          <p v-else-if="editor?.base && !editor.loading" class="hosted-chat-plugins-empty">
            {{ t(query.trim() ? 'hostedChat.noMatchingCapabilities' : 'hostedChat.noCapabilities') }}
          </p>
        </template>
      </div>
    </div>
    <footer v-if="config?.configured && !loadingConfig && !configError && editor?.base?.editable" class="hosted-chat-plugins-actions">
      <span role="status">{{ editor.saved ? t('hostedChat.capabilitiesSaved') : dirty ? t('hostedChat.unsavedCapabilities') : '' }}</span>
      <Button v-if="dirty" variant="secondary" size="sm" :disabled="editor.loading || editor.saving" @click="loadAgent(editingAgentId, editor)">
        {{ t('hostedChat.discardCapabilities') }}
      </Button>
      <Button size="sm" :disabled="!dirty || editor.loading" :loading="editor.saving" @click="saveCapabilities">
        {{ t('hostedChat.saveCapabilities') }}
      </Button>
    </footer>
  </section>
</template>

<style scoped>
.hosted-chat-plugins {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--color-bg);
  color: var(--color-text);
}
.hosted-chat-plugins-head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: 56px;
  padding: var(--space-2) var(--space-5);
  border-bottom: var(--p-hairline) solid var(--color-line);
}
.hosted-chat-plugins-head h1 { font-size: var(--text-base); font-weight: var(--weight-medium); }
.hosted-chat-plugins-scroll { flex: 1; min-height: 0; overflow: auto; }
.hosted-chat-plugins-content {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  height: 100%;
  margin: 0 auto;
  padding: var(--space-5) var(--space-5) var(--space-6);
}
.hosted-chat-plugins-content > :not(.hosted-chat-plugins-list) { flex: none; }
.hosted-chat-plugins-loading { display: flex; align-items: center; gap: var(--space-2); }
.hosted-chat-plugins-loading, .hosted-chat-plugins-empty, .hosted-chat-plugins-actions > span {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}
.hosted-chat-plugins-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  padding: var(--space-4);
  border: var(--p-hairline) solid var(--color-line);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}
.hosted-chat-plugins-fields > * { min-width: 0; }
.hosted-chat-plugins-actions {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-5);
  border-top: var(--p-hairline) solid var(--color-line);
}
.hosted-chat-plugins-actions > span { margin-inline-end: auto; }
.hosted-chat-plugins-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
.hosted-chat-plugins-search { position: relative; width: min(280px, 100%); }
.hosted-chat-plugins-search > svg { position: absolute; inset: 8px auto auto 9px; color: var(--color-text-muted); pointer-events: none; }
.hosted-chat-plugins-search input { padding-inline-start: 30px; }
.hosted-chat-plugins-list {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: var(--space-2);
  min-height: 120px;
  margin: 0;
  padding: 0 var(--space-1) 0 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  list-style: none;
}
.hosted-chat-plugins-list:focus-visible { outline: none; box-shadow: var(--p-focus-ring); }
.hosted-chat-plugins-list > li {
  min-width: 0;
  border: var(--p-hairline) solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}
.hosted-chat-plugins-list:not(.is-read-only) > li:hover { background: var(--color-hover); }
.hosted-chat-plugins-list > li.is-selected { border-color: var(--color-accent-bd); background: var(--color-selected); }
.hosted-chat-plugins-list :deep(.ui-check) { display: flex; height: 100%; align-items: flex-start; padding: var(--space-3); }
.hosted-chat-plugins-list.is-read-only :deep(.ui-check) { opacity: 1; cursor: default; user-select: text; }
.hosted-chat-plugins-list :deep(.ui-check__box) { margin-top: 9px; }
.hosted-chat-plugins-summary { display: flex; align-items: center; gap: var(--space-2); }
.hosted-chat-plugins-name, .hosted-chat-plugins-description { display: block; overflow-wrap: anywhere; }
.hosted-chat-plugins-name { font-weight: var(--weight-medium); }
.hosted-chat-plugins-description { margin-top: var(--space-1); color: var(--color-text-muted); font-size: var(--text-sm); }
@container (min-width: 860px) {
  .hosted-chat-plugins-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@container (560px <= width < 860px) {
  .hosted-chat-plugins-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container (max-width: 520px) {
  .hosted-chat-plugins-fields { grid-template-columns: minmax(0, 1fr); }
  .hosted-chat-plugins-search { width: 100%; }
}
</style>
