import { ScopeActivation } from '#/_base/di/instantiation';
import { LifecycleScope } from '#/app/scopes';
import { Feature } from '#/features/feature';
import { registerFeature } from '#/features/featureRegistry';

import { ISessionCommandQueue, SessionCommandRouterContribution } from './commandQueue';
import { SessionCommandQueueService } from './commandQueueService';
import { compactCommandRouter } from './compactCommandRouter';

export class CommandQueueFeature extends Feature {
  static override readonly name = 'commandQueue';

  constructor() {
    super();
    this.contributeService(
      LifecycleScope.Session,
      ISessionCommandQueue,
      SessionCommandQueueService,
      { activation: ScopeActivation.OnScopeCreated },
    );
    this.contribute(SessionCommandRouterContribution, compactCommandRouter);
  }
}

registerFeature(CommandQueueFeature);
