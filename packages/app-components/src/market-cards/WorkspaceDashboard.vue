<script setup lang="ts">
import type { MarketDashboardCard, MarketDashboardProjectState } from '@moonshot-ai/app-client/composables';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import MarketCardFacts from './MarketCardFacts.vue';

defineProps<{ cards: MarketDashboardCard[]; projects: MarketDashboardProjectState[]; loading: boolean; embedded?: boolean }>();
const emit = defineEmits<{
  open: [workspaceId: string, cardId: string];
  refresh: [workspaceId: string, cardId: string];
  retry: [workspaceId: string, cardId: string];
  reload: [workspaceId: string];
}>();
const { t } = useKimiI18n();
</script>
<template>
  <section class="board" :class="{ embedded }">
    <header><h2 v-if="embedded">{{ t('workspace.market.projectCards') }}</h2><h1 v-else>{{ t('workspace.market.dashboard') }}</h1></header>
    <template v-for="project in projects" :key="project.id">
      <p v-if="!project.available" role="alert">{{ t('workspace.market.projectUnavailable', { project: project.name }) }}</p>
      <p v-else-if="project.error" role="alert">
        {{ t('workspace.market.projectError', { project: project.name, error: project.error }) }}
        <button @click="emit('reload', project.id)">{{ t('workspace.market.retry') }}</button>
      </p>
    </template>
    <p v-if="loading && !cards.length" role="status">{{ t('workspace.market.loading') }}</p>
    <p v-else-if="!cards.length && projects.every(project => project.available && !project.error)">{{ t('workspace.market.emptyBoard') }}</p>
    <div v-if="cards.length" class="cards">
      <article v-for="row in cards" :key="row.key" :data-card-key="row.key" :data-workspace-id="row.workspaceId" :data-card-id="row.card.cardId">
        <button class="card-body" @click="emit('open', row.workspaceId, row.card.cardId)">
          <span class="project-name">{{ row.workspaceName }}</span>
          <MarketCardFacts :card="row.card" />
        </button>
        <p v-if="row.error" role="alert">{{ row.error }} <button @click="emit('retry', row.workspaceId, row.card.cardId)">{{ t('workspace.market.retry') }}</button></p>
        <footer>
          <button :disabled="!!row.card.integrityError || row.refreshing || row.card.lastAttempt?.state === 'running'" @click="emit('refresh', row.workspaceId, row.card.cardId)">{{ t('workspace.market.refresh') }}</button>
          <button @click="emit('open', row.workspaceId, row.card.cardId)">{{ t('workspace.market.details') }} ›</button>
        </footer>
      </article>
    </div>
  </section>
</template>
<style scoped>
.board { box-sizing: border-box; max-width: var(--yanxu-page-width, 832px); margin-inline: auto; padding: var(--market-board-padding, 24px var(--yanxu-page-gutter, 16px)); }
.board.embedded { padding: 0; margin-top: 24px; }
.board.embedded h2 { margin: 0; font-size: 16px; font-weight: 600; }
header { margin-bottom: 12px; }
.board > p { color: var(--color-text-muted); line-height: 1.6; }
h1 { margin: 0 0 var(--space-2); font-size: var(--market-board-title-size, clamp(26px, 3vw, 38px)); font-weight: 650; line-height: 1.15; letter-spacing: -.03em; }
.project-name { display: block; margin-bottom: var(--space-2); color: var(--color-text-muted); overflow-wrap: anywhere; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--yanxu-card-gap, 12px); }
article { display: flex; flex-direction: column; border: 1px solid var(--color-line); border-radius: var(--yanxu-card-radius, 14px); padding: 10px 12px; background: var(--color-bg); min-width: 0; }
.card-body { width: 100%; text-align: start; flex: 1; }
button { color: inherit; font: inherit; cursor: pointer; background: transparent; border: 0; padding: 0; }
button:disabled { opacity: .5; cursor: default; }
footer { display: flex; justify-content: space-between; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--color-line); color: var(--color-text-muted); }
footer button { min-height: 26px; padding-inline: 8px; border-radius: 8px; font-size: 12px; }
footer button:hover:not(:disabled) { background: var(--color-hover); }
footer button:last-child { color: var(--color-accent); background: var(--color-accent-soft); }
</style>
