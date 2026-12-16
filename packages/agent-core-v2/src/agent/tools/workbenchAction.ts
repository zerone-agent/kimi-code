import type { ToolExecuteContext, ToolPreparation } from '@moonshot-ai/core/tool/types';
import type { AgentToolContext, AgentToolFields, NativeAgentTool } from '#/agent/toolExecutor/toolExecutor';
import type { AgentToolPrepared } from '#/agent/toolExecutor/toolPrepared';
import { openFieldsFromResultData, toolResultDataToReturn, type AgentToolResultData } from '#/agent/toolExecutor/toolResult';

export interface WorkbenchContext {
  readonly turnId: number;
  readonly toolCallId: string;
  readonly signal: AbortSignal;
}

interface WorkbenchAction extends AgentToolPrepared {
  readonly run: (context: WorkbenchContext) => Promise<AgentToolResultData>;
}

export type WorkbenchTool<Input> = NativeAgentTool<Input, WorkbenchAction | undefined>;
export type WorkbenchPreparation = ToolPreparation<WorkbenchAction | undefined>;

export async function executeWorkbenchAction(ctx: ToolExecuteContext<unknown, AgentToolContext, AgentToolFields, WorkbenchAction | undefined>) {
  if (!ctx.prepared) throw new Error("Missing workbench action");
  const result = await ctx.prepared.run({ signal: ctx.signal, turnId: ctx.context.turnId, toolCallId: ctx.call.id });
  ctx.set({ ...openFieldsFromResultData(result) });
  return toolResultDataToReturn(result, ctx.call.name);
}
