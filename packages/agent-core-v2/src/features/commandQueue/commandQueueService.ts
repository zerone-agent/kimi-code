import { queuedCommandId, type LoopHostCommand } from '@moonshot-ai/core/loop/index';

import type { CollectionView } from '#/_base/di/collection';
import type { IAgentScopeHandle } from '#/_base/di/scope';
import { Disposable, DisposableStore } from '#/_base/di/lifecycle';
import { Emitter, type Event } from '#/_base/event';
import { IAgentFullCompactionService } from '#/agent/fullCompaction/fullCompaction';
import { IAgentLoopService } from '#/agent/loop/loop';
import { newMessageId } from '#/agent/contextMemory/messageId';
import { ISessionEventBus } from '#/app/event/eventBus';
import { Error2, ErrorCodes } from '#/errors';
import { IAgentLifecycleService } from '#/session/agentLifecycle/agentLifecycle';

import {
  canDispatchImmediately,
  ISessionCommandQueue,
  SessionCommandRouterContribution,
  toSessionQueuedCommand,
  type CommandQueueChangedEvent,
  type CommandSubmitAck,
  type SessionCommandRouter,
  type SessionQueuedCommand,
  type SubmitCompactInput,
  type SubmitPromptInput,
} from './commandQueue';

export class SessionCommandQueueService extends Disposable implements ISessionCommandQueue {
  declare readonly _serviceBrand: undefined;

  private readonly _onDidChange = this._register(new Emitter<CommandQueueChangedEvent>());
  readonly onDidChange: Event<CommandQueueChangedEvent> = this._onDidChange.event;

  private readonly agentSubscriptions = new Map<string, DisposableStore>();
  private readonly pendingNotifications = new Set<string>();
  private notificationScheduled = false;

  constructor(
    @IAgentLifecycleService private readonly agents: IAgentLifecycleService,
    @ISessionEventBus _events: ISessionEventBus,
    @SessionCommandRouterContribution private readonly routers: CollectionView<SessionCommandRouter>,
  ) {
    super();
    for (const agent of this.agents.list()) {
      const handle = this.agents.handleOf(agent.agentId);
      if (handle !== undefined) this.attachAgent(handle);
    }
    this._register(
      this.agents.onDidCreateScope(({ handle }) => {
        this.attachAgent(handle);
      }),
    );
    this._register(
      this.agents.onDidClose((agent) => {
        this.agentSubscriptions.get(agent.agentId)?.dispose();
        this.agentSubscriptions.delete(agent.agentId);
        this.pendingNotifications.delete(agent.agentId);
        this._onDidChange.fire({ agentId: agent.agentId });
      }),
    );
  }

  submitPrompt(input: SubmitPromptInput): CommandSubmitAck {
    const loopService = this.loopOf(input.agentId);
    const message = input.commandId === undefined
      ? input.message
      : {
          ...input.message,
          attributes: { ...input.message.attributes, promptId: input.commandId },
        };
    if (input.rejectIfBusy === true && !canDispatchImmediately(loopService.loop)) {
      throw new Error2(ErrorCodes.TURN_AGENT_BUSY, 'another turn is already in progress');
    }
    if (input.delivery === 'steer' && loopService.loop.state.status === 'running') {
      const { id } = loopService.sendNow(message);
      return { commandId: id, acceptedAs: 'steer' };
    }
    const { id, acceptedAs } = loopService.submit(message);
    return { commandId: id, acceptedAs };
  }

  submitCompact(input: SubmitCompactInput): CommandSubmitAck {
    const handle = this.agentOf(input.agentId);
    const loopService = handle.accessor.get(IAgentLoopService);
    const compaction = handle.accessor.get(IAgentFullCompactionService);
    this.routerOf('compact');
    const commandId = input.commandId ?? newMessageId();
    const loopState = loopService.loop.state;
    if (loopState.status !== 'running' && loopState.activeCommand === undefined && loopService.rawHistory().length === 0) {
      throw new Error2(ErrorCodes.COMPACTION_UNABLE, 'No messages to compact in current history.');
    }
    if (compaction.compacting !== null || loopState.activeCommand?.kind === 'compact') {
      throw new Error2(ErrorCodes.COMPACTION_UNABLE, 'A compaction is already running. Wait for it to finish, then retry.');
    }
    if (loopState.inbox.commands.some((entry) => entry.kind === 'host' && entry.command.kind === 'compact')) {
      throw new Error2(ErrorCodes.COMPACTION_UNABLE, 'A compaction is already queued.');
    }
    if (loopState.inbox.commands.some((entry) => queuedCommandId(entry) === commandId)) {
      throw new Error2(ErrorCodes.REQUEST_INVALID, `command ${commandId} is already queued`);
    }
    const immediate = canDispatchImmediately(loopService.loop);
    const accepted = loopService.loop.submitCommand({
      id: commandId,
      kind: 'compact',
      payload: input.instruction === undefined ? {} : { instruction: input.instruction },
      createdAt: new Date().toISOString(),
    });
    if (!accepted) {
      throw new Error2(ErrorCodes.SESSION_BUSY, 'Agent loop is closing');
    }
    return { commandId, acceptedAs: immediate ? 'compact' : 'queue' };
  }

  async runHostCommand(agentId: string, command: LoopHostCommand, signal: AbortSignal): Promise<void> {
    const router = this.routerOf(command.kind);
    const handle = this.agentOf(agentId);
    await router.run(command, handle.accessor, signal);
  }

  move(agentId: string, commandId: string, beforeCommandId?: string): void {
    const moved = this.loopOf(agentId).loop.moveQueued(commandId, beforeCommandId);
    if (!moved) {
      throw new Error2(ErrorCodes.PROMPT_NOT_FOUND, `command ${commandId} is not queued`);
    }
  }

  cancel(agentId: string, commandId: string): boolean {
    return this.loopOf(agentId).loop.cancel(commandId)?.canceled ?? false;
  }

  async steer(agentId: string, commandIds: readonly string[]): Promise<void> {
    const commands = this.list(agentId);
    const byId = new Map(commands.map((command) => [command.commandId, command] as const));
    for (const id of commandIds) {
      const command = byId.get(id);
      if (command === undefined) {
        throw new Error2(ErrorCodes.PROMPT_NOT_FOUND, 'one or more prompts are not pending');
      }
      if (command.kind !== 'prompt') {
        throw new Error2(ErrorCodes.REQUEST_INVALID, `command ${id} (${command.kind}) cannot be steered`);
      }
    }
    await this.loopOf(agentId).steer(commandIds);
  }

  list(agentId: string): readonly SessionQueuedCommand[] {
    const handle = this.agents.handleOf(agentId);
    if (handle === undefined) return [];
    const commands = handle.accessor.get(IAgentLoopService)?.loop?.state?.inbox?.commands ?? [];
    return commands.flatMap((entry) => {
      const command = toSessionQueuedCommand(agentId, entry);
      return command === undefined ? [] : [command];
    });
  }

  hasQueued(agentId?: string): boolean {
    if (agentId !== undefined) {
      const handle = this.agents.handleOf(agentId);
      if (handle === undefined) return false;
      return (handle.accessor.get(IAgentLoopService)?.loop?.state?.inbox?.commands.length ?? 0) > 0;
    }
    for (const agent of this.agents.list()) {
      const handle = this.agents.handleOf(agent.agentId);
      if (handle === undefined) continue;
      const state = handle.accessor.get(IAgentLoopService)?.loop?.state;
      if (state !== undefined && (state.inbox.commands.length > 0 || state.activeCommand !== undefined)) return true;
    }
    return false;
  }

  isIdle(agentId: string): boolean {
    const handle = this.agents.handleOf(agentId);
    if (handle === undefined) return true;
    const state = handle.accessor.get(IAgentLoopService)?.loop?.state;
    return state === undefined || (state.inbox.commands.length === 0 && state.activeCommand === undefined);
  }

  private routerOf(kind: string): SessionCommandRouter {
    const matches = this.routers.items.filter((router) => router.kind === kind);
    if (matches.length !== 1) {
      throw new Error2(ErrorCodes.REQUEST_INVALID, `expected exactly one router for command kind ${kind}, found ${matches.length}`);
    }
    return matches[0]!;
  }

  private agentOf(agentId: string): IAgentScopeHandle {
    const handle = this.agents.handleOf(agentId);
    if (handle === undefined) {
      throw new Error2(ErrorCodes.PROMPT_NOT_FOUND, `agent ${agentId} does not exist`);
    }
    return handle;
  }

  private loopOf(agentId: string): IAgentLoopService {
    return this.agentOf(agentId).accessor.get(IAgentLoopService);
  }

  private attachAgent(handle: IAgentScopeHandle): void {
    if (this.agentSubscriptions.has(handle.id)) return;
    const store = new DisposableStore();
    const loop = handle.accessor.get(IAgentLoopService)?.loop;
    if (loop !== undefined && typeof loop.onDidChangeQueue === 'function') {
      store.add({
        dispose: loop.onDidChangeQueue(() => this.scheduleChange(handle.id)),
      });
    }
    this.agentSubscriptions.set(handle.id, store);
  }

  private scheduleChange(agentId: string): void {
    this.pendingNotifications.add(agentId);
    if (this.notificationScheduled) return;
    this.notificationScheduled = true;
    queueMicrotask(() => {
      this.notificationScheduled = false;
      const pending = [...this.pendingNotifications];
      this.pendingNotifications.clear();
      for (const id of pending) this._onDidChange.fire({ agentId: id });
    });
  }
}
