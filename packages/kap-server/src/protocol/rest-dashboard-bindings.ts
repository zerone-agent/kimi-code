import { fsReadResponseSchema } from '@moonshot-ai/agent-core-v2/project/projectFs/fs';
import { z } from 'zod';
import { dashboardRevisionSchema, dashboardSnapshotSchema, dashboardWidgetParams } from './rest-dashboard';
import { workspaceTaskSchema } from './rest-workspace-task';

export const dashboardSlotParams = dashboardWidgetParams.extend({ slot_id: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/u) });
export const authorizeDashboardSlotSchema = dashboardRevisionSchema;
export const submitDashboardSlotSchema = z.strictObject({ idempotency_key: z.string().trim().min(1).max(200), expected_widget_revision: z.number().int().nonnegative() });
export const dashboardSlotDataSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file'), file: fsReadResponseSchema }),
  z.object({ kind: z.literal('task'), task: workspaceTaskSchema }),
  z.object({ kind: z.literal('quotes'), items: z.array(dashboardSnapshotSchema) }),
]);
