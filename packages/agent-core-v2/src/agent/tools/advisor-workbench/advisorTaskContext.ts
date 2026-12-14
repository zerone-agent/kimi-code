import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { Service } from '#/_base/di/service';
import { TurnEnded, TurnPrompt } from '#/agent/loop/turnOps';
import { LifecycleScope } from '#/app/scopes';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { IEventDispatcher } from '#/state/eventDispatcher';

const hashId = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.number().int().positive();
const target = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('analysis') }),
  z.strictObject({ operation: z.literal('preparation'), customerId: z.uuid(), roundId: hashId.optional() }),
  z.strictObject({ operation: z.literal('recap'), roundId: hashId }),
  z.strictObject({ operation: z.literal('archive'), roundId: hashId, expectedRevision: revision }),
  z.strictObject({ operation: z.literal('task'), roundId: hashId, taskId: hashId, expectedRevision: revision }),
]);
const binding = z.strictObject({ projectId: z.string().min(1), target });
type Target = z.infer<typeof target>;

export const IAdvisorTaskContext = createDecorator<AdvisorTaskContext>('advisorTaskContext');

export class AdvisorTaskContext extends Service {
  declare readonly _serviceBrand: undefined;
  private readonly turns = new Map<number, unknown>();

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IEventDispatcher dispatcher: IEventDispatcher,
  ) {
    super();
    this._register(dispatcher.onDidCommit(TurnPrompt, event => {
      if (event.turnId === undefined) return;
      const origin = event.origin;
      const candidate = origin.kind === 'user' ? origin.clientMetadata?.[0]?.['advisor_workbench_task'] : undefined;
      if (candidate !== undefined) this.turns.set(event.turnId, candidate);
    }));
    this._register(dispatcher.onDidCommit(TurnEnded, event => {
      this.turns.delete(event.turnId);
    }));
  }

  matches(turnId: number, incoming: Target): boolean {
    const input = this.turns.get(turnId);
    if (input === undefined) return true;
    const parsed = binding.safeParse(input);
    if (!parsed.success || parsed.data.projectId !== this.session.workspaceId) return false;
    const expected = parsed.data.target;
    if (expected.operation === 'preparation' && incoming.operation === 'preparation' && expected.roundId !== incoming.roundId) return false;
    return Object.entries(expected).every(([key, value]) => Reflect.get(incoming, key) === value);
  }
}

registerScopedService(LifecycleScope.Agent, IAdvisorTaskContext, AdvisorTaskContext, ScopeActivation.OnScopeCreated, 'advisorWorkbench');
