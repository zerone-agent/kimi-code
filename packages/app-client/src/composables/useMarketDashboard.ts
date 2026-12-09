import { computed, effectScope, onScopeDispose, ref, shallowRef, watch, type EffectScope, type Ref } from 'vue';
import type { AppMarketArtifactKind, AppMarketCard } from '@moonshot-ai/app-core/api';
import { getClientApi } from '../client/api';
import { useMarketCards, type MarketApi } from './useMarketCards';

export interface MarketDashboardProject {
  id: string;
  name: string;
  available: boolean;
  hostId?: string;
}

export interface MarketDashboardProjectState extends MarketDashboardProject {
  loading: boolean;
  error: string;
}

export interface MarketDashboardCard {
  key: string;
  workspaceId: string;
  workspaceName: string;
  card: AppMarketCard;
  refreshing: boolean;
  error: string | undefined;
}

interface ProjectSource {
  hostId: string | undefined;
  scope: EffectScope;
  data: ReturnType<typeof useMarketCards>;
}

export function useMarketDashboard(projectList: Readonly<Ref<readonly MarketDashboardProject[]>>, api: MarketApi = getClientApi()) {
  const sources = shallowRef(new Map<string, ProjectSource>());
  watch(projectList, projects => {
    const previous = sources.value;
    const next = new Map<string, ProjectSource>();
    for (const project of projects) {
      if (!project.available) continue;
      const existing = previous.get(project.id);
      if (existing && existing.hostId === project.hostId) {
        next.set(project.id, existing);
        continue;
      }
      existing?.scope.stop();
      const scope = effectScope(true);
      const data = scope.run(() => useMarketCards(api, ref(project.id)))!;
      next.set(project.id, { hostId: project.hostId, scope, data });
    }
    for (const [id, source] of previous) {
      if (!next.has(id)) source.scope.stop();
    }
    sources.value = next;
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => {
    for (const source of sources.value.values()) source.scope.stop();
    sources.value = new Map();
  });

  const source = (workspaceId: string) => sources.value.get(workspaceId)?.data;
  const projects = computed<MarketDashboardProjectState[]>(() => projectList.value.map(project => {
    const data = source(project.id);
    return { ...project, loading: data?.loading.value ?? false, error: data?.error.value ?? '' };
  }));
  const loading = computed(() => projects.value.some(project => project.loading));
  const cards = computed<MarketDashboardCard[]>(() => projectList.value.flatMap(project => {
    const data = source(project.id);
    return data?.cards.value.map(card => ({
      key: JSON.stringify([project.id, card.cardId, project.hostId]),
      workspaceId: project.id,
      workspaceName: project.name,
      card,
      refreshing: data.refreshing.value.has(card.cardId),
      error: data.cardErrors.value[card.cardId],
    })) ?? [];
  }));

  function setCardError(workspaceId: string, cardId: string, error: string): void {
    const data = source(workspaceId);
    if (data) data.cardErrors.value[cardId] = error;
  }

  async function getRun(workspaceId: string, cardId: string, runId: string, signal?: AbortSignal) {
    const data = source(workspaceId);
    if (!data) throw new Error('Workspace unavailable');
    return data.getRun(cardId, runId, signal);
  }

  async function readArtifact(workspaceId: string, cardId: string, runId: string, kind: AppMarketArtifactKind, signal?: AbortSignal) {
    const data = source(workspaceId);
    if (!data) throw new Error('Workspace unavailable');
    return data.readArtifact(cardId, runId, kind, signal);
  }

  return {
    projects, loading, cards, getRun, readArtifact, setCardError,
    cardError: (workspaceId: string, cardId: string) => source(workspaceId)?.cardErrors.value[cardId],
    reload: (workspaceId: string) => source(workspaceId)?.reload(),
    refresh: (workspaceId: string, cardId: string) => source(workspaceId)?.refresh(cardId),
    readCard: (workspaceId: string, cardId: string, signal?: AbortSignal) => source(workspaceId)?.readCard(cardId, signal),
  };
}
