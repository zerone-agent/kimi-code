import type { Dashboard, DashboardEditTarget, DashboardWidget, Security, MarketSnapshot, MarketSeries } from '@moonshot-ai/kimi-code-product/dashboard';
import { isDaemonApiError } from './errors';
import type { ReadRequestOptions } from './types';
import type { DaemonHttpClient } from './daemon/http';

export * from '@moonshot-ai/kimi-code-product/dashboard';

type DashboardMarketOptions = ReadRequestOptions & { dashboardId?: string };

export interface DashboardApi {
  list(workspaceId?: string, options?: ReadRequestOptions): Promise<Dashboard[]>;
  get(id: string, options?: ReadRequestOptions): Promise<Dashboard>;
  create(input: { title: string; preset: boolean; workspace_id?: string }): Promise<Dashboard>;
  save(board: Dashboard, expectedRevision: number): Promise<Dashboard>;
  remove(id: string, expectedRevision: number): Promise<void>;
  grant(id: string, sessionId: string, workspaceId: string, target: DashboardEditTarget): Promise<void>;
  saveState(id: string, widgetId: string, expectedRevision: number, state: DashboardWidget['state']): Promise<Dashboard>;
  authorizeSlot(id: string, widgetId: string, slotId: string, expectedRevision: number): Promise<void>;
  readSlot(id: string, widgetId: string, slotId: string): Promise<unknown>;
  submitSlot(id: string, widgetId: string, slotId: string, idempotencyKey: string, expectedWidgetRevision: number): Promise<{ run_id: string }>;
  search(query: string, options?: ReadRequestOptions): Promise<Security[]>;
  quotes(symbols: string[], options?: DashboardMarketOptions): Promise<MarketSnapshot[]>;
  series(symbol: string, days: number, adjustment: 'none' | 'forward' | 'backward', options?: DashboardMarketOptions): Promise<MarketSeries>;
}

export function createDashboardApi(http: DaemonHttpClient): DashboardApi {
  const path = (id: string) => `/dashboards/${encodeURIComponent(id)}`;
  const slot = (id: string, widgetId: string, slotId: string) => `${path(id)}/widgets/${encodeURIComponent(widgetId)}/slots/${encodeURIComponent(slotId)}`;
  const postMarket = async <T>(path: string, body: object, options?: DashboardMarketOptions): Promise<T> => {
    const { dashboardId, ...request } = options ?? {};
    if (dashboardId) {
      try {
        return await http.post<T>(path, { ...body, dashboard_id: dashboardId }, request);
      } catch (error) {
        if (!isDaemonApiError(error) || error.code !== 40001) throw error;
      }
    }
    return http.post<T>(path, body, request);
  };
  return {
    list: async (workspaceId, options) => (await http.get<{ items: Dashboard[] }>('/dashboards', workspaceId ? { workspace_id: workspaceId } : undefined, options)).items,
    get: (id, options) => http.get<Dashboard>(path(id), undefined, options),
    create: input => http.post<Dashboard>('/dashboards', input),
    save: (board, expectedRevision) => http.post<Dashboard>(path(board.id), { expected_revision: expectedRevision, dashboard: board }),
    remove: async (id, expectedRevision) => { await http.post(`${path(id)}:delete`, { expected_revision: expectedRevision }); },
    grant: async (id, sessionId, workspaceId, target) => { await http.post(`${path(id)}:grant`, { session_id: sessionId, workspace_id: workspaceId, target }); },
    saveState: (id, widgetId, expectedRevision, state) => http.post<Dashboard>(`${path(id)}/widgets/${encodeURIComponent(widgetId)}/state`, { expected_revision: expectedRevision, state }),
    authorizeSlot: async (id, widgetId, slotId, expectedRevision) => { await http.post(`${slot(id, widgetId, slotId)}:authorize`, { expected_revision: expectedRevision }); },
    readSlot: (id, widgetId, slotId) => http.post(`${slot(id, widgetId, slotId)}:read`, {}),
    submitSlot: (id, widgetId, slotId, idempotencyKey, expectedWidgetRevision) => http.post<{ run_id: string }>(`${slot(id, widgetId, slotId)}:submit`, { idempotency_key: idempotencyKey, expected_widget_revision: expectedWidgetRevision }),
    search: async (query, options) => (await http.get<{ items: Security[] }>('/dashboard-market/search', { query }, options)).items,
    quotes: async (symbols, options) => (await postMarket<{ items: MarketSnapshot[] }>('/dashboard-market/quotes', { symbols }, options)).items,
    series: (symbol, days, adjustment, options) => postMarket<MarketSeries>('/dashboard-market/series', { symbol, days, adjustment }, options),
  };
}
