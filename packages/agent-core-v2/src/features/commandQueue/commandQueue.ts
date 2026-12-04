import type { LoopHostCommand, LoopQueuedCommand } from '@moonshot-ai/core/loop/index';
import type { UserMessage } from '@moonshot-ai/core/llm/message';

import { collection } from '#/_base/di/collection';
import { createDecorator, type ServiceIdentifier, type ServicesAccessor } from '#/_base/di/instantiation';
import type { Event } from '#/_base/event';
import type { Loop } from '@moonshot-ai/core/loop/create-loop';

export interface SessionQueuedCommand {
  readonly commandId: string;
  readonly agentId: string;
  readonly kind: string;
  readonly createdAt?: string;
  readonly entry: LoopQueuedCommand;
}

export interface CommandSubmitAck {
  readonly commandId: string;
  readonly acceptedAs: 'turn' | 'steer' | 'queue' | 'compact';
}

export interface SubmitPromptInput {
  readonly agentId: string;
  readonly message: UserMessage;
  readonly commandId?: string;
  readonly delivery?: 'queue' | 'steer';
  readonly rejectIfBusy?: boolean;
}

export interface SubmitCompactInput {
  readonly agentId: string;
  readonly commandId?: string;
  readonly instruction?: string;
}

export interface CommandQueueChangedEvent {
  readonly agentId: string;
}

export interface SessionCommandRouter {
  readonly kind: string;
  run(command: LoopHostCommand, accessor: ServicesAccessor, signal: AbortSignal): Promise<void>;
}

export const SessionCommandRouterContribution = collection<SessionCommandRouter>('session.commandRouter');

export interface ISessionCommandQueue {
  readonly _serviceBrand: undefined;
  readonly onDidChange: Event<CommandQueueChangedEvent>;
  submitPrompt(input: SubmitPromptInput): CommandSubmitAck;
  submitCompact(input: SubmitCompactInput): CommandSubmitAck;
  runHostCommand(agentId: string, command: LoopHostCommand, signal: AbortSignal): Promise<void>;
  move(agentId: string, commandId: string, beforeCommandId?: string): void;
  cancel(agentId: string, commandId: string): boolean;
  steer(agentId: string, commandIds: readonly string[]): Promise<void>;
  list(agentId: string): readonly SessionQueuedCommand[];
  hasQueued(agentId?: string): boolean;
  isIdle(agentId: string): boolean;
}

export const ISessionCommandQueue: ServiceIdentifier<ISessionCommandQueue> =
  createDecorator<ISessionCommandQueue>('sessionCommandQueue');

export function canDispatchImmediately(loop: Loop): boolean {
  const state = loop.state;
  return (
    state.status !== 'running' &&
    !state.resetting &&
    state.activeCommand === undefined &&
    state.hold === undefined &&
    !state.quiescing &&
    !state.completionPending &&
    state.inbox.commands.length === 0 &&
    state.inbox.notify.length === 0
  );
}

export function toSessionQueuedCommand(agentId: string, entry: LoopQueuedCommand): SessionQueuedCommand | undefined {
  if (entry.kind === 'prompt') {
    const commandId = entry.message.attributes?.promptId;
    if (commandId === undefined) return undefined;
    const createdAt = entry.message.attributes?.createdAt;
    return {
      commandId,
      agentId,
      kind: 'prompt',
      ...(typeof createdAt === 'string' ? { createdAt } : {}),
      entry,
    };
  }
  return {
    commandId: entry.command.id,
    agentId,
    kind: entry.command.kind,
    ...(entry.command.createdAt === undefined ? {} : { createdAt: entry.command.createdAt }),
    entry,
  };
}
