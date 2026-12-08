<script setup lang="ts">
import { nextTick, ref } from 'vue';
import type { AppMarketCard } from '@moonshot-ai/app-core/api';
import type { useMarketCards } from '@moonshot-ai/app-client/composables';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import MarketCardFacts from './MarketCardFacts.vue';
import MarketCardEvidence from './MarketCardEvidence.vue';

defineProps<{ card: AppMarketCard; busy: boolean; error?: string; reads: Pick<ReturnType<typeof useMarketCards>, 'getRun' | 'readArtifact'> }>();
const emit = defineEmits<{ back: []; retry: []; refresh: []; session: [id: string] }>();
const { t } = useKimiI18n();
const overlay = ref<{ mode: 'attempt' | 'evidence' | 'table'; runId: string }>();
const region = ref<HTMLDialogElement>();
let trigger: HTMLElement | null = null;
async function open(mode: 'attempt' | 'evidence' | 'table', runId: string | undefined, event: MouseEvent) {
  if (!runId) return;
  trigger = event.currentTarget as HTMLElement;
  overlay.value = { mode, runId };
  await nextTick();
  if (region.value?.showModal) region.value.showModal();
  else region.value?.setAttribute('open', '');
  region.value?.querySelector('button')?.focus({ preventScroll: true });
}
async function close() {
  overlay.value = undefined;
  await nextTick();
  trigger?.focus({ preventScroll: true });
}
</script>
<template>
  <section class="detail">
    <dialog v-if="overlay" ref="region" :aria-label="t('workspace.market.' + overlay.mode)" @cancel.prevent="close"><MarketCardEvidence :card-id="card.cardId" :run-id="overlay.runId" :mode="overlay.mode" :get-run="reads.getRun" :read-artifact="reads.readArtifact" @close="close" /></dialog>
    <div class="detail-content" :inert="!!overlay">
      <button @click="emit('back')">‹ {{ t('workspace.market.back') }}</button>
      <MarketCardFacts :card="card" />
      <p v-if="error" role="alert">{{ error }} <button @click="emit('retry')">{{ t('workspace.market.retry') }}</button></p>
      <div class="actions">
        <button :disabled="busy || !!card.integrityError || card.lastAttempt?.state === 'running'" @click="emit('refresh')">{{ t('workspace.market.refresh') }}</button>
        <button :disabled="!card.lastSuccess" @click="open('evidence', card.lastSuccess?.runId, $event)">{{ t('workspace.market.evidence') }}</button>
        <button :disabled="!card.lastAttempt" @click="open('attempt', card.lastAttempt?.runId, $event)">{{ t('workspace.market.attempt') }}</button>
        <button :disabled="!card.lastSuccess" @click="open('table', card.lastSuccess?.runId, $event)">{{ t('workspace.market.table') }}</button>
        <button v-if="card.identity?.sourceSessionId" @click="emit('session', card.identity.sourceSessionId)">{{ t('workspace.market.session') }}</button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.detail { padding: clamp(18px, 4vw, 56px); max-width: 960px; margin-inline: auto; display: grid; gap: var(--space-6); }
dialog { position: fixed; inset: 0; width: min(90vw, 900px); max-height: 85dvh; overflow: auto; margin: auto; border: 1px solid var(--color-line); border-radius: 12px; padding: clamp(18px, 3vw, 32px); color: var(--color-text); background: var(--color-bg); }
dialog::backdrop { background: rgba(0, 0, 0, .28); }
.detail-content { display: grid; gap: var(--space-6); }
.detail-content > button { justify-self: start; }
.actions { display: flex; gap: var(--space-2); flex-wrap: wrap; }
button { font: inherit; color: inherit; border: 1px solid var(--color-line); background: transparent; border-radius: 6px; padding: var(--space-2) var(--space-3); cursor: pointer; }
button:disabled { opacity: .45; cursor: default; }
</style>
