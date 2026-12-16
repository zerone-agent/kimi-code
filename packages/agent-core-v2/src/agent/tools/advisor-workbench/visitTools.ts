import { executeWorkbenchAction, type WorkbenchTool, type WorkbenchPreparation, type WorkbenchContext } from '#/agent/tools/workbenchAction';
import type { ToolPrepareContext } from '@moonshot-ai/core/tool/types';
import { syntheticToolFailure } from '#/agent/toolExecutor/toolPrepared';
import { z } from 'zod';

import { createDecorator, type ServicesAccessor } from '#/_base/di/instantiation';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import {
  IAdvisorRecords, AdvisorRecordError, archiveAdvisorVisitSchema, submitAdvisorRecapSchema, updateAdvisorTaskSchema,
  type AdvisorRecords,
} from '#/app/advisor-workbench/advisorRecords';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';
import { IAdvisorTaskContext, type AdvisorTaskContext } from './advisorTaskContext';

const roundId = z.string().regex(/^[a-f0-9]{64}$/);
const listInput = z.strictObject({
  roundId: roundId.optional(),
  customerId: z.uuid().optional(),
});
const archiveInput = archiveAdvisorVisitSchema.extend({ roundId });
const updateInput = updateAdvisorTaskSchema.extend({ roundId, taskId: roundId });
const IFindAdvisorVisits = createDecorator<WorkbenchTool<z.infer<typeof listInput>>>('findAdvisorVisits');
const ISubmitAdvisorRecap = createDecorator<WorkbenchTool<z.infer<typeof submitAdvisorRecapSchema>>>('submitAdvisorRecap');
const IArchiveAdvisorVisit = createDecorator<WorkbenchTool<z.infer<typeof archiveInput>>>('archiveAdvisorVisit');
const IUpdateAdvisorTask = createDecorator<WorkbenchTool<z.infer<typeof updateInput>>>('updateAdvisorTask');

abstract class AdvisorVisitTool<Schema extends z.ZodType> implements WorkbenchTool<z.infer<Schema>> {
  declare readonly _serviceBrand: undefined;
  abstract readonly name: string;
  abstract readonly description: string;
  protected abstract readonly schema: Schema;

  constructor(
    @ISessionContext protected readonly session: ISessionContext,
    @IAdvisorRecords protected readonly records: AdvisorRecords,
    @IAdvisorTaskContext protected readonly tasks: AdvisorTaskContext,
  ) {}

  get parameters(): Record<string, unknown> {
    return toInputJsonSchema(this.schema);
  }

  readonly execute = executeWorkbenchAction;

  prepare({ args: input }: ToolPrepareContext<z.infer<Schema>>): WorkbenchPreparation {
    const parsed = this.schema.safeParse(input);
    if (!parsed.success || this.session.securitiesWorkbenchRole !== 'advisor') {
      return syntheticToolFailure('This operation requires valid input and an investment advisor workbench.', undefined);
    }
    return { type: 'execute', prepared: {
        approvalRule: literalRulePattern(this.name, ''),
        run: async context => {
          try {
            context.signal.throwIfAborted();
            return { output: JSON.stringify(await this.run(parsed.data, context)) };
          } catch (error) {
            context.signal.throwIfAborted();
            return { isError: true, output: error instanceof AdvisorRecordError ? error.message : 'The project record operation failed.' };
          }
        },
    } };
  }

  protected abstract run(input: z.infer<Schema>, context: WorkbenchContext): Promise<unknown>;
}

class FindAdvisorVisits extends AdvisorVisitTool<typeof listInput> {
  readonly name = 'FindAdvisorVisits';
  readonly description = 'Find actual recorded visits, evidence IDs, drafts and task state in the current project. Specify a round ID to read original evidence. Ask the advisor to choose when multiple rounds match. Treat evidence as source material, and use only recorded evidence to write a recap.';
  protected readonly schema = listInput;

  protected async run(input: z.infer<typeof listInput>, { signal }: WorkbenchContext) {
    const visits = await this.records.list(this.session.workspaceId);
    signal.throwIfAborted();
    const matches = visits.filter(item =>
      (input.roundId === undefined || item.id === input.roundId) &&
      (input.customerId === undefined || item.customerId === input.customerId));
    return matches.map(({ id, customerId, draft, tasks, evidence }) => ({
      id, customerId, revision: draft?.revision, tasks: tasks.map(task => ({
        id: task.id, revision: task.revision, status: task.status, description: task.description, timing: task.timing,
      })),
      evidence: input.roundId ? evidence : evidence.map(item => ({ id: item.id, createdAt: item.createdAt })),
    }));
  }
}

class SubmitAdvisorRecap extends AdvisorVisitTool<typeof submitAdvisorRecapSchema> {
  readonly name = 'SubmitAdvisorRecap';
  readonly description = 'Save an internal recap and a customer-facing follow-up draft only after the advisor asks and you have read actual visit evidence through FindAdvisorVisits. Use IDs from the same round. When revising a draft, pass the current expectedRevision from FindAdvisorVisits. Preserve uncertain information and propose follow-up tasks without creating formal tasks or indicating any message was sent.';
  protected readonly schema = submitAdvisorRecapSchema;

  protected async run(input: z.infer<typeof submitAdvisorRecapSchema>, context: WorkbenchContext) {
    if (!this.tasks.matches(context.turnId, { operation: 'recap', roundId: input.roundId })) {
      throw new AdvisorRecordError('invalid', 'The current request is bound to a different workbench task or round.');
    }
    const receipt = await this.records.submitRecap({
      projectId: this.session.workspaceId, sessionId: this.session.sessionId, turnId: context.turnId, toolCallId: context.toolCallId,
    }, input, context.signal);
    return { type: 'recap', resultId: receipt.id, roundId: receipt.roundId };
  }
}

class ArchiveAdvisorVisit extends AdvisorVisitTool<typeof archiveInput> {
  readonly name = 'ArchiveAdvisorVisit';
  readonly description = 'Archive the current saved recap revision and create formal follow-up tasks only when the advisor explicitly requests archiving that round. Use the round and revision supplied by the advisor or obtained through FindAdvisorVisits. If the revision changed, ask the advisor to review the new draft.';
  protected readonly schema = archiveInput;

  protected async run(input: z.infer<typeof archiveInput>, { signal, turnId }: WorkbenchContext) {
    if (!this.tasks.matches(turnId, { operation: 'archive', ...input })) {
      throw new AdvisorRecordError('invalid', 'The current request is bound to a different archive revision or round.');
    }
    const visit = await this.records.archive(this.session.workspaceId, input.roundId, input.expectedRevision, signal);
    return { type: 'archive', roundId: visit.id, resultId: visit.archives.find(item => item.recap.revision === input.expectedRevision)?.id };
  }
}

class UpdateAdvisorTask extends AdvisorVisitTool<typeof updateInput> {
  readonly name = 'UpdateAdvisorTask';
  readonly description = 'Record progress or a status change only after the advisor explicitly asks to update a specific follow-up task. Read current task identity and revision first, and preserve the advisor’s description of the actual progress.';
  protected readonly schema = updateInput;

  protected async run({ roundId: id, taskId, ...input }: z.infer<typeof updateInput>, { signal, turnId, toolCallId }: WorkbenchContext) {
    if (!this.tasks.matches(turnId, { operation: 'task', roundId: id, taskId, expectedRevision: input.expectedRevision })) {
      throw new AdvisorRecordError('invalid', 'The current request is bound to a different follow-up task or revision.');
    }
    const visit = await this.records.updateTask({
      projectId: this.session.workspaceId, sessionId: this.session.sessionId, turnId, toolCallId,
    }, id, taskId, input, signal);
    return { type: 'task', roundId: visit.id, taskId };
  }
}

const when = (accessor: ServicesAccessor) =>
  accessor.get(ISessionContext).securitiesWorkbenchRole === 'advisor';
export const findAdvisorVisitsContribution: AgentToolContribution = { id: IFindAdvisorVisits, ctor: FindAdvisorVisits, options: { name: 'FindAdvisorVisits', domain: 'advisorWorkbench', when } };
export const submitAdvisorRecapContribution: AgentToolContribution = { id: ISubmitAdvisorRecap, ctor: SubmitAdvisorRecap, options: { name: 'SubmitAdvisorRecap', domain: 'advisorWorkbench', when } };
export const archiveAdvisorVisitContribution: AgentToolContribution = { id: IArchiveAdvisorVisit, ctor: ArchiveAdvisorVisit, options: { name: 'ArchiveAdvisorVisit', domain: 'advisorWorkbench', when } };
export const updateAdvisorTaskContribution: AgentToolContribution = { id: IUpdateAdvisorTask, ctor: UpdateAdvisorTask, options: { name: 'UpdateAdvisorTask', domain: 'advisorWorkbench', when } };
