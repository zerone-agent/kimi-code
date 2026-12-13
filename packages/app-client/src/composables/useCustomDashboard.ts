import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import type { Dashboard, DashboardApi, MarketSeries, MarketSnapshot } from '@moonshot-ai/app-core/api';

export function useCustomDashboard(api: DashboardApi, workspaceId: Readonly<Ref<string | undefined>>, visible: Readonly<Ref<boolean>>) {
  const boards = shallowRef<Dashboard[]>([]);
  const activeId = ref('');
  const board = computed(() => boards.value.find(item => item.id === activeId.value));
  const loading = ref(false);
  const saving = ref(false);
  const error = ref('');
  const quotes = shallowRef<Record<string, MarketSnapshot>>({});
  const watchlistQuotes = shallowRef<Record<string, Record<string, MarketSnapshot>>>({});
  const series = shallowRef<Record<string, MarketSeries>>({});
  const marketErrors = ref<Record<string, string>>({});
  const refreshing = ref(false);
  const now = ref(Date.now());
  let scope = new AbortController();
  let marketScope = new AbortController();
  let generation = 0;
  let mutationVersion = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextRefresh = 0;
  let nextBoardRead = 0;
  let readingBoard = false;
  const due = new Map<string, number>();

  function accept(value: Dashboard) {
    const current = boards.value.find(item => item.id === value.id);
    if (current && current.revision > value.revision) return;
    boards.value = current ? boards.value.map(item => item.id === value.id ? value : item) : [...boards.value, value];
  }

  async function reload() {
    const current = generation;
    const version = mutationVersion;
    const signal = scope.signal;
    loading.value = true;
    try {
      const projectId = workspaceId.value;
      const listed = await api.list(undefined, { signal });
      if (signal.aborted || current !== generation || version !== mutationVersion) return;
      const result = projectId ? listed.filter(item => !item.workspace_id || item.workspace_id === projectId) : listed;
      boards.value = result.map(item => {
        const currentBoard = boards.value.find(existing => existing.id === item.id);
        return currentBoard && currentBoard.revision > item.revision ? currentBoard : item;
      });
      if (!result.some(item => item.id === activeId.value)) {
        activeId.value = result.find(item => item.workspace_id === projectId && projectId !== undefined)?.id ?? result[0]?.id ?? '';
      }
    } catch (cause) {
      if (!signal.aborted && current === generation) error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (current === generation) loading.value = false;
    }
  }

  async function save(next: Dashboard): Promise<boolean> {
    if (saving.value) return false;
    const previous = boards.value.find(item => item.id === next.id);
    if (!previous) return false;
    const current = generation;
    saving.value = true;
    mutationVersion++;
    error.value = '';
    accept(next);
    try {
      const saved = await api.save(next, previous.revision);
      if (current === generation) accept(saved);
      return true;
    } catch (cause) {
      if (current !== generation) return false;
      accept(previous);
      error.value = `保存失败，已恢复上次保存的内容。${cause instanceof Error ? cause.message : String(cause)}`;
      try {
        const latest = await api.get(next.id, { signal: scope.signal });
        if (current === generation) accept(latest);
      } catch {
        if (current === generation) error.value += ' 重新读取失败，请连接恢复后重试。';
      }
      return false;
    } finally {
      if (current === generation) saving.value = false;
    }
  }

  async function create(title: string, preset: boolean): Promise<boolean> {
    if (saving.value) return false;
    const current = generation;
    saving.value = true;
    error.value = '';
    mutationVersion++;
    try {
      const created = await api.create({ title, preset, ...(workspaceId.value ? { workspace_id: workspaceId.value } : {}) });
      if (current === generation) {
        accept(created);
        activeId.value = created.id;
      }
      return true;
    } catch (cause) {
      if (current === generation) error.value = cause instanceof Error ? cause.message : String(cause);
      return false;
    } finally {
      if (current === generation) saving.value = false;
    }
  }

  async function remove(value: Dashboard): Promise<boolean> {
    if (saving.value) return false;
    const current = generation;
    saving.value = true;
    error.value = '';
    mutationVersion++;
    try {
      await api.remove(value.id, value.revision);
      if (current === generation) {
        boards.value = boards.value.filter(item => item.id !== value.id);
        activeId.value = boards.value[0]?.id ?? '';
      }
      return true;
    } catch (cause) {
      if (current === generation) error.value = cause instanceof Error ? cause.message : String(cause);
      return false;
    } finally {
      if (current === generation) saving.value = false;
    }
  }

  const marketKey = computed(() => JSON.stringify({
    board: board.value?.id,
    historyWorkspace: board.value?.workspace_id ?? board.value?.execution_workspace_id,

    widgets: board.value?.widgets.map(widget => ({ id: widget.id, kind: widget.kind, symbols: widget.config.symbols, adjustment: widget.config.adjustment, period: widget.config.period, refresh: widget.config.refresh_seconds })),
    views: board.value?.placements.map(item => ({ id: item.id, widget_id: item.widget_id, view: item.view })),
  }));

  async function refresh(force = true) {
    const current = board.value;
    if (!current || !visible.value || refreshing.value) return;
    const key = marketKey.value;
    const signal = marketScope.signal;
    refreshing.value = true;
    const valid = () => !signal.aborted && key === marketKey.value;
    const jobs = current.widgets.filter(widget => ['indices', 'watchlist', 'heatmap'].includes(widget.kind) && (force || (due.get(widget.id) ?? 0) <= Date.now())).map(async widget => {
      if (!widget.config.symbols.length) return;
      due.set(widget.id, Date.now() + widget.config.refresh_seconds * 1000);
      try {
        const result = await api.quotes(widget.config.symbols, { signal, ...(widget.kind === 'watchlist' ? { dashboardId: current.id } : {}) });
        if (!valid()) return;
        const incoming = Object.fromEntries(result.map(item => [item.security.symbol, item]));
        if (widget.kind === 'watchlist') watchlistQuotes.value = { ...watchlistQuotes.value, [widget.id]: incoming };
        else quotes.value = { ...quotes.value, ...incoming };
        delete marketErrors.value[widget.id];
      } catch (cause) {
        if (valid()) marketErrors.value[widget.id] = cause instanceof Error ? cause.message : String(cause);
      }
    });
    for (const placement of current.placements) {
      const widget = current.widgets.find(item => item.id === placement.widget_id && item.kind === 'candles');
      if (!widget) continue;
      if (!force && (due.get(placement.id) ?? 0) > Date.now()) continue;
      const symbol = placement.view.symbol ?? widget.config.symbols[0];
      if (!symbol) continue;
      due.set(placement.id, Date.now() + widget.config.refresh_seconds * 1000);
      jobs.push((async () => {
        try {
          const result = await api.series(symbol, Number(placement.view.period ?? widget.config.period), widget.config.adjustment, { signal, dashboardId: current.id });
          if (!valid()) return;
          series.value = { ...series.value, [placement.id]: result };
          delete marketErrors.value[placement.id];
        } catch (cause) {
          if (valid()) marketErrors.value[placement.id] = cause instanceof Error ? cause.message : String(cause);
        }
      })());
    }
    await Promise.allSettled(jobs);
    if (valid()) {
      refreshing.value = false;
      nextRefresh = Math.min(...due.values(), Date.now() + 3600_000);
    }
  }

  async function readCurrent() {
    const current = board.value;
    if (!current || saving.value || readingBoard) return;
    const context = generation;
    const version = mutationVersion;
    const signal = scope.signal;
    readingBoard = true;
    nextBoardRead = Date.now() + 10_000;
    try {
      const result = await api.get(current.id, { signal });
      if (!signal.aborted && context === generation && version === mutationVersion && !saving.value) accept(result);
    } catch (cause) {
      if (!signal.aborted && context === generation) error.value = `看板同步失败：${cause instanceof Error ? cause.message : String(cause)}`;
    } finally {
      if (context === generation) readingBoard = false;
    }
  }

  function tick() {
    now.value = Date.now();
    if (visible.value && now.value >= nextRefresh) void refresh(false);
    if (visible.value && now.value >= nextBoardRead) void readCurrent();
    timer = setTimeout(tick, 1000);
  }

  watch(workspaceId, () => {
    scope.abort();
    scope = new AbortController();
    generation++;
    readingBoard = false;
    nextBoardRead = 0;
    saving.value = false;
    boards.value = [];
    activeId.value = '';
    quotes.value = {};
    watchlistQuotes.value = {};
    series.value = {};
    error.value = '';
    void reload();
  }, { immediate: true, flush: 'sync' });
  watch([marketKey, visible], () => {
    marketScope.abort();
    marketScope = new AbortController();
    refreshing.value = false;
    marketErrors.value = {};
    due.clear();
    nextRefresh = 0;
    if (visible.value) void refresh();
  }, { flush: 'sync' });
  watch(visible, value => {
    if (value) {
      nextBoardRead = 0;
      void reload();
    }
  });
  tick();
  onScopeDispose(() => {
    scope.abort();
    marketScope.abort();
    clearTimeout(timer);
  });
  return { boards, activeId, board, loading, saving, error, quotes, watchlistQuotes, series, marketErrors, refreshing, now, reload, save, create, remove, refresh, accept, readCurrent };
}
