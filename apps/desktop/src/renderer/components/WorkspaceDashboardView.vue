<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useKimiWebClient } from '@moonshot-ai/app-client/client';
import { useMarketCards } from '@moonshot-ai/app-client/composables';
import { workspacesStore } from '@moonshot-ai/app-client/stores';
import { MarketCardDetail, WorkspaceDashboard } from '@moonshot-ai/app-components';
import { useKimiI18n } from '@moonshot-ai/app-i18n';

const client = useKimiWebClient();
const workspaces = workspacesStore();
const { t } = useKimiI18n();
const active = computed(() => client.mainView.value === 'dashboard');
const target = computed(() => active.value ? client.dashboardTarget.value : null);
const workspace = computed(() => target.value && workspaces.visibleWorkspaceIds.has(target.value.workspaceId)
  ? workspaces.workspaceById.get(target.value.workspaceId) : undefined);
const visible = ref(!document.hidden);
function updateVisibility() { visible.value = !document.hidden; }
onMounted(() => document.addEventListener('visibilitychange', updateVisibility));
onUnmounted(() => document.removeEventListener('visibilitychange', updateVisibility));
const workspaceId = computed(() => visible.value ? workspace.value?.id : undefined);
const data = useMarketCards(workspaceId);
const { cards, loading, error, refreshing, cardErrors } = data;
const cardId = computed(() => target.value?.cardId);
const selected = computed(() => cards.value.find(card => card.cardId === cardId.value));
const detailLoading = ref(false);
watch([workspaceId, cardId], async ([ws, id], _, cleanup) => {
  detailLoading.value = !!(ws && id);
  if (!ws || !id) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  await data.readCard(id, controller.signal);
  if (!controller.signal.aborted) detailLoading.value = false;
}, { immediate: true, flush: 'sync' });
const grid = ref<HTMLElement>();
const positions = new Map<string, number>();
watch([workspaceId, cardId], (_, [previous, detail]) => {
  if (previous && !detail && grid.value) positions.set(previous, grid.value.scrollTop);
}, { flush: 'sync' });
watch([workspaceId, cardId, loading, grid], async ([id, detail, busy]) => {
  if (!id || detail || busy) return;
  await nextTick();
  if (grid.value && workspaceId.value === id && !cardId.value) grid.value.scrollTop = positions.get(id) ?? 0;
}, { flush: 'post' });

const visibleCards = ref(new Set<string>());
const gridIds = computed(() => JSON.stringify(cards.value.map(card => card.cardId)));
watch([grid, cardId, workspaceId], ([root, detail, ws], _, cleanup) => {
  visibleCards.value = new Set();
  if (!root || !ws || detail) return;
  const observed = new Set<HTMLElement>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const id = element.dataset.cardId;
      if (!id || !observed.has(element)) continue;
      if (entry.isIntersecting) visibleCards.value.add(id);
      else visibleCards.value.delete(id);
    }
  }, { root });
  const stop = watch(gridIds, () => {
    const current = new Set(root.querySelectorAll<HTMLElement>('[data-card-id]'));
    for (const element of observed) {
      if (current.has(element)) continue;
      observer.unobserve(element);
      observed.delete(element);
      if (element.dataset.cardId) visibleCards.value.delete(element.dataset.cardId);
    }
    for (const element of current) {
      if (observed.has(element)) continue;
      observed.add(element);
      observer.observe(element);
    }
  }, { immediate: true, flush: 'post' });
  cleanup(() => {
    stop();
    observed.clear();
    observer.disconnect();
  });
}, { flush: 'post' });
interface PollingJob {
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}

const jobs = new Map<string, PollingJob>();
const attempts = new Map<string, number>();
const limits = { interval: 3000, attempts: 60 };
const running = computed(() => {
  const result = new Map<string, string>();
  for (const card of cards.value) {
    if (card.lastAttempt?.state !== 'running') continue;
    if (cardId.value ? cardId.value !== card.cardId : !visibleCards.value.has(card.cardId)) continue;
    result.set(JSON.stringify([workspaceId.value, card.cardId, card.lastAttempt.runId]), card.cardId);
  }
  return result;
});

function stopPolling(key: string, job: PollingJob) {
  job.controller.abort();
  clearTimeout(job.timer);
  jobs.delete(key);
}
function schedule(key: string, id: string, job: PollingJob) {
  if ((attempts.get(key) ?? 0) >= limits.attempts) {
    cardErrors.value[id] = t('workspace.market.pollPaused');
    return;
  }
  job.timer = setTimeout(async () => {
    attempts.set(key, (attempts.get(key) ?? 0) + 1);
    await data.readCard(id, job.controller.signal);
    if (job.controller.signal.aborted || cardErrors.value[id] || !running.value.has(key)) return;
    schedule(key, id, job);
  }, limits.interval);
}

watch(running, eligible => {
  for (const card of cards.value) {
    const run = card.lastAttempt;
    if (run && run.state !== 'running') attempts.delete(JSON.stringify([workspaceId.value, card.cardId, run.runId]));
  }
  for (const [key, job] of jobs) if (!eligible.has(key)) stopPolling(key, job);
  for (const [key, id] of eligible) {
    if (jobs.has(key) || cardErrors.value[id]) continue;
    const job = { controller: new AbortController() };
    jobs.set(key, job);
    schedule(key, id, job);
  }
}, { flush: 'post' });
onUnmounted(() => { for (const [key, job] of jobs) stopPolling(key, job); });

async function retryCard(id: string) {
  const card = cards.value.find(row => row.cardId === id);
  const key = JSON.stringify([workspaceId.value, id, card?.lastAttempt?.runId]);
  attempts.delete(key);
  const job = jobs.get(key);
  if (job) stopPolling(key, job);
  await data.readCard(id);
}
async function reload() {
  if (workspaceId.value && !cardId.value && grid.value) positions.set(workspaceId.value, grid.value.scrollTop);
  await data.reload();
}
function go(id?: string) { if (target.value) client.openDashboard(target.value.workspaceId, id); }
</script>
<template>
  <main v-show="active" class="dashboard-main">
    <p v-if="!workspace" role="alert">{{ t('workspace.market.unavailable') }}</p>
    <template v-else>
      <div v-show="!cardId" ref="grid" class="dashboard-scroll">
        <WorkspaceDashboard :workspace-name="workspace.name" :cards="cards" :error="error" :loading="loading" :refreshing="refreshing" :card-errors="cardErrors"
          @open="go" @refresh="data.refresh" @reload="reload" @retry="retryCard" />
      </div>
      <div v-if="cardId" class="dashboard-scroll">
        <MarketCardDetail v-if="selected" :key="JSON.stringify([workspace.id, cardId])" :card="selected" :busy="refreshing.has(cardId)" :error="cardErrors[cardId]" :reads="data"
          @retry="retryCard(cardId)" @back="go()" @refresh="data.refresh(cardId)" @session="client.openSessionLink($event, 'deep_link')" />
        <template v-else><button @click="go()">{{ t('workspace.market.back') }}</button>
          <button v-if="cardErrors[cardId] || error" @click="retryCard(cardId)">{{ t('workspace.market.retry') }}</button>
          <p>{{ cardErrors[cardId] || error || t(loading || detailLoading ? 'workspace.market.loading' : 'workspace.market.missing') }}</p>
        </template>
      </div>
    </template>
  </main>
</template>
<style scoped>
.dashboard-main { grid-column: 3; grid-row: 1; min-height: 0; min-width: 0; overflow: hidden; color: var(--color-text); padding-top: var(--titlebar-height, 0px); }
.dashboard-scroll { height: 100%; overflow: auto; }
.dashboard-main > p { margin: var(--space-6); }

</style>
