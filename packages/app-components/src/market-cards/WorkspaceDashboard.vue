<script setup lang="ts">
import type { AppMarketCard } from '@moonshot-ai/app-core/api';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import MarketCardFacts from './MarketCardFacts.vue';

defineProps<{ cards: AppMarketCard[]; loading: boolean; error: string; refreshing: Set<string>; cardErrors: Record<string, string>; workspaceName?: string }>();
const emit = defineEmits<{ open: [id: string]; refresh: [id: string]; retry: [id: string]; reload: [] }>();
const { t } = useKimiI18n();
</script>
<template>
  <section class="board">
    <header><h1>{{ t('workspace.market.dashboard') }}</h1><span>{{ workspaceName }}</span></header>
    <p v-if="error" role="alert">{{ error }} <button @click="emit('reload')">{{ t('workspace.market.retry') }}</button></p>
    <p v-else-if="loading && !cards.length" role="status">{{ t('workspace.market.loading') }}</p>
    <p v-else-if="!cards.length">{{ t('workspace.market.emptyBoard') }}</p>
    <div v-if="cards.length" class="cards">
      <article v-for="card in cards" :key="card.cardId" :data-card-id="card.cardId">
        <button class="card-body" @click="emit('open', card.cardId)"><MarketCardFacts :card="card" /></button>
        <p v-if="cardErrors[card.cardId]" role="alert">{{ cardErrors[card.cardId] }} <button @click="emit('retry', card.cardId)">{{ t('workspace.market.retry') }}</button></p>
        <footer>
          <button :disabled="!!card.integrityError || refreshing.has(card.cardId) || card.lastAttempt?.state === 'running'" @click="emit('refresh', card.cardId)">{{ t('workspace.market.refresh') }}</button>
          <button @click="emit('open', card.cardId)">{{ t('workspace.market.details') }} ›</button>
        </footer>
      </article>
    </div>
  </section>
</template>
<style scoped>
.board { padding: clamp(18px, 4vw, 56px); }
header { margin-bottom: var(--space-6); }
.board > p { color: var(--color-text-muted); line-height: 1.6; }
h1 { margin: 0 0 var(--space-2); font-size: clamp(26px, 3vw, 38px); font-weight: 650; line-height: 1.15; letter-spacing: -.03em; }
header span { color: var(--color-text-muted); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 255px), 1fr)); gap: var(--space-4); }
article { display: flex; flex-direction: column; border: 1px solid var(--color-line); border-radius: 12px; padding: var(--space-4); min-width: 0; }
.card-body { width: 100%; text-align: start; flex: 1; }
button { color: inherit; font: inherit; cursor: pointer; background: transparent; border: 0; padding: 0; }
button:disabled { opacity: .5; cursor: default; }
footer { display: flex; justify-content: space-between; margin-top: var(--space-4); padding-top: var(--space-3); border-top: 1px solid var(--color-line); color: var(--color-text-muted); }
footer button:last-child { color: var(--color-accent); }
</style>
