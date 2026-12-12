import { CronCommandError, isError2, visibilityClientKind, type Scope } from '@moonshot-ai/agent-core-v2';
import { IDashboardBindingService } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboardBindings';
import { z } from 'zod';
import { errEnvelope, okEnvelope } from '../envelope';
import { callerClientKind } from '../lib/requestClientKind';
import { defineRoute, registerRouteGroup, type GetRouteHost, type PostRouteHost } from '../middleware/defineRoute';
import { ErrorCode } from '../protocol/error-codes';
import { authorizeDashboardSlotSchema, dashboardSlotDataSchema, dashboardSlotParams, submitDashboardSlotSchema } from '../protocol/rest-dashboard-bindings';
import { toWireWorkspaceTask } from '../protocol/workspace-task';
import { dashboardErrorEnvelope } from './dashboard';

export function registerDashboardBindingRoutes(app: GetRouteHost & PostRouteHost, core: Scope): void {
  const service = () => core.accessor.get(IDashboardBindingService);
  const visibility = (req: { headers: Record<string, unknown> }) => visibilityClientKind(callerClientKind(core, req.headers));
  const common = {
    method: 'POST' as const, params: dashboardSlotParams, querystring: z.strictObject({}), tags: ['dashboards'],
    errors: {
      [ErrorCode.DASHBOARD_DISABLED]: {}, [ErrorCode.DASHBOARD_NOT_FOUND]: {}, [ErrorCode.DASHBOARD_CONFLICT]: {},
      [ErrorCode.DASHBOARD_FORBIDDEN]: {}, [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.PERSISTENCE_FAILURE]: {},
      [ErrorCode.INTERNAL_ERROR]: {}, [ErrorCode.SCHEDULED_TASK_CONFLICT]: {},
    },
  };
  const base = '/dashboards/{dashboard_id}/widgets/{widget_id}/slots/{slot_id}([a-z][a-z0-9_]*)::';
  registerRouteGroup(app, [
    defineRoute({ ...common, path: base + 'authorize', operationId: 'authorizeDashboardSlot', body: authorizeDashboardSlotSchema,
      success: { data: z.object({ authorized: z.literal(true) }) } }, async (req, reply) => {
      await service().authorize(req.params, req.body.expected_revision, visibility(req));
      reply.send(okEnvelope({ authorized: true }, req.id));
    }),
    defineRoute({ ...common, path: base + 'read', operationId: 'readDashboardSlot', body: z.strictObject({}),
      success: { data: dashboardSlotDataSchema } }, async (req, reply) => {
      const data = await service().read(req.params, visibility(req));
      reply.send(okEnvelope(data.kind === 'task' ? { kind: data.kind, task: toWireWorkspaceTask(data.task) } : data, req.id));
    }),
    defineRoute({ ...common, path: base + 'submit', operationId: 'submitDashboardSlot', body: submitDashboardSlotSchema,
      success: { data: z.object({ run_id: z.string() }) } }, async (req, reply) => {
      reply.send(okEnvelope(await service().submit(req.params, req.body.idempotency_key, req.body.expected_widget_revision, visibility(req)), req.id));
    }),
  ], { errorResponse: (error, id) => {
    if (error instanceof CronCommandError) return errEnvelope(ErrorCode.SCHEDULED_TASK_CONFLICT, error.message, id);
    if (isError2(error) && error.code.startsWith('fs.')) return errEnvelope(ErrorCode.DASHBOARD_FORBIDDEN, 'The bound file is unavailable, too large, or outside the allowed workspace', id);
    return dashboardErrorEnvelope(error, id);
  } });
}
