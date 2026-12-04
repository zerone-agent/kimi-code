import { describe, expect, it } from 'vitest';

import { createAssistantMessage, createUserMessage, extractText } from '#/llm/message';
import type { LlmRunControl } from '#/llm/policy/policy';
import type { LlmRequest } from '#/llm/request';
import { contentsOf, mergeFields, requesterContents, type LlmDimension, type LlmRequestPart, type LlmRequester } from '#/llm/requester';
import type { LlmOutcome } from '#/llm/response';
import type { LoopHostCommand, LoopQueuedCommand } from '#/loop/contract/inbox';
import type { LoopToolExecutor } from '#/loop/create-loop';
import { createLoop, type FullLoopLlmRequester } from '#/loop/index';

type Fields = Readonly<Record<string, unknown>>;
type Generate = (request: LlmRequest, control: LlmRunControl) => LlmOutcome | Promise<LlmOutcome>;

function fullRequester(generate: Generate, filled: LlmRequestPart = {}): FullLoopLlmRequester {
  const complete = (rest: LlmRequestPart): LlmRequest =>
    mergeFields(filled as Fields, rest as Fields) as unknown as LlmRequest;
  return {
    [requesterContents]: filled,
    with: ((next: LlmRequestPart | LlmRequester<LlmDimension>) =>
      fullRequester(generate, mergeFields(filled as Fields, contentsOf(next) as Fields) as LlmRequestPart)) as FullLoopLlmRequester['with'],
    request: complete,
    generate: async (rest, control) => generate(complete(rest), control),
  };
}

function done(text: string): LlmOutcome {
  return { type: 'done', message: createAssistantMessage([{ type: 'text', text }]) };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const executor: LoopToolExecutor = {
  execute: () => {
    throw new Error('unexpected tool call');
  },
};

function commandIds(commands: readonly LoopQueuedCommand[]): (string | undefined)[] {
  return commands.map((entry) => entry.kind === 'prompt' ? entry.message.attributes?.promptId : entry.command.id);
}

describe('Loop command FIFO and host command state', () => {
  it('runs interleaved prompts and host commands in FIFO order without transient idle', async () => {
    const events: string[] = [];
    const continuations: (string | undefined)[] = [];
    const compactStarted = deferred();
    const compactRelease = deferred();
    const loop = createLoop({
      requester: fullRequester((request) => {
        const text = extractText(request.content.messages.at(-1)!);
        events.push(`prompt:${text}`);
        return done(`reply:${text}`);
      }),
      executor,
      runHostCommand: async (command: LoopHostCommand) => {
        events.push(`host:${command.id}`);
        expect(loop.state.activeCommand?.id).toBe(command.id);
        expect(loop.state.hasPendingWork).toBe(true);
        expect(loop.tryAcquireHold('quiescence')).toBeUndefined();
        compactStarted.resolve();
        await compactRelease.promise;
      },
    });
    try {
      const gate = loop.acquireGate()!;
      loop.start();
      loop.subscribe((event) => {
        if (event.type === 'turn.ended') continuations.push(event.continuation);
      });
      loop.submit(createUserMessage('A', { promptId: 'p_a' }));
      expect(loop.submitCommand({ id: 'c_1', kind: 'compact' })).toBe(true);
      loop.submit(createUserMessage('B', { promptId: 'p_b' }));
      expect(loop.tryAcquireHold('quiescence')).toBeUndefined();
      gate.dispose();
      let idleResolved = false;
      const idle = loop.waitForIdle().then(() => {
        idleResolved = true;
      });
      await compactStarted.promise;
      expect(events).toEqual(['prompt:A', 'host:c_1']);
      expect(idleResolved).toBe(false);
      expect(loop.state.hasPendingWork).toBe(true);
      compactRelease.resolve();
      await idle;
      expect(events).toEqual(['prompt:A', 'host:c_1', 'prompt:B']);
      expect(continuations).toEqual(['turn', 'none']);
      expect(loop.state.activeCommand).toBeUndefined();
      expect(loop.state.hasPendingWork).toBe(false);
    } finally {
      compactRelease.resolve();
      await loop.close();
    }
  });

  it('reports continuation none when only a host command remains after a turn', async () => {
    const continuations: (string | undefined)[] = [];
    const loop = createLoop({
      requester: fullRequester(() => done('ok')),
      executor,
      runHostCommand: () => undefined,
    });
    try {
      const gate = loop.acquireGate()!;
      loop.start();
      loop.subscribe((event) => {
        if (event.type === 'turn.ended') continuations.push(event.continuation);
      });
      loop.submit(createUserMessage('A', { promptId: 'p_a' }));
      loop.submitCommand({ id: 'c_only', kind: 'compact' });
      gate.dispose();
      await loop.waitForIdle();
      expect(continuations).toEqual(['none']);
    } finally {
      await loop.close();
    }
  });

  it('reorders prompts and host commands across kinds and notifies queue listeners', async () => {
    const loop = createLoop({
      requester: fullRequester(() => done('ok')),
      executor,
      runHostCommand: () => undefined,
    });
    try {
      let changes = 0;
      const unsubscribe = loop.onDidChangeQueue(() => {
        changes += 1;
      });
      const gate = loop.acquireGate()!;
      loop.start();
      loop.submit(createUserMessage('A', { promptId: 'p_a' }));
      loop.submitCommand({ id: 'c_1', kind: 'compact' });
      loop.submit(createUserMessage('B', { promptId: 'p_b' }));
      expect(commandIds(loop.state.inbox.commands)).toEqual(['p_a', 'c_1', 'p_b']);
      expect(changes).toBe(3);

      expect(loop.moveQueued('p_b', 'p_a')).toBe(true);
      expect(commandIds(loop.state.inbox.commands)).toEqual(['p_b', 'p_a', 'c_1']);
      expect(loop.moveQueued('p_b')).toBe(true);
      expect(commandIds(loop.state.inbox.commands)).toEqual(['p_a', 'c_1', 'p_b']);
      expect(loop.moveQueued('c_1', 'p_a')).toBe(true);
      expect(commandIds(loop.state.inbox.commands)).toEqual(['c_1', 'p_a', 'p_b']);
      expect(loop.moveQueued('missing')).toBe(false);
      expect(loop.moveQueued('p_a', 'missing')).toBe(false);
      expect(changes).toBe(6);
      expect(loop.submitCommand({ id: 'c_1', kind: 'compact' })).toBe(false);
      unsubscribe();
      gate.dispose();
      await loop.waitForIdle();
    } finally {
      await loop.close();
    }
  });

  it('cancels queued prompts and host commands without executing them', async () => {
    const seen: string[] = [];
    const loop = createLoop({
      requester: fullRequester((request) => {
        seen.push(extractText(request.content.messages.at(-1)!));
        return done('ok');
      }),
      executor,
      runHostCommand: (command) => {
        seen.push(`host:${command.id}`);
      },
    });
    try {
      const gate = loop.acquireGate()!;
      loop.start();
      loop.submit(createUserMessage('A', { promptId: 'p_a' }));
      loop.submitCommand({ id: 'c_drop', kind: 'compact' });
      loop.submit(createUserMessage('B', { promptId: 'p_drop' }));
      loop.submit(createUserMessage('C', { promptId: 'p_c' }));
      expect(loop.cancel('c_drop')?.canceled).toBe(true);
      expect(loop.cancel('p_drop')?.canceled).toBe(true);
      expect(loop.cancel('c_drop')?.canceled).toBe(false);
      expect(commandIds(loop.state.inbox.commands)).toEqual(['p_a', 'p_c']);
      gate.dispose();
      await loop.waitForIdle();
      expect(seen).toEqual(['A', 'C']);
    } finally {
      await loop.close();
    }
  });

  it('runs sendNow and steered prompts ahead of remaining FIFO entries as full turns', async () => {
    for (const mode of ['sendNow', 'steer'] as const) {
      const replies: string[] = [];
      const firstRelease = deferred();
      const firstEntered = deferred();
      const loop = createLoop({
        requester: fullRequester(async (request) => {
          const text = extractText(request.content.messages.at(-1)!);
          if (text === 'first') {
            firstEntered.resolve();
            await firstRelease.promise;
            return done('reply:first-interrupted');
          }
          replies.push(`reply:${text}`);
          return done(`reply:${text}`);
        }),
        executor,
        runHostCommand: () => undefined,
      });
      try {
        loop.start();
        loop.submit(createUserMessage('first', { promptId: 'p_1' }));
        await firstEntered.promise;
        loop.submit(createUserMessage('second', { promptId: 'p_2' }));
        loop.submit(createUserMessage('third', { promptId: 'p_3' }));
        if (mode === 'sendNow') loop.sendNow(createUserMessage('urgent', { promptId: 'p_s' }));
        else loop.steer(['p_3']);
        const expectedCommands = mode === 'sendNow' ? ['p_2', 'p_3'] : ['p_2'];
        expect(commandIds(loop.state.inbox.commands)).toEqual(expectedCommands);
        firstRelease.resolve();
        await loop.waitForIdle();
        const expectedReplies = mode === 'sendNow'
          ? ['reply:urgent', 'reply:second', 'reply:third']
          : ['reply:third', 'reply:second'];
        expect(replies).toEqual(expectedReplies);
      } finally {
        firstRelease.resolve();
        await loop.close();
      }
    }
  });

  it('recovers from synchronous and asynchronous host command failures and keeps draining', async () => {
    const seen: string[] = [];
    const errors: string[] = [];
    const loop = createLoop({
      requester: fullRequester((request) => {
        seen.push(extractText(request.content.messages.at(-1)!));
        return done('ok');
      }),
      executor,
      runHostCommand: (command) => {
        if (command.id === 'c_sync') throw new Error('sync failure');
        if (command.id === 'c_async') return Promise.reject(new Error('async failure'));
        seen.push(`host:${command.id}`);
      },
      onHostCommandError: (error, command) => {
        errors.push(`${command.id}:${(error as Error).message}`);
      },
    });
    try {
      const gate = loop.acquireGate()!;
      loop.start();
      loop.submitCommand({ id: 'c_sync', kind: 'compact' });
      loop.submitCommand({ id: 'c_async', kind: 'compact' });
      loop.submit(createUserMessage('after-failures', { promptId: 'p_ok' }));
      gate.dispose();
      await loop.waitForIdle();
      expect(errors).toEqual(['c_sync:sync failure', 'c_async:async failure']);
      expect(seen).toEqual(['after-failures']);
      expect(loop.state.hasPendingWork).toBe(false);
    } finally {
      await loop.close();
    }
  });

  it('continues draining queued prompts after a turn.starting block without requesting the model for the blocked prompt', async () => {
    const seen: string[] = [];
    const loop = createLoop({
      requester: fullRequester((request) => {
        seen.push(extractText(request.content.messages.at(-1)!));
        return done('ok');
      }),
      executor,
      hook: {
        'turn.starting': (event) => {
          const blocked = event.pending.some((item) => item.kind !== 'remind' && extractText(item.message) === 'block me');
          return blocked ? { type: 'blocked' as const, cause: { by: 'prompt' as const, reason: 'blocked' } } : undefined;
        },
      },
    });
    try {
      const gate = loop.acquireGate()!;
      loop.start();
      loop.submit(createUserMessage('block me', { promptId: 'p_block' }));
      loop.submit(createUserMessage('after block', { promptId: 'p_next' }));
      gate.dispose();
      await loop.waitForIdle();
      expect(seen).toEqual(['after block']);
      expect(loop.state.inbox.commands).toEqual([]);
      expect(loop.state.hasPendingWork).toBe(false);
    } finally {
      await loop.close();
    }
  });

  it('aborts an active host command during quiesceAndClose', async () => {
    const started = deferred();
    let aborted = false;
    const loop = createLoop({
      requester: fullRequester(() => done('ok')),
      executor,
      runHostCommand: async (_command, { signal }) => {
        started.resolve();
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve();
          }, { once: true });
        });
      },
    });
    try {
      loop.start();
      loop.submitCommand({ id: 'c_1', kind: 'compact' });
      await started.promise;
      await loop.quiesceAndClose({ timeoutMs: 1_000 });
      expect(aborted).toBe(true);
    } finally {
      await loop.close();
    }
  });
});
