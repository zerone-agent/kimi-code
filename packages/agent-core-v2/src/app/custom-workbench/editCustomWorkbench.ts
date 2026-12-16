import { executeWorkbenchAction, type WorkbenchTool, type WorkbenchPreparation } from '#/agent/tools/workbenchAction';
import type { ToolPrepareContext } from '@moonshot-ai/core/tool/types';
import { syntheticToolFailure } from '#/agent/toolExecutor/toolPrepared';
import { z } from 'zod';
import { createDecorator } from '#/_base/di/instantiation';
import { IAgentToolPolicyService } from '#/agent/toolPolicy/toolPolicy';
import { IAgentToolRegistryService } from '#/agent/toolRegistry/toolRegistry';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';
import { presetWorkbenchTabs, updateCustomWorkbench } from './customWorkbenchManifest';
import UI_GUIDELINES from './workbench-ui.md?raw';
import { ICustomWorkbench, type CustomWorkbenchService } from './customWorkbenchService';

const runtimeInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('describe') }),
  z.strictObject({ action: z.literal('query'), revision: z.number().int().positive(), tab_id: z.string().max(50), binding_id: z.string().max(50) }),
  z.strictObject({ action: z.literal('run'), revision: z.number().int().positive(), tool_id: z.string().max(50), values: z.record(z.string(), z.string().max(4000)).optional() }),
]);
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('read') }),
  z.strictObject({ action: z.literal('update'), expected_revision: z.number().int().positive(), patch: updateCustomWorkbench }),
]);

const editParameters = z.strictObject({
  action: z.enum(['read', 'update']),
  expected_revision: z.number().int().positive().optional().describe('Required for update. Use the revision returned by read.'),
  patch: updateCustomWorkbench.optional().describe('Required for update. Include only the fields to replace.'),
});
const runtimeParameters = z.strictObject({
  action: z.enum(['describe', 'run', 'query']),
  tab_id: z.string().max(50).optional().describe('For query, use the tab_id from describe.'),
  binding_id: z.string().max(50).optional().describe('For query, use the binding id on that tab.'),
  revision: z.number().int().positive().optional().describe('Required for run or query. Use the revision returned by describe.'),
  tool_id: z.string().max(50).optional().describe('Required for run. Use a tool ID returned by describe.'),
  values: z.record(z.string(), z.string().max(4000)).optional().describe('Values keyed by collection field ID for a write tool.'),
});

const IEditCustomWorkbench = createDecorator<WorkbenchTool<z.infer<typeof input>>>('editCustomWorkbench');

class EditCustomWorkbench implements WorkbenchTool<z.infer<typeof input>> {
  declare readonly _serviceBrand: undefined;
  readonly name = 'EditCustomWorkbench';
  readonly description = [
    'Read the project workbench draft and its UI guidelines before editing tabs, pages, skills, prompts or tool contracts. Update only requested fields using the returned draft revision. Updates are staged for user preview and activation.',
    'To add a form with recent records or a chat handoff, use patch.record_form with a unique id, label, fields and optional chat_label. This creates the page and matching tools in one step without HTML. Do not also send tabs, collections, tools or web.',
    'For other page changes, send the complete ordered patch.tabs array. Preserve unchanged pages including web, bindings, refresh_seconds and advisor_sources. A native ID with web becomes a custom page. Omit web on a native ID to use its native view.',
    'Design data views in web using tab.bindings and dashboard.query(id). For other MCP tools use the active chat_tools catalog and dashboard.requestTool(id, values). Never fetch external URLs or ask for files when a suitable data source is available.',
    'Pages use sandboxed HTML, CSS and JavaScript. Keep collection field IDs stable and use declared tool IDs. Await dashboard.readSlot(toolId) for list_records and dashboard.writeSlot(toolId, values) for add_record. Pass a map of field IDs to strings. Writes require user confirmation.',
    'Use await dashboard.submit(listToolId) to summarize saved records, or await dashboard.submit(addToolId, values) to discuss unsaved form fields. Reuse the collection’s existing tools. This only offers a draft for confirmation, never sends or saves. Preview reads return empty lists and writes and chat actions are unavailable.',
    "Load records on page open and use document.addEventListener('workbench-refresh', load) to reload them after chat updates without clearing unsaved inputs.",
  ].join(' ');
  readonly parameters = toInputJsonSchema(editParameters);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IAgentToolRegistryService private readonly registry: IAgentToolRegistryService,
    @IAgentToolPolicyService private readonly policy: IAgentToolPolicyService,
    @ICustomWorkbench private readonly workbenches: CustomWorkbenchService,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args }: ToolPrepareContext<z.infer<typeof input>>): WorkbenchPreparation {
    const parsed = input.safeParse(args);
    if (!parsed.success) return syntheticToolFailure(parsed.error.message, undefined);
    const action = parsed.data;
    return { type: 'execute', prepared: {
        description: action.action === 'read' ? '读取工作台草稿与页面规范' : action.patch.record_form
          ? `在工作台草稿中添加「${action.patch.record_form.label}」表单、记录列表和对话入口`
          : `更新工作台草稿（当前版本 ${action.expected_revision}）`,
        approvalRule: literalRulePattern(this.name, action.action),
        run: async ({ signal }) => {
          const { workspaceId, sessionId } = this.session;
          try {
            signal.throwIfAborted();
            const document = action.action === 'read'
              ? await this.workbenches.readForEditor(workspaceId, sessionId)
              : await this.workbenches.edit(workspaceId, sessionId, action.expected_revision, action.patch, signal);
            return { output: JSON.stringify(action.action === 'read'
              ? {
                  ...document.draft, preset: document.preset,
                  native_tabs: presetWorkbenchTabs(document.preset), ui_guidelines: UI_GUIDELINES,
                  chat_tools: this.registry.list()
                    .filter(tool => tool.source === 'mcp' && this.policy.isToolActive(tool.name, tool.source))
                    .map(({ name, description, parameters }) => {
                      const fields = parameters?.['properties'];
                      return {
                        name, description: description.slice(0, 180),
                        inputs: fields && typeof fields === 'object' ? Object.keys(fields) : [],
                      };
                    }),
                }
              : document.draft) };
          } catch (error) {
            signal.throwIfAborted();
            return { isError: true, output: error instanceof Error ? error.message : 'The workbench draft could not be accessed.' };
          }
        },
    } };
  }
}

export const editCustomWorkbenchContribution: AgentToolContribution = { id: IEditCustomWorkbench, ctor: EditCustomWorkbench, options: {
  name: 'EditCustomWorkbench',
  domain: 'advisorWorkbench',
  when: accessor => {
    const session = accessor.get(ISessionContext);
    return session.securitiesWorkbenchRole !== undefined &&
      accessor.get(ICustomWorkbench).canEdit(session.workspaceId, session.sessionId);
  },
} };


const IRunCustomWorkbench = createDecorator<WorkbenchTool<z.infer<typeof runtimeInput>>>('runCustomWorkbench');

class RunCustomWorkbench implements WorkbenchTool<z.infer<typeof runtimeInput>> {
  declare readonly _serviceBrand: undefined;
  readonly name = 'RunCustomWorkbench';
  readonly description = 'Read the enabled project workbench tool contracts, then run a record tool by ID or query a read-only page binding by tab_id and binding_id with the returned revision. Tool calls use the current project and session.';
  readonly parameters = toInputJsonSchema(runtimeParameters);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @ICustomWorkbench private readonly workbenches: CustomWorkbenchService,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args }: ToolPrepareContext<z.infer<typeof runtimeInput>>): WorkbenchPreparation {
    const parsed = runtimeInput.safeParse(args);
    if (!parsed.success) return syntheticToolFailure(parsed.error.message, undefined);
    const action = parsed.data;
    return { type: 'execute', prepared: {
        description: action.action === 'describe' ? '查看当前工作台的工具和字段'
          : action.action === 'query' ? `查询工作台数据「${action.tab_id} / ${action.binding_id}」` : `调用工作台工具「${action.tool_id}」`,
        approvalRule: literalRulePattern(this.name, action.action === 'run' ? action.tool_id : action.action === 'query' ? 'query:' + action.tab_id + ':' + action.binding_id : 'describe'),
        run: async ({ signal, turnId, toolCallId }) => {
          const { workspaceId, sessionId } = this.session;
          try {
            if (action.action === 'describe') {
              const active = await this.workbenches.activeFor(workspaceId);
              if (!active) return { isError: true, output: 'This project has no enabled custom workbench.' };
              const { collections, tools, skills } = active.definition;
              const queries = active.definition.tabs?.flatMap(tab => (tab.bindings ?? [])
                .filter(binding => binding.tool !== 'chat')
                .map(binding => ({ tab_id: tab.id, label: tab.label, ...binding })));
              return { output: JSON.stringify({ revision: active.revision, collections, tools, skills, ...(queries?.length ? { queries } : {}) }) };
            }
            if (action.action === 'query') {
              const result = await this.workbenches.query(workspaceId, {
                session_id: sessionId, revision: action.revision, tab_id: action.tab_id, binding_id: action.binding_id,
              }, signal);
              return { output: JSON.stringify(result) };
            }
            const result = await this.workbenches.run(workspaceId, {
              sessionId, revision: action.revision, toolId: action.tool_id, trace: { turnId, toolCallId }, ...(action.values ? { values: action.values } : {}),
            }, signal);
            return { output: JSON.stringify(result) };
          } catch (error) {
            signal.throwIfAborted();
            return { isError: true, output: error instanceof Error ? error.message : 'The workbench tool could not be run.' };
          }
        },
    } };
  }
}

export const runCustomWorkbenchContribution: AgentToolContribution = { id: IRunCustomWorkbench, ctor: RunCustomWorkbench, options: {
  name: 'RunCustomWorkbench',
  domain: 'advisorWorkbench',
  when: accessor => {
    const session = accessor.get(ISessionContext);
    return session.securitiesWorkbenchRole !== undefined &&
      accessor.get(ICustomWorkbench).hasActive(session.workspaceId);
  },
} };
