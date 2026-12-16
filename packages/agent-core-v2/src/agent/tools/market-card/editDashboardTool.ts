import { executeWorkbenchAction, type WorkbenchTool, type WorkbenchPreparation } from '#/agent/tools/workbenchAction';
import type { ToolPrepareContext } from '@moonshot-ai/core/tool/types';
import { syntheticToolFailure } from '#/agent/toolExecutor/toolPrepared';
import { v4 as uuid } from 'uuid';
import { z } from 'zod';
import { createDecorator } from '#/_base/di/instantiation';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import { createDashboardWidget, dashboardIdSchema, widgetConfigSchema, widgetKindSchema } from '#/app/dashboard/dashboard';
import { IDashboardService } from '#/app/dashboard/dashboardService';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';
import DESCRIPTION from './edit-dashboard.md?raw';

export const editDashboardInputSchema = z.strictObject({
  dashboard_id: dashboardIdSchema,
  action: z.enum(['read', 'update_widget', 'add_widget', 'remove_widget', 'rollback_widget', 'update_board']),
  expected_revision: z.number().int().nonnegative().optional(),
  widget_id: dashboardIdSchema.optional(),
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  kind: widgetKindSchema.optional(),
  config: widgetConfigSchema.partial().optional(),
});
type EditDashboardInput = z.infer<typeof editDashboardInputSchema>;
export const IEditDashboardTool = createDecorator<WorkbenchTool<EditDashboardInput>>('editDashboardTool');

export class EditDashboardTool implements WorkbenchTool<EditDashboardInput> {
  declare readonly _serviceBrand: undefined;
  readonly name = 'EditDashboard';
  readonly description = DESCRIPTION;
  readonly parameters = toInputJsonSchema(editDashboardInputSchema);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IDashboardService private readonly dashboards: IDashboardService,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args: input }: ToolPrepareContext<EditDashboardInput>): WorkbenchPreparation {
    const result = editDashboardInputSchema.safeParse(input);
    if (!result.success) return syntheticToolFailure(result.error.message, undefined);
    const args = result.data;
    const summary = `${args.action}: ${args.title ?? args.widget_id ?? args.dashboard_id}`;
    return { type: 'execute', prepared: {
        description: summary,
        display: { kind: 'generic', summary, detail: args },
        approvalRule: literalRulePattern(this.name, JSON.stringify(args)),
        run: async ({ signal }) => {
          signal.throwIfAborted();
          try {
            const { sessionId, workspaceId } = this.session;
            const board = await this.dashboards.getForSession(args.dashboard_id, sessionId, workspaceId);
            if (args.action === 'read') return { output: JSON.stringify(board) };
            if (args.expected_revision === undefined) throw new Error('Read the dashboard first and supply expected_revision for every change');
            if (board.revision !== args.expected_revision) throw new Error('Dashboard changed. Read it again before editing');
            const widget = board.widgets.find(candidate => candidate.id === args.widget_id);
            switch (args.action) {
              case 'update_board':
                if (args.title !== undefined) board.title = args.title;
                if (args.description !== undefined) board.description = args.description;
                break;
              case 'add_widget': {
                if (!args.kind || !args.title) throw new Error('Provide kind and title for a new widget');
                const added = createDashboardWidget(args.kind, args.title);
                added.config = widgetConfigSchema.parse({ ...added.config, ...args.config });
                board.widgets.push(added);
                const y = Math.max(0, ...board.placements.map(item => item.grid.y + item.grid.h));
                board.placements.push({ id: uuid(), widget_id: added.id, grid: { x: 0, y, w: 6, h: 6 }, free: { x: 0, y: Math.min(y * 48, 9000), w: 540, h: 320 }, z: board.placements.length, view: {} });
                break;
              }
              case 'update_widget':
                if (!widget) throw new Error('Widget not found');
                if (args.title !== undefined) widget.title = args.title;
                if (args.kind !== undefined) widget.kind = args.kind;
                widget.config = widgetConfigSchema.parse({ ...widget.config, ...args.config });
                for (const placement of board.placements) {
                  if (placement.widget_id !== widget.id) continue;
                  if (args.config?.symbols !== undefined) delete placement.view.symbol;
                  if (args.config?.period !== undefined) delete placement.view.period;
                }
                break;
              case 'remove_widget':
                if (!widget) throw new Error('Widget not found');
                board.widgets = board.widgets.filter(item => item.id !== widget.id);
                board.placements = board.placements.filter(item => item.widget_id !== widget.id);
                for (const remaining of board.widgets) {
                  if (remaining.config.linked_widget_id === widget.id) delete remaining.config.linked_widget_id;
                }
                break;
              case 'rollback_widget':
                if (!widget?.previous) throw new Error('No previous widget revision is available');
                widget.config = widget.previous.config;
                widget.kind = widget.previous.kind;
                widget.title = widget.previous.title;
                break;
            }
            signal.throwIfAborted();
            const saved = await this.dashboards.saveForSession(board.id, sessionId, workspaceId, args.expected_revision, board, signal);
            return { output: JSON.stringify({ dashboard_id: saved.id, revision: saved.revision, widgets: saved.widgets.map(item => ({ id: item.id, title: item.title, kind: item.kind, revision: item.revision })) }) };
          } catch (error) {
            signal.throwIfAborted();
            return { isError: true, output: error instanceof Error ? error.message : String(error) };
          }
        },
    } };
  }
}

export const editDashboardToolContribution: AgentToolContribution = { id: IEditDashboardTool, ctor: EditDashboardTool, options: {
  name: 'EditDashboard', domain: 'dashboard',
  when: accessor => {
    const kind = accessor.get(ISessionContext).clientKind;
    return kind === 'desktop' || kind === 'desktop/rc' || kind === 'cli/web' || kind === 'cli/rc';
  },
} };
