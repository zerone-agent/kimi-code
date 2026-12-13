import { IPluginService, IProjectInstanceManager, visibilityClientKind, type Scope } from '@moonshot-ai/agent-core-v2';
import { IDashboardService } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboardService';
import { DashboardError } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboardStore';
import { createDatasourceHistory, createDatasourceQuote } from '@moonshot-ai/agent-core-v2/app/dashboard/datasourceHistory';
import { KimiDatasourceConnection } from '@moonshot-ai/agent-core-v2/app/marketCards/kimiDatasource';
import { IDashboardMarketData } from '@moonshot-ai/agent-core-v2/app/dashboard/marketData';
import { z } from 'zod';
import { errEnvelope, okEnvelope } from '../envelope';
import { callerClientKind } from '../lib/requestClientKind';
import { defineRoute, registerRouteGroup, type GetRouteHost, type PostRouteHost } from '../middleware/defineRoute';
import { ErrorCode } from '../protocol/error-codes';
import {
  createDashboardSchema, dashboardParams, dashboardQuotesSchema, dashboardRevisionSchema, dashboardSchema,
  dashboardSecuritySchema, dashboardSeriesQuerySchema, dashboardSeriesSchema, dashboardSnapshotSchema,
  dashboardWidgetParams, grantDashboardSchema, saveDashboardSchema, saveDashboardStateSchema,
} from '../protocol/rest-dashboard';

const dashboardErrors = {
  disabled: ErrorCode.DASHBOARD_DISABLED,
  not_found: ErrorCode.DASHBOARD_NOT_FOUND,
  conflict: ErrorCode.DASHBOARD_CONFLICT,
  invalid: ErrorCode.VALIDATION_FAILED,
  forbidden: ErrorCode.DASHBOARD_FORBIDDEN,
  storage: ErrorCode.PERSISTENCE_FAILURE,
} as const;

export function dashboardErrorEnvelope(error: unknown, requestId: string) {
  if (error instanceof DashboardError) return errEnvelope(dashboardErrors[error.kind], error.message, requestId);
  if (error instanceof z.ZodError) return errEnvelope(ErrorCode.VALIDATION_FAILED, 'Invalid dashboard input', requestId);
  return errEnvelope(ErrorCode.INTERNAL_ERROR, 'Dashboard operation failed. Existing saved content has been preserved.', requestId);
}

export function registerDashboardRoutes(app: GetRouteHost & PostRouteHost, core: Scope): void {
  const service = () => core.accessor.get(IDashboardService);
  const visibility = (req: { headers: Record<string, unknown> }) => visibilityClientKind(callerClientKind(core, req.headers));
  const market = core.accessor.get(IDashboardMarketData);
  const datasource = new KimiDatasourceConnection(core.accessor.get(IPluginService), core.accessor.get(IProjectInstanceManager));
  const marketWorkspace = async (dashboardId: string | undefined, req: { headers: Record<string, unknown> }) => {
    if (!dashboardId) return;
    const board = await service().get(dashboardId, visibility(req));
    return board.workspace_id ?? board.execution_workspace_id;
  };
  const common = {
    tags: ['dashboards'], querystring: z.strictObject({}),
    errors: {
      [ErrorCode.DASHBOARD_DISABLED]: {}, [ErrorCode.DASHBOARD_NOT_FOUND]: {}, [ErrorCode.DASHBOARD_CONFLICT]: {},
      [ErrorCode.DASHBOARD_FORBIDDEN]: {}, [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.PERSISTENCE_FAILURE]: {}, [ErrorCode.INTERNAL_ERROR]: {},
    },
  };
  const base = '/dashboards/{dashboard_id}';
  registerRouteGroup(app, [
    defineRoute({ ...common, method: 'GET', path: '/dashboards', operationId: 'listDashboards',
      querystring: z.strictObject({ workspace_id: z.string().min(1).max(200).optional() }), success: { data: z.object({ items: z.array(dashboardSchema) }) } },
    async (req, reply) => { reply.send(okEnvelope({ items: await service().list(req.query.workspace_id, visibility(req)) }, req.id)); }),
    defineRoute({ ...common, method: 'POST', path: '/dashboards', operationId: 'createDashboard', body: createDashboardSchema, success: { data: dashboardSchema } },
    async (req, reply) => { reply.send(okEnvelope(await service().create(req.body, visibility(req)), req.id)); }),
    defineRoute({ ...common, method: 'GET', path: base, operationId: 'getDashboard', params: dashboardParams, success: { data: dashboardSchema } },
    async (req, reply) => { reply.send(okEnvelope(await service().get(req.params.dashboard_id, visibility(req)), req.id)); }),
    defineRoute({ ...common, method: 'POST', path: base, operationId: 'saveDashboard', params: dashboardParams, body: saveDashboardSchema, success: { data: dashboardSchema } },
    async (req, reply) => { reply.send(okEnvelope(await service().save(req.params.dashboard_id, req.body.expected_revision, req.body.dashboard, visibility(req)), req.id)); }),
    defineRoute({ ...common, method: 'POST', path: base + '([a-fA-F0-9-]+)::delete', operationId: 'deleteDashboard', params: dashboardParams, body: dashboardRevisionSchema, success: { data: z.object({ deleted: z.literal(true) }) } },
    async (req, reply) => { await service().remove(req.params.dashboard_id, req.body.expected_revision, visibility(req)); reply.send(okEnvelope({ deleted: true }, req.id)); }),
    defineRoute({ ...common, method: 'POST', path: base + '([a-fA-F0-9-]+)::grant', operationId: 'grantDashboardEdit', params: dashboardParams, body: grantDashboardSchema, success: { data: z.object({ granted: z.literal(true) }) } },
    async (req, reply) => { await service().grant(req.params.dashboard_id, req.body.session_id, req.body.workspace_id, req.body.target, visibility(req)); reply.send(okEnvelope({ granted: true }, req.id)); }),
    defineRoute({ ...common, method: 'POST', path: base + '/widgets/{widget_id}/state', operationId: 'saveDashboardWidgetState', params: dashboardWidgetParams, body: saveDashboardStateSchema, success: { data: dashboardSchema } },
    async (req, reply) => { reply.send(okEnvelope(await service().saveWidgetState(req.params.dashboard_id, req.params.widget_id, req.body.expected_revision, req.body.state, visibility(req)), req.id)); }),
    defineRoute({ ...common, method: 'GET', path: '/dashboard-market/search', operationId: 'searchDashboardSecurities',
      querystring: z.strictObject({ query: z.string().trim().min(1).max(100) }), success: { data: z.object({ items: z.array(dashboardSecuritySchema) }) } },
    async (req, reply) => { reply.send(okEnvelope({ items: await market.search(req.query.query) }, req.id)); }),
    defineRoute({ ...common, method: 'POST', path: '/dashboard-market/quotes', operationId: 'getDashboardQuotes', body: dashboardQuotesSchema, success: { data: z.object({ items: z.array(dashboardSnapshotSchema) }) } },
    async (req, reply) => {
      const workspaceId = await marketWorkspace(req.body.dashboard_id, req);
      const quoteSource = workspaceId ? { workspaceId, read: createDatasourceQuote(datasource, workspaceId) } : undefined;
      reply.send(okEnvelope({ items: await market.snapshots(req.body.symbols, undefined, quoteSource) }, req.id));
    }),
    defineRoute({ ...common, method: 'POST', path: '/dashboard-market/series', operationId: 'getDashboardSeries', body: dashboardSeriesQuerySchema, success: { data: dashboardSeriesSchema } },
    async (req, reply) => {
      const { dashboard_id, symbol, days, adjustment } = req.body;
      const workspaceId = await marketWorkspace(dashboard_id, req);
      const history = workspaceId ? { workspaceId, read: createDatasourceHistory(datasource, workspaceId) } : undefined;
      reply.send(okEnvelope(await market.series(symbol, days, adjustment, undefined, history), req.id));
    }),
  ], { errorResponse: dashboardErrorEnvelope });
}
