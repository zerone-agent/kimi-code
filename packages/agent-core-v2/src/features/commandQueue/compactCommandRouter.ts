import type { LoopHostCommand } from '@moonshot-ai/core/loop/index';

import type { ServicesAccessor } from '#/_base/di/instantiation';
import { IAgentFullCompactionService } from '#/agent/fullCompaction/fullCompaction';

import type { SessionCommandRouter } from './commandQueue';

export interface CompactCommandPayload {
  readonly instruction?: string;
}

export function isCompactCommandPayload(payload: unknown): payload is CompactCommandPayload {
  return typeof payload === 'object' && payload !== null;
}

export const compactCommandRouter: SessionCommandRouter = {
  kind: 'compact',
  async run(command: LoopHostCommand, accessor: ServicesAccessor, signal: AbortSignal): Promise<void> {
    const payload = isCompactCommandPayload(command.payload) ? command.payload : {};
    await accessor.get(IAgentFullCompactionService).runQueued({
      commandId: command.id,
      instruction: payload.instruction,
    }, signal);
  },
};
