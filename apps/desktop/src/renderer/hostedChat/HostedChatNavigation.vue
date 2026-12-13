<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { HOSTED_CHAT_SECTIONS, type HostedChatSection } from '@moonshot-ai/app-core/lib';
import { formatTime } from '@moonshot-ai/app-client/stores';
import { Icon, IconButton } from '@moonshot-ai/app-ui';
import SecuritiesIcon from '../components/securities/SecuritiesIcon.vue';
import WorkbenchSessionRow from '../securities/WorkbenchSessionRow.vue';
import { hostedSessions, refreshHostedSessions } from './api';

defineProps<{ sessionId?: string; section?: HostedChatSection; mobile?: boolean }>();
const emit = defineEmits<{ openSession: [id?: string]; openSection: [section: HostedChatSection] }>();
const { t } = useI18n();
const syncing = ref(false);
const syncError = ref('');

const icons = { plugins: 'apps', inspiration: 'sparkles', research: 'chart-line' } satisfies Record<HostedChatSection, string>;

async function syncSessions(): Promise<void> {
  syncing.value = true;
  syncError.value = '';
  try {
    await refreshHostedSessions(true);
  } catch (error) {
    syncError.value = error instanceof Error ? error.message : String(error);
  } finally {
    syncing.value = false;
  }
}
</script>

<template>
  <nav class="hosted-chat-nav" :class="{ 'is-mobile': mobile }" :aria-label="t('hostedChat.chatTab')">
    <div class="hosted-chat-nav-actions">
      <button class="hosted-chat-new" :class="{ 'btn-new-chat': !mobile }" type="button" :aria-current="!sessionId && !section ? 'page' : undefined" @click="emit('openSession')">
        <Icon name="plus" />
        <span>{{ t('sidebar.newChat') }}</span>
      </button>
      <button
        v-for="entry in HOSTED_CHAT_SECTIONS"
        :key="entry"
        :class="{ 'dashboard-entry': !mobile }"
        type="button"
        :aria-current="section === entry ? 'page' : undefined"
        @click="emit('openSection', entry)"
      >
        <SecuritiesIcon :name="icons[entry]" />
        <span>{{ t(`hostedChat.sections.${entry}`) }}</span>
      </button>
    </div>
    <section class="hosted-chat-nav-history" :aria-label="t('hostedChat.history')">
      <div class="hosted-chat-nav-history-head">
        <h2>{{ t('hostedChat.history') }}</h2>
        <IconButton size="xs" :disabled="syncing" :label="t('hostedChat.syncSessions')" :tooltip="t('hostedChat.syncSessions')" @click="syncSessions">
          <Icon name="refresh" size="sm" />
        </IconButton>
      </div>
      <p v-if="syncError" class="hosted-chat-nav-error" role="alert">{{ syncError }}</p>
      <div class="hosted-chat-nav-sessions">
        <p v-if="!hostedSessions.length">{{ t('sidebar.noSessions') }}</p>
        <template v-for="session in hostedSessions" :key="session.id">
          <button
            v-if="mobile"
            type="button"
            :title="session.title"
            :aria-current="!section && sessionId === session.id ? 'page' : undefined"
            @click="emit('openSession', session.id)"
          >{{ session.title }}</button>
          <WorkbenchSessionRow
            v-else
            desktop
            hide-actions
            :archived="false"
            :title="session.title"
            status-label=""
            :time="session.updated_at ? formatTime(t, session.updated_at) : undefined"
            :selected="!section && sessionId === session.id"
            @open="emit('openSession', session.id)"
          />
        </template>
      </div>
    </section>
  </nav>
</template>

<style scoped src="@moonshot-ai/app-components/sidebar-row-button.css"></style>

<style scoped>
.hosted-chat-nav {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 0 var(--space-2);
}
.hosted-chat-nav-actions { flex: none; }
.hosted-chat-nav-actions button, .hosted-chat-nav-sessions > button {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: var(--space-1) var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text);
  font: inherit;
  font-size: var(--text-sm);
  text-align: left;
  cursor: pointer;
}
.hosted-chat-nav-actions svg { flex: none; }
.hosted-chat-nav button:hover { background: var(--color-hover); }

.hosted-chat-nav button:focus-visible { outline: none; box-shadow: inset var(--p-focus-ring); }
.hosted-chat-nav-history { display: flex; flex: 1; flex-direction: column; min-height: 0; margin-top: var(--space-4); }
.hosted-chat-nav-history-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding-right: var(--space-2); }
.hosted-chat-nav-error { margin: 0 var(--space-2); font-size: var(--text-xs); color: var(--color-danger); overflow-wrap: anywhere; }
.hosted-chat-nav-history h2, .hosted-chat-nav-sessions p {
  padding: var(--space-1) var(--space-2);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}
.hosted-chat-nav-history h2 { flex: none; font-weight: var(--weight-medium); }
.hosted-chat-nav-sessions { min-height: 0; overflow: auto; }
.hosted-chat-nav-sessions > button { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.is-mobile { padding-bottom: var(--space-2); }
.is-mobile .hosted-chat-nav-actions button, .is-mobile .hosted-chat-nav-sessions > button { min-height: 44px; font-size: var(--text-base); }
.is-mobile .hosted-chat-nav-sessions { overflow: visible; }

.hosted-chat-nav:not(.is-mobile) { padding-inline: var(--sb-inset, 16px); }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions { display: grid; gap: var(--sb-button-row-gap, 1px); }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions button {
  box-sizing: border-box;
  min-height: var(--sb-button-height, 36px);
  padding: 6px 12px;
  gap: var(--sb-gap, 11px);
  border-radius: var(--sb-button-radius, 10px);
  color: var(--color-text-muted);
  font-size: 14px;
}
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions svg { width: 20px; height: 20px; }
.hosted-chat-nav button[aria-current="page"] { background: var(--color-accent-soft); color: var(--color-accent); font-weight: 600; }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions .dashboard-entry[aria-current="page"] { color: var(--color-accent); }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions .hosted-chat-new {
  margin-bottom: 7px;
  font-weight: 400;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-actions .hosted-chat-new:hover { background: var(--color-accent-hover); }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-history { margin-top: 20px; }
.hosted-chat-nav-history h2 { margin: 0 0 8px; font-size: 12px; font-weight: 400; }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-history h2 { margin: 0; padding: 0 8px 8px; }
.hosted-chat-nav:not(.is-mobile) .hosted-chat-nav-sessions {
  --workbench-session-indent: 8px;
  --workbench-session-action-width: 24px;
}
</style>
