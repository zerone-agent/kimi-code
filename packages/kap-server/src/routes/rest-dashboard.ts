import { z } from 'zod';
import { dashboardIdSchema, dashboardSchema, dashboardWidgetStateSchema, securitySymbolSchema } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboard';
import { dashboardEditTargetSchema } from '@moonshot-ai/agent-core-v2/app/dashboard/dashboardStore';

export { dashboardSchema };
export const dashboardParams = z.strictObject({ dashboard_id: dashboardIdSchema });
export const dashboardWidgetParams = dashboardParams.extend({ widget_id: dashboardIdSchema });
export const createDashboardSchema = z.strictObject({ title: z.string().trim().min(1).max(120), preset: z.boolean(), workspace_id: z.string().min(1).max(200).optional() });
export const dashboardRevisionSchema = z.strictObject({ expected_revision: z.number().int().nonnegative() });
export const saveDashboardSchema = dashboardRevisionSchema.extend({ dashboard: dashboardSchema });
export const grantDashboardSchema = z.strictObject({ session_id: z.string().min(1).max(200), workspace_id: z.string().min(1).max(200), target: dashboardEditTargetSchema });
export const saveDashboardStateSchema = dashboardRevisionSchema.extend({ state: dashboardWidgetStateSchema });
export const dashboardQuotesSchema = z.strictObject({ dashboard_id: dashboardIdSchema.optional(), symbols: z.array(securitySymbolSchema).min(1).max(50) });
export const dashboardSeriesQuerySchema = z.strictObject({ dashboard_id: dashboardIdSchema.optional(), symbol: securitySymbolSchema, days: z.number().int().min(1).max(300), adjustment: z.enum(['none', 'forward', 'backward']) });

export const dashboardSecuritySchema = z.object({
  symbol: z.string(), name: z.string(), market: z.enum(['CN', 'HK', 'US']), exchange: z.string(), currency: z.string(), kind: z.enum(['stock', 'index']),
});
export const dashboardSnapshotSchema = z.object({
  security: dashboardSecuritySchema,
  price: z.number().nullable(), change: z.number().nullable(), change_percent: z.number().nullable(),
  open: z.number().nullable(), high: z.number().nullable(), low: z.number().nullable(), previous_close: z.number().nullable(),
  volume: z.number().nullable(), volume_unit: z.enum(['shares', 'currency']), market_cap: z.number().nullable(), source_time: z.string(), fetched_at: z.string(), source: z.string(),
});
export const dashboardSeriesSchema = z.object({
  security: dashboardSecuritySchema,
  adjustment: z.enum(['none', 'forward', 'backward']),
  bars: z.array(z.object({ date: z.string(), open: z.number(), high: z.number(), low: z.number(), close: z.number(), volume: z.number() })),
  volume_unit: z.enum(['shares', 'currency']), source: z.string(), source_time: z.string(), fetched_at: z.string(),
});
