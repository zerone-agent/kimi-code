import { createHash } from 'node:crypto';
import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { LifecycleScope } from '#/app/scopes';
import { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';
import { IAdvisorCustomers, advisorCustomerSchema, type AdvisorCustomers } from './advisorCustomers';

const text = z.string().trim().min(1).max(4000);
const customerId = z.uuid();
const resultId = z.string().regex(/^[a-f0-9]{64}$/);
const analysisItem = z.strictObject({
  customerId,
  reason: text,
  timing: text,
});
export const submitFollowupAnalysisSchema = z.strictObject({
  customers: z.array(analysisItem).max(100),
});
export const submitFollowupPreparationSchema = z.strictObject({
  customerId,
  roundId: resultId.optional(),
  goal: text,
  opening: text,
  talkingPoints: z.array(text).min(1).max(20),
  questions: z.array(text).max(20),
});

const resultIdentity = {
  id: resultId,
  sessionId: z.string().min(1),
  createdAt: z.iso.datetime(),
};
export const advisorFollowupSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...resultIdentity,
    type: z.literal('analysis'),
    ...submitFollowupAnalysisSchema.shape,
    sources: z.array(advisorCustomerSchema),
  }),
  z.strictObject({
    ...resultIdentity,
    type: z.literal('preparation'),
    ...submitFollowupPreparationSchema.shape,
    roundId: resultId,
    sources: z.array(advisorCustomerSchema).length(1),
  }),
]);

type Followup = z.infer<typeof advisorFollowupSchema>;
type FollowupInput =
  | ({ type: 'analysis' } & z.infer<typeof submitFollowupAnalysisSchema>)
  | ({ type: 'preparation' } & z.infer<typeof submitFollowupPreparationSchema>);

const resultPrefix = 'followup-';
export const IAdvisorFollowups = createDecorator<AdvisorFollowups>('advisorFollowups');

export class AdvisorFollowups {
  declare readonly _serviceBrand: undefined;
  private readonly pending = new Map<string, Promise<Followup>>();

  constructor(
    @IAdvisorCustomers private readonly customers: AdvisorCustomers,
    @IAtomicDocumentStore private readonly documents: IAtomicDocumentStore,
  ) {}

  async list(projectId: string): Promise<Followup[]> {
    await this.customers.requireAdvisorProject(projectId);
    const scope = `advisor-workbench/${projectId}`;
    const keys = await this.documents.list(scope, resultPrefix);
    const results = await Promise.all(keys.map(key => this.documents.get<unknown>(scope, key)));
    return results.flatMap(value => value === undefined ? [] : [advisorFollowupSchema.parse(value)])
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  async submit(
    context: { projectId: string; sessionId: string; turnId: number; toolCallId: string },
    input: FollowupInput,
    signal: AbortSignal,
  ): Promise<Followup> {
    signal.throwIfAborted();
    const id = createHash('sha256').update(JSON.stringify([
      context.projectId, context.sessionId, context.turnId, context.toolCallId, input.type,
    ])).digest('hex');
    const pending = this.pending.get(id);
    if (pending) return pending;
    const operation = this.save(context.projectId, context.sessionId, id, input, signal);
    this.pending.set(id, operation);
    try {
      return await operation;
    } finally {
      this.pending.delete(id);
    }
  }

  private async save(
    projectId: string, sessionId: string, id: string, input: FollowupInput, signal: AbortSignal,
  ): Promise<Followup> {
    const customers = await this.customers.list(projectId);
    const scope = `advisor-workbench/${projectId}`;
    const key = `${resultPrefix}${id}.json`;
    const existing = await this.documents.get<unknown>(scope, key);
    if (existing !== undefined) return advisorFollowupSchema.parse(existing);
    const ids = input.type === 'analysis' ? input.customers.map(row => row.customerId) : [input.customerId];
    const sources = ids.map(customer => {
      const match = customers.find(row => row.id === customer);
      if (!match) throw new Error('A customer reference is unavailable in the current project.');
      return match;
    });
    if (new Set(ids).size !== ids.length) throw new Error('A customer may appear only once in the analysis.');
    if (input.type === 'preparation' && input.roundId !== undefined) {
      const original = advisorFollowupSchema.safeParse(
        await this.documents.get<unknown>(scope, `${resultPrefix}${input.roundId}.json`),
      );
      if (!original.success || original.data.type !== 'preparation' || original.data.customerId !== input.customerId) {
        throw new Error('The requested follow-up round is unavailable for this customer.');
      }
    }
    const result = advisorFollowupSchema.parse({
      ...input,
      ...(input.type === 'preparation' ? { roundId: input.roundId ?? id } : {}),
      id, sessionId, createdAt: new Date().toISOString(), sources,
    });
    signal.throwIfAborted();
    await this.documents.set(scope, key, result, signal);
    return result;
  }
}

registerScopedService(LifecycleScope.App, IAdvisorFollowups, AdvisorFollowups, ScopeActivation.OnDemand, 'advisorWorkbench');
