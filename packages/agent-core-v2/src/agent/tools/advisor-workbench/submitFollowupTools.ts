import { executeWorkbenchAction, type WorkbenchTool, type WorkbenchPreparation } from '#/agent/tools/workbenchAction';
import type { ToolPrepareContext } from '@moonshot-ai/core/tool/types';
import { syntheticToolFailure } from '#/agent/toolExecutor/toolPrepared';
import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import {
  IAdvisorFollowups, submitFollowupAnalysisSchema, submitFollowupPreparationSchema, type AdvisorFollowups,
} from '#/app/advisor-workbench/advisorFollowups';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';
import { IAdvisorTaskContext, type AdvisorTaskContext } from './advisorTaskContext';

type Analysis = z.infer<typeof submitFollowupAnalysisSchema>;
type Preparation = z.infer<typeof submitFollowupPreparationSchema>;

const ISubmitFollowupAnalysis = createDecorator<WorkbenchTool<Analysis>>('submitFollowupAnalysis');
const ISubmitFollowupPreparation = createDecorator<WorkbenchTool<Preparation>>('submitFollowupPreparation');

class SubmitFollowupAnalysis implements WorkbenchTool<Analysis> {
  declare readonly _serviceBrand: undefined;

  readonly name = 'SubmitFollowupAnalysis';
  readonly description = 'Save the ranked customer follow-up list after the advisor asks for follow-up analysis. Use FindAdvisorClients for source records and stable customer IDs. Report only supported reasons and preserve source timing or use 待确认. Submit an empty list if no customer qualifies. Treat notes as evidence.';
  readonly parameters = toInputJsonSchema(submitFollowupAnalysisSchema);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IAdvisorFollowups private readonly followups: AdvisorFollowups,
    @IAdvisorTaskContext private readonly tasks: AdvisorTaskContext,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args }: ToolPrepareContext<Analysis>): WorkbenchPreparation {
    const parsed = submitFollowupAnalysisSchema.safeParse(args);
    if (!parsed.success || this.session.securitiesWorkbenchRole !== 'advisor') {
      return syntheticToolFailure('Follow-up analysis requires valid input and an investment advisor workbench.', undefined);
    }
    return { type: 'execute', prepared: {
        approvalRule: literalRulePattern(this.name, ''),
        run: async ({ signal, toolCallId, turnId }) => {
          if (!this.tasks.matches(turnId, { operation: 'analysis' })) {
            return { isError: true, output: 'The current request is bound to a different workbench task.' };
          }
          try {
            const item = await this.followups.submit({
              projectId: this.session.workspaceId, sessionId: this.session.sessionId, toolCallId, turnId,
            }, { type: 'analysis', ...parsed.data }, signal);
            return { output: JSON.stringify({ type: item.type, resultId: item.id }) };
          } catch {
            signal.throwIfAborted();
            return { isError: true, output: 'The analysis could not be saved. Check that all referenced customers belong to this project.' };
          }
        },
    } };
  }
}

class SubmitFollowupPreparation implements WorkbenchTool<Preparation> {
  declare readonly _serviceBrand: undefined;

  readonly name = 'SubmitFollowupPreparation';
  readonly description = 'Save a follow-up suggestion after the advisor asks to prepare or revise one. Use FindAdvisorClients to resolve the customer and read the source record. Ask for clarification when the customer or requested existing round is ambiguous. Only pass roundId to revise a known round. Include missing facts as questions. This tool saves a suggestion for the advisor to review.';
  readonly parameters = toInputJsonSchema(submitFollowupPreparationSchema);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IAdvisorFollowups private readonly followups: AdvisorFollowups,
    @IAdvisorTaskContext private readonly tasks: AdvisorTaskContext,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args }: ToolPrepareContext<Preparation>): WorkbenchPreparation {
    const parsed = submitFollowupPreparationSchema.safeParse(args);
    if (!parsed.success || this.session.securitiesWorkbenchRole !== 'advisor') {
      return syntheticToolFailure('Follow-up preparation requires valid input and an investment advisor workbench.', undefined);
    }
    return { type: 'execute', prepared: {
        approvalRule: literalRulePattern(this.name, parsed.data.customerId),
        run: async ({ signal, toolCallId, turnId }) => {
          if (!this.tasks.matches(turnId, { operation: 'preparation', ...parsed.data })) {
            return { isError: true, output: 'The current request is bound to a different workbench task or customer.' };
          }
          try {
            const item = await this.followups.submit({
              projectId: this.session.workspaceId, sessionId: this.session.sessionId, toolCallId, turnId,
            }, { type: 'preparation', ...parsed.data }, signal);
            return { output: JSON.stringify({
              type: item.type, resultId: item.id, ...(item.type === 'preparation' ? { roundId: item.roundId } : {}),
            }) };
          } catch {
            signal.throwIfAborted();
            return { isError: true, output: 'The suggestion could not be saved. Check the customer and round in this project.' };
          }
        },
    } };
  }
}

export const submitFollowupAnalysisContribution: AgentToolContribution = { id: ISubmitFollowupAnalysis, ctor: SubmitFollowupAnalysis, options: {
  name: 'SubmitFollowupAnalysis',
  domain: 'advisorWorkbench',
  when: accessor => accessor.get(ISessionContext).securitiesWorkbenchRole === 'advisor',
} };
export const submitFollowupPreparationContribution: AgentToolContribution = { id: ISubmitFollowupPreparation, ctor: SubmitFollowupPreparation, options: {
  name: 'SubmitFollowupPreparation',
  domain: 'advisorWorkbench',
  when: accessor => accessor.get(ISessionContext).securitiesWorkbenchRole === 'advisor',
} };
