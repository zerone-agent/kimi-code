import { v4 as uuid } from 'uuid';
import { z } from 'zod';

export const dashboardIdSchema = z.uuid();
export const dashboardWidgetStateSchema = z.record(z.string().max(100), z.json()).meta({ additionalProperties: {} });
export const securitySymbolSchema = z.string().regex(/^(?:(?:sh|sz|bj)\d{6}|hk(?:\d{5}|HSI|HSCEI|HSTECH)|us(?:\.(?:DJI|IXIC|INX)|[A-Z][A-Z0-9.-]{0,24}))$/u);
export const widgetKindSchema = z.enum(['indices', 'watchlist', 'candles', 'heatmap', 'clock', 'note', 'todo', 'html']);
export const widgetConfigSchema = z.strictObject({
  symbols: z.array(securitySymbolSchema).max(50).default([]),
  period: z.enum(['60', '150', '300']).default('150'),
  adjustment: z.enum(['none', 'forward', 'backward']).default('forward'),
  averages: z.array(z.enum(['5', '20'])).max(2).default(['5', '20']),
  refresh_seconds: z.number().int().min(30).max(3600).default(60),
  linked_widget_id: dashboardIdSchema.optional(),
  text: z.string().max(20000).default(''),
  html: z.string().max(250000).default(''),
  tasks: z.array(z.strictObject({ id: z.string().min(1).max(100), text: z.string().max(1000), done: z.boolean() })).max(200).default([]),
  data_slots: z.array(z.strictObject({
    id: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
    kind: z.enum(['quotes', 'file', 'task']),
    symbols: z.array(securitySymbolSchema).max(50).optional(),
    workspace_id: z.string().min(1).max(200).optional(),
    path: z.string().max(2000).optional(),
    task_id: z.string().max(200).optional(),
    session_id: z.string().min(1).max(200).optional(),
  })).max(20).default([]),
});
export const dashboardWidgetSchema = z.strictObject({
  id: dashboardIdSchema,
  kind: widgetKindSchema,
  title: z.string().trim().min(1).max(120),
  revision: z.number().int().nonnegative(),
  config: widgetConfigSchema,
  state: dashboardWidgetStateSchema.default({}),
  previous: z.strictObject({ kind: widgetKindSchema, title: z.string().trim().min(1).max(120), config: widgetConfigSchema, revision: z.number().int().nonnegative() }).optional(),
});
export const dashboardGridRectSchema = z.strictObject({
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(1000),
  w: z.number().int().min(2).max(12),
  h: z.number().int().min(2).max(40),
}).refine(rect => rect.x + rect.w <= 12, 'Card extends outside the grid');
export const dashboardFreeRectSchema = z.strictObject({
  x: z.number().min(0).max(10000),
  y: z.number().min(0).max(10000),
  w: z.number().min(240).max(2400),
  h: z.number().min(160).max(2400),
});
export const dashboardPlacementSchema = z.strictObject({
  id: dashboardIdSchema,
  widget_id: dashboardIdSchema,
  grid: dashboardGridRectSchema,
  free: dashboardFreeRectSchema,
  z: z.number().int().min(0).max(1000),
  view: z.strictObject({ symbol: securitySymbolSchema.optional(), period: z.enum(['60', '150', '300']).optional() }),
});
export const dashboardSchema = z.strictObject({
  id: dashboardIdSchema,
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  revision: z.number().int().nonnegative(),
  workspace_id: z.string().min(1).max(200).optional(),
  execution_workspace_id: z.string().min(1).max(200).optional(),
  layout: z.enum(['grid', 'free']),
  widgets: z.array(dashboardWidgetSchema).max(60),
  placements: z.array(dashboardPlacementSchema).max(100),
  preset: z.strictObject({ id: z.literal('securities'), version: z.literal(1) }).optional(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
}).superRefine((board, ctx) => {
  const ids = new Set(board.widgets.map(widget => widget.id));
  if (ids.size !== board.widgets.length || new Set(board.placements.map(item => item.id)).size !== board.placements.length) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate widget or placement identity' });
  }
  for (const placement of board.placements) {
    if (!ids.has(placement.widget_id)) ctx.addIssue({ code: 'custom', message: 'Placement references a missing widget' });
  }
  for (const widget of board.widgets) {
    if (widget.config.linked_widget_id && !board.widgets.some(candidate => candidate.id === widget.config.linked_widget_id && candidate.kind === 'candles')) {
      ctx.addIssue({ code: 'custom', message: 'Watchlist link must reference a chart in this dashboard' });
    }
  }
});

export type DashboardWidgetKind = z.infer<typeof widgetKindSchema>;
export type DashboardWidgetConfig = z.infer<typeof widgetConfigSchema>;
export type DashboardWidget = z.infer<typeof dashboardWidgetSchema>;
export type DashboardPlacement = z.infer<typeof dashboardPlacementSchema>;
export type DashboardGridRect = z.infer<typeof dashboardGridRectSchema>;
export type DashboardFreeRect = z.infer<typeof dashboardFreeRectSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;

export interface DashboardEditTarget {
  widget_id?: string;
  widget_revision?: number;
  selector?: string;
}

export function createDashboardWidget(kind: DashboardWidgetKind, title: string): DashboardWidget {
  return { id: uuid(), kind, title, revision: 0, config: widgetConfigSchema.parse({}), state: {} };
}

export function createDashboard(title: string, preset: boolean, workspaceId?: string): Dashboard {
  const now = new Date().toISOString();
  const board: Dashboard = {
    id: uuid(), title, description: '', revision: 0, layout: 'grid', widgets: [], placements: [], created_at: now, updated_at: now,
    ...(workspaceId ? { workspace_id: workspaceId, execution_workspace_id: workspaceId } : {}),
  };
  if (!preset) return board;
  board.preset = { id: 'securities', version: 1 };
  board.description = 'A 股为主，港美市场一览。拖动卡片标题调整布局，编辑卡片选择你关注的证券。';
  const indices = createDashboardWidget('indices', '全球指数');
  indices.config.symbols = ['sh000001', 'sz399001', 'sz399006', 'hkHSI', 'us.INX', 'us.IXIC'];
  const watchlist = createDashboardWidget('watchlist', '我的自选');
  watchlist.config.symbols = ['sh600519', 'sz300750', 'sh601318', 'hk00700', 'usAAPL'];
  const candles = createDashboardWidget('candles', '价格与成交量');
  candles.config.symbols = ['sh600519'];
  watchlist.config.linked_widget_id = candles.id;
  const heatmap = createDashboardWidget('heatmap', 'A 股样本热力图');
  heatmap.config.symbols = ['sh600519', 'sz300750', 'sh601318', 'sh601398', 'sh601857', 'sz000333', 'sz002594', 'sh600036'];
  const clock = createDashboardWidget('clock', '市场时钟');
  board.widgets = [indices, watchlist, candles, heatmap, clock];
  const positions: DashboardGridRect[] = [
    { x: 0, y: 0, w: 12, h: 4 }, { x: 0, y: 4, w: 4, h: 7 }, { x: 4, y: 4, w: 8, h: 10 },
    { x: 0, y: 14, w: 8, h: 6 }, { x: 8, y: 14, w: 4, h: 8 },
  ];
  board.placements = board.widgets.map((widget, index) => {
    const grid = positions[index]!;
    return { id: uuid(), widget_id: widget.id, grid, free: { x: grid.x * 90, y: grid.y * 48, w: grid.w * 90 - 12, h: Math.max(160, grid.h * 48 - 12) }, z: index, view: {} };
  });
  return board;
}
