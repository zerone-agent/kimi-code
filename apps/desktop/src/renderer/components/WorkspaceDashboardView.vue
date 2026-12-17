<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { AppMarketArtifactKind } from '@moonshot-ai/app-core/api';
import { isMacosDesktop, type DashboardTarget } from '@moonshot-ai/app-core/lib';
import { useKimiWebClient, useWorkbenchClient } from '@moonshot-ai/app-client/client';
import { useWorkspaceViews, useDashboardHost, useMarketDashboard } from '@moonshot-ai/app-client/composables';
import { workspacesStore } from '@moonshot-ai/app-client/stores';
import { CustomDashboard, DashboardHtmlWidget, MarketCardDetail, WorkspaceDashboard } from '@moonshot-ai/app-components';
import { useKimiI18n } from '@moonshot-ai/app-i18n';

const props = defineProps<{ mobile?: boolean; project?: { workspaceId: string | null; cardId?: string } }>();
const emit = defineEmits<{ selectCard: [cardId?: string] }>();
const client = useKimiWebClient();
const workbenchClient = useWorkbenchClient();
const workspaces = workspacesStore();
const { workspacesView, visibleWorkspaceIds } = useWorkspaceViews();
const { t } = useKimiI18n();
const projectMode = computed(() => props.project !== undefined);
const active = computed(() => projectMode.value ? (client.mainView.value !== 'dashboard' && client.mainView.value !== 'taskCenter') : client.mainView.value === 'dashboard');
const target = computed<DashboardTarget | null>(() => {
  if (!active.value) return null;
  if (!projectMode.value) return workbenchClient.dashboardTarget.value;
  const workspaceId = props.project?.workspaceId;
  if (!workspaceId) return null;
  return props.project?.cardId ? { kind: 'detail', workspaceId, cardId: props.project.cardId } : { kind: 'overview' };
});
function openDashboard(workspaceId?: string, cardId?: string) {
  if (projectMode.value) {
    if (workspaceId && workspaceId !== props.project?.workspaceId) return;
    emit('selectCard', cardId);
  } else if (workspaceId && cardId) workbenchClient.openDashboard(workspaceId, cardId);
  else workbenchClient.openDashboard();
}
const overview = computed(() => target.value?.kind === 'overview');
const showAllBoards = ref(false);
const { customError, customHost, customApi, customizable, executionWorkspaces, modifyDashboard, openingConversation } = useDashboardHost(computed(() => props.project?.workspaceId), client);
const showProjectCards = computed(() => !customizable.value || showAllBoards.value);
const detail = computed(() => target.value?.kind === 'detail' ? target.value : undefined);
const visible = ref(!document.hidden);
function updateVisibility() { visible.value = !document.hidden; }
onMounted(() => document.addEventListener('visibilitychange', updateVisibility));
onUnmounted(() => document.removeEventListener('visibilitychange', updateVisibility));

const scopedProjects = computed(() => projectMode.value
  ? workspacesView.value.filter(workspace => workspace.id === props.project?.workspaceId)
  : workspacesView.value);
const projectMissing = computed(() => projectMode.value && scopedProjects.value.length === 0);
const projects = computed(() => !visible.value || !target.value ? [] : scopedProjects.value.map(workspace => ({
  ...workspace,
  available: visibleWorkspaceIds.value.has(workspace.id),
})));
const data = useMarketDashboard(projects);
const { cards } = data;
const skippedProjects = computed(() => new Set(projectMode.value ? [] : data.projects.value
  .filter(project => project.workspaceMissing)
  .map(project => project.id)));
const overviewProjects = computed(() => data.projects.value.filter(project => !skippedProjects.value.has(project.id)));
const overviewCards = computed(() => cards.value.filter(row => !skippedProjects.value.has(row.workspaceId)));
const loading = computed(() => overviewProjects.value.some(project => project.loading));
const detailProject = computed(() => data.projects.value.find(project => project.id === detail.value?.workspaceId));
const detailError = computed(() => detail.value && data.cardError(detail.value.workspaceId, detail.value.cardId));
const selected = computed(() => cards.value.find(row => row.workspaceId === detail.value?.workspaceId && row.card.cardId === detail.value?.cardId));
const detailReads = computed(() => {
  const workspaceId = detail.value?.workspaceId;
  if (!workspaceId) return undefined;
  return {
    getRun: (cardId: string, runId: string, signal?: AbortSignal) => data.getRun(workspaceId, cardId, runId, signal),
    readArtifact: (cardId: string, runId: string, kind: AppMarketArtifactKind, signal?: AbortSignal) => data.readArtifact(workspaceId, cardId, runId, kind, signal),
  };
});
const detailLoading = ref(false);
watch([detail, () => detailProject.value?.available, () => detailProject.value?.hostId], async ([card, available], _, cleanup) => {
  detailLoading.value = !!(card && available);
  if (!card || !available) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  await data.readCard(card.workspaceId, card.cardId, controller.signal);
  if (!controller.signal.aborted) detailLoading.value = false;
}, { immediate: true, flush: 'post' });

const grid = ref<HTMLElement>();
let scrollRestore: { position: number; returnedAt?: number } | undefined;
watch(() => props.project?.workspaceId, () => {
  scrollRestore = undefined;
  if (grid.value) grid.value.scrollTop = 0;
}, { flush: 'sync' });
watch(overview, showing => {
  if (!showing && grid.value) scrollRestore = { position: grid.value.scrollTop };
}, { flush: 'sync' });
function onOverviewScroll() {
  if (overview.value && scrollRestore?.returnedAt !== undefined && grid.value?.scrollTop !== scrollRestore.returnedAt) {
    scrollRestore = undefined;
  }
}
watch([overview, loading, grid, overviewCards], ([showing, busy, element]) => {
  if (!showing || !element || !scrollRestore) return;
  onOverviewScroll();
  if (!scrollRestore) return;
  const { scrollTop, scrollHeight, clientHeight } = element;
  if (scrollTop === scrollRestore.position) {
    scrollRestore = undefined;
  } else if (busy && scrollHeight - clientHeight < scrollRestore.position) {
    scrollRestore.returnedAt = scrollTop;
  } else {
    element.scrollTop = scrollRestore.position;
    scrollRestore = undefined;
  }
}, { flush: 'post' });

const visibleCards = ref(new Set<string>());
const gridKeys = computed(() => JSON.stringify(overviewCards.value.map(row => row.key)));
watch([grid, overview, visible, showProjectCards], ([root, showing, foreground, projectCardsShown], _, cleanup) => {
  visibleCards.value = new Set();
  if (!root || !showing || !foreground || !projectCardsShown) return;
  const observed = new Set<HTMLElement>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const key = element.dataset.cardKey;
      if (!key || !observed.has(element)) continue;
      if (entry.isIntersecting) visibleCards.value.add(key);
      else visibleCards.value.delete(key);
    }
  }, { root });
  const stop = watch(gridKeys, () => {
    const current = new Set(root.querySelectorAll<HTMLElement>('[data-card-key]'));
    for (const element of observed) {
      if (current.has(element)) continue;
      observer.unobserve(element);
      observed.delete(element);
      if (element.dataset.cardKey) visibleCards.value.delete(element.dataset.cardKey);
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

interface CardAddress {
  workspaceId: string;
  hostId: string | undefined;
  cardId: string;
  cardKey: string;
}

const jobs = new Map<string, PollingJob>();
const attempts = new Map<string, { address: CardAddress; count: number }>();
const limits = { interval: 3000, attempts: 60 };
const runKey = (cardKey: string, runId?: string) => JSON.stringify([cardKey, runId]);
const projectOwners = computed(() => new Map(
  [...workspacesView.value, ...workspaces.workspaces].map(project => [project.id, project.hostId]),
));

const running = computed(() => {
  const result = new Map<string, CardAddress>();
  for (const { card, workspaceId, key } of cards.value) {
    if (card.lastAttempt?.state !== 'running') continue;
    const isDetail = workspaceId === detail.value?.workspaceId && card.cardId === detail.value?.cardId;
    if (!isDetail && !(overview.value && visibleCards.value.has(key))) continue;
    result.set(runKey(key, card.lastAttempt.runId), { workspaceId, hostId: projectOwners.value.get(workspaceId), cardId: card.cardId, cardKey: key });
  }
  return result;
});

function stopPolling(key: string, job: PollingJob) {
  job.controller.abort();
  clearTimeout(job.timer);
  if (jobs.get(key) === job) jobs.delete(key);
}
function schedule(key: string, address: CardAddress, job: PollingJob) {
  const { workspaceId, cardId } = address;
  const count = attempts.get(key)?.count ?? 0;
  if (count >= limits.attempts) {
    data.setCardError(workspaceId, cardId, t('workspace.market.pollPaused'));
    stopPolling(key, job);
    return;
  }
  job.timer = setTimeout(async () => {
    attempts.set(key, { address, count: count + 1 });
    await data.readCard(workspaceId, cardId, job.controller.signal);
    if (job.controller.signal.aborted || data.cardError(workspaceId, cardId) || !running.value.has(key)) {
      stopPolling(key, job);
      return;
    }
    schedule(key, address, job);
  }, limits.interval);
}

watch([running, projectOwners], ([eligible, owners]) => {
  const knownRuns = new Map(cards.value.map(({ key, card }) => [key, card.lastAttempt?.state === 'running'
    ? runKey(key, card.lastAttempt.runId) : undefined]));
  for (const [key, { address: { workspaceId, hostId, cardKey } }] of attempts) {
    const ownerChanged = !owners.has(workspaceId) || owners.get(workspaceId) !== hostId;
    const runEndedOrChanged = knownRuns.has(cardKey) && knownRuns.get(cardKey) !== key;
    if (ownerChanged || runEndedOrChanged) attempts.delete(key);
  }
  for (const [key, job] of jobs) if (!eligible.has(key)) stopPolling(key, job);
  for (const [key, address] of eligible) {
    if (jobs.has(key) || data.cardError(address.workspaceId, address.cardId)) continue;
    const job = { controller: new AbortController() };
    jobs.set(key, job);
    schedule(key, address, job);
  }
}, { flush: 'post' });
onUnmounted(() => { for (const [key, job] of jobs) stopPolling(key, job); });

async function retryCard(workspaceId: string, cardId: string) {
  const row = cards.value.find(item => item.workspaceId === workspaceId && item.card.cardId === cardId);
  if (row) {
    const key = runKey(row.key, row.card.lastAttempt?.runId);
    attempts.delete(key);
    const job = jobs.get(key);
    if (job) stopPolling(key, job);
  }
  await data.readCard(workspaceId, cardId);
}
</script>

<template>
  <component :is="projectMode ? 'section' : 'main'" v-show="active" class="dashboard-main conversation-layout" :class="{ 'dashboard-panel': projectMode, 'yanxu-theme': !projectMode, 'dashboard-macos': isMacosDesktop && !props.mobile && !projectMode }">
    <div v-if="isMacosDesktop && !props.mobile && !projectMode" class="conversation-top-drag macos-desktop" aria-hidden="true" />
    <div v-if="target && !projectMissing" v-show="overview" ref="grid" class="dashboard-scroll conversation-scroll" @scroll.passive="onOverviewScroll">
      <template v-if="customizable && customApi">
        <p v-if="customError" class="custom-error" role="alert">{{ customError }}</p>
        <CustomDashboard v-model:show-all-boards="showAllBoards" :key="customHost ?? 'local'" :api="customApi" :active="active && overview" :opening-conversation="openingConversation" :workspace-id="props.project?.workspaceId ?? undefined" :execution-workspaces="executionWorkspaces" @modify="modifyDashboard">
          <template #html-widget="slot">
            <DashboardHtmlWidget :board="slot.board" :widget="slot.widget" :api="customApi" :workspaces="executionWorkspaces" :selecting="slot.selecting" @target="slot.onTarget" @saved="slot.onSaved" @error="slot.onError" />
          </template>
          <template #directory-footer>
            <WorkspaceDashboard embedded :cards="overviewCards" :projects="overviewProjects" :loading="loading"
              @open="openDashboard" @refresh="data.refresh" @reload="data.reload" @retry="retryCard" />
          </template>
        </CustomDashboard>
      </template>
      <WorkspaceDashboard v-else :cards="overviewCards" :projects="overviewProjects" :loading="loading"
        @open="openDashboard" @refresh="data.refresh" @reload="data.reload" @retry="retryCard" />
    </div>
    <div v-if="detail" class="dashboard-scroll conversation-scroll">
      <MarketCardDetail v-if="selected && detailReads" :key="selected.key" :card="selected.card" :workspace-name="selected.workspaceName" :busy="selected.refreshing" :error="selected.error" :reads="detailReads"
        @retry="retryCard(detail.workspaceId, detail.cardId)" @back="openDashboard()" @refresh="data.refresh(detail.workspaceId, detail.cardId)" @session="client.openSessionLink($event, 'deep_link')" />
      <div v-else class="detail-fallback">
        <button @click="openDashboard()">{{ t('workspace.market.back') }}</button>
        <template v-if="detailProject?.available">
          <button v-if="detailError || detailProject.error" @click="retryCard(detail.workspaceId, detail.cardId)">{{ t('workspace.market.retry') }}</button>
          <p>{{ detailError || detailProject.error || t(detailProject.loading || detailLoading ? 'workspace.market.loading' : 'workspace.market.missing') }}</p>
        </template>
        <p v-else-if="detailProject" role="alert">{{ t('workspace.market.projectUnavailable', { project: detailProject.name }) }}</p>
        <p v-else role="alert">{{ t('workspace.market.unavailable') }}</p>
      </div>
    </div>
    <div v-else-if="!target || projectMissing" class="detail-fallback">
      <button v-if="!projectMode" @click="openDashboard()">{{ t('workspace.market.back') }}</button>
      <p role="alert">{{ t(projectMode ? 'workspace.market.unavailable' : 'workspace.market.invalidLink') }}</p>
    </div>
  </component>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.dashboard-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.dashboard-panel { --market-board-padding: var(--space-4); --market-board-title-size: 20px; }
.dashboard-macos { padding-top: var(--panel-head-h, 48px); }
.dashboard-scroll { overflow: auto; }
.yanxu-theme :deep(.board-tab.current),
.yanxu-theme :deep(.board-tabs button.current) { background: var(--color-accent-soft); }
.yanxu-theme :deep(.board-tab.current button),
.yanxu-theme :deep(.board-tabs button.current) { color: var(--color-accent); }
.yanxu-theme :deep(.dashboard-card) { background: var(--color-bg); }
.yanxu-theme :deep(.card-indicator) { background: var(--color-accent); }
.yanxu-theme :deep(.board-message.error) { color: var(--color-danger); }
.yanxu-theme :deep(.facts),
.yanxu-theme :deep(.index-quote),
.yanxu-theme :deep(.watchlist-row) { font-variant-numeric: tabular-nums; }
.yanxu-theme :deep(.quote-change.positive),
.yanxu-theme :deep(.watchlist-row .positive) { color: var(--yanxu-market-up); }
.yanxu-theme :deep(.quote-change.negative),
.yanxu-theme :deep(.watchlist-row .negative) { color: var(--yanxu-market-down); }
.yanxu-theme :deep(.candle-chart .up) { fill: var(--yanxu-market-up); stroke: var(--yanxu-market-up); }
.yanxu-theme :deep(.candle-chart .down) { fill: var(--yanxu-market-down); stroke: var(--yanxu-market-down); }
.yanxu-theme :deep(.candle-chart .ma5) { stroke: var(--color-warning); }
.yanxu-theme :deep(.candle-chart .ma20) { stroke: var(--yanxu-chart-secondary); }
.yanxu-theme :deep(.candle-chart .legend-ma5) { color: var(--color-warning); }
.yanxu-theme :deep(.candle-chart .legend-ma20) { color: var(--yanxu-chart-secondary); }
.detail-fallback { padding: clamp(18px, 4vw, 56px); }
.custom-error { padding: 12px 24px; color: var(--color-danger, var(--color-yanxu-alert)); }
</style>
