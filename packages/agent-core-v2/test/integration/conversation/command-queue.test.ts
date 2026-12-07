import { held, say } from '@moonshot-ai/testkit/model';
import { expect, test as base, vi } from 'vitest';

import { CoreLoopEvent } from '#/agent/loop/coreLoopEvent';
import { IAgentLoopService } from '#/agent/loop/loop';
import { IEventBus } from '#/app/event/eventBus';
import { ISessionCommandQueue } from '#/features/commandQueue/commandQueue';
import { ISessionActivityView } from '#/session/sessionActivity/sessionActivity';

import { testkitAgentFixtures, type TestkitAgentFixtures } from '../../harness';

const test = base.extend<TestkitAgentFixtures>(testkitAgentFixtures());

test('runs prompt, queued compaction, and prompt in FIFO order with truthful continuation and no transient idle', async ({ agent, model }) => {
  model.script(held('a-hold', say('reply A')), say('reply B'));
  model.lane('compaction').script(say('Summary after A.'));

  const queue = agent.get(ISessionCommandQueue);
  const activity = agent.get(ISessionActivityView);
  const loop = agent.get(IAgentLoopService);
  const bus = agent.get(IEventBus);
  const busyStates: boolean[] = [];
  const continuations: (string | undefined)[] = [];
  const disposeActivity = activity.onDidChange(({ state }) => busyStates.push(state.busy));
  const disposeEvents = bus.subscribe(CoreLoopEvent, (envelope) => {
    if (envelope.event.type === 'turn.ended') continuations.push(envelope.event.continuation);
  });

  try {
    const first = await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt A' }], promptId: 'p_a' });
    expect(first).toMatchObject({ turn_id: 0 });
    await model.hold('a-hold').reached();

    const compactAck = queue.submitCompact({ agentId: 'main', commandId: 'cmd_compact' });
    expect(compactAck).toEqual({ commandId: 'cmd_compact', acceptedAs: 'queue' });
    const second = await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt B' }], promptId: 'p_b' });
    expect(second).toBeUndefined();
    expect(queue.list('main').map((command) => command.commandId)).toEqual(['cmd_compact', 'p_b']);

    let settledEarly = true;
    const settled = loop.settled().then(() => {
      settledEarly = false;
    });
    model.hold('a-hold').release();
    await settled;

    expect(settledEarly).toBe(false);
    expect(continuations).toEqual(['turn', 'none']);
    expect(busyStates.length).toBeGreaterThan(0);
    expect(busyStates.slice(0, -1)).not.toContain(false);
    expect(busyStates.at(-1)).toBe(false);
    expect(activity.state().busy).toBe(false);
    expect(queue.list('main')).toEqual([]);

    const mainRequests = model.requests('main');
    expect(mainRequests).toHaveLength(2);
    const compactionRequests = model.requests('compaction');
    expect(compactionRequests).toHaveLength(1);
    expect(compactionRequests[0]!.texts('user')).toEqual(expect.arrayContaining([expect.stringContaining('Prompt A')]));
    expect(compactionRequests[0]!.texts('user')).not.toEqual(expect.arrayContaining([expect.stringContaining('Prompt B')]));
    expect(mainRequests[1]!.texts('user')).toEqual(expect.arrayContaining([expect.stringContaining('Summary after A.')]));
    expect(mainRequests[1]!.texts('user').at(-1)).toContain('Prompt B');
  } finally {
    model.hold('a-hold').release();
    disposeActivity.dispose();
    disposeEvents.dispose();
  }
});

test('reorders and cancels queued prompts and compactions across kinds', async ({ agent, model }) => {
  model.script(held('hold-a', say('reply A')), say('reply D'));
  const queue = agent.get(ISessionCommandQueue);
  const loop = agent.get(IAgentLoopService);

  try {
    await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt A' }], promptId: 'p_a' });
    await model.hold('hold-a').reached();
    await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt B' }], promptId: 'p_b' });
    queue.submitCompact({ agentId: 'main', commandId: 'cmd_c' });
    await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt D' }], promptId: 'p_d' });
    expect(queue.list('main').map((command) => command.commandId)).toEqual(['p_b', 'cmd_c', 'p_d']);

    queue.move('main', 'p_d', 'p_b');
    expect(queue.list('main').map((command) => command.commandId)).toEqual(['p_d', 'p_b', 'cmd_c']);
    expect(queue.cancel('main', 'p_b')).toBe(true);
    expect(queue.cancel('main', 'cmd_c')).toBe(true);
    expect(queue.cancel('main', 'cmd_c')).toBe(false);
    expect(queue.list('main').map((command) => command.commandId)).toEqual(['p_d']);

    model.hold('hold-a').release();
    await loop.settled();
    expect(model.requests('main')).toHaveLength(2);
    expect(model.requests('main')[1]!.texts('user').at(-1)).toContain('Prompt D');
    expect(model.requests('compaction')).toHaveLength(0);
  } finally {
    model.hold('hold-a').release();
  }
});

test('resumes a queued compaction when the active turn is cancelled and rejects duplicate compactions', async ({ agent, model }) => {
  model.script(held('cancel-hold', say('unused')));
  model.lane('compaction').script(held('compact-hold', say('Summary after cancel.')));

  const queue = agent.get(ISessionCommandQueue);
  const loop = agent.get(IAgentLoopService);

  try {
    await agent.rpc.prompt({ input: [{ type: 'text', text: 'Prompt A' }], promptId: 'p_a' });
    await model.hold('cancel-hold').reached();

    queue.submitCompact({ agentId: 'main', commandId: 'cmd_compact' });
    expect(() => queue.submitCompact({ agentId: 'main', commandId: 'cmd_compact_2' })).toThrow(/already queued/);

    expect(loop.cancel()).toBe(true);
    await model.hold('compact-hold').reached();
    expect(() => queue.submitCompact({ agentId: 'main', commandId: 'cmd_compact_3' })).toThrow(/already running/);

    model.hold('compact-hold').release();
    await loop.settled();

    expect(queue.list('main')).toEqual([]);
    expect(model.requests('compaction')).toHaveLength(1);
    expect(loop.loop.state.held).toBe(false);
  } finally {
    model.hold('cancel-hold').release();
    model.hold('compact-hold').release();
  }
});

test('cancels a starting prompt without reporting prompt not found or leaving background activity stuck', async ({ agent, model }) => {
  const loop = agent.get(IAgentLoopService);
  const activity = agent.get(ISessionActivityView);
  let releaseGate!: () => void;
  const gateWait = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  const gate = loop.hooks.onBeforeSubmitPrompt.register('hold-prompt', async (_ctx, next) => {
    await gateWait;
    await next();
  });

  try {
    const submitted = loop.submit({
      role: 'user',
      content: [{ type: 'text', text: 'held at gate' }],
      attributes: { promptId: 'p_starting' },
    });
    await vi.waitFor(() => expect(loop.loop.state.turn?.starting).toBe(true));
    expect(loop.cancel({ promptId: submitted.id })).toBe(true);
    releaseGate();
    await loop.settled();
    await vi.waitFor(() => expect(activity.state()).toMatchObject({ busy: false, mainTurnActive: false }));
    expect(loop.promptSnapshot(submitted.id)?.state).toBe('cancelled');
    expect(model.requests('main')).toHaveLength(0);
  } finally {
    releaseGate();
    gate.dispose();
  }
});

test('returns queued admission immediately and rejects rejectIfBusy while a quiescence hold blocks an idle loop', async ({ agent, model }) => {
  model.script(say('seed'), say('after hold'));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'seed' }] });
  const loop = agent.get(IAgentLoopService);
  await loop.settled();
  const hold = loop.tryAcquireHold('quiescence');
  expect(hold).toBeDefined();

  try {
    const queued = await agent.rpc.prompt({ input: [{ type: 'text', text: 'during hold' }], promptId: 'p_hold' });
    expect(queued).toBeUndefined();
    await expect(
      agent.rpc.prompt({ input: [{ type: 'text', text: 'reject me' }], rejectIfBusy: true }),
    ).rejects.toMatchObject({ code: 'turn.agent_busy' });
    expect(loop.loop.state.status).toBe('idle');
  } finally {
    hold?.dispose();
  }

  await loop.settled();
  expect(model.requests('main')).toHaveLength(2);
  expect(model.requests('main')[1]!.texts('user').at(-1)).toContain('during hold');
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

for (const seed of [1, 7, 42, 1337, 9001]) {
  test(`randomized mixed FIFO invariants hold for seed ${seed}`, async ({ agent, model }) => {
    const rand = mulberry32(seed);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
    model.script(
      held(`seed-${seed}-hold`, say('opener reply')),
      ...Array.from({ length: 5 }, (_, i) => say(`followup ${i}`)),
    );

    const queue = agent.get(ISessionCommandQueue);
    const activity = agent.get(ISessionActivityView);
    const loop = agent.get(IAgentLoopService);
    const bus = agent.get(IEventBus);
    const executed: string[] = [];
    const submitGate: string[] = [];
    const busyStates: boolean[] = [];
    let lastActiveCommand: string | undefined;

    const disposeActivity = activity.onDidChange(({ state }) => busyStates.push(state.busy));
    const disposeQueue = loop.loop.onDidChangeQueue(() => {
      const active = loop.loop.state.activeCommand?.id;
      if (active !== undefined && active !== lastActiveCommand) executed.push(active);
      lastActiveCommand = active;
    });
    const disposeEvents = bus.subscribe(CoreLoopEvent, (envelope) => {
      const event = envelope.event;
      if (event.type === 'turn.started' && event.promptOnly !== true) {
        const promptId = event.message?.attributes?.promptId;
        if (typeof promptId === 'string') executed.push(promptId);
      }
    });
    const gate = loop.hooks.onBeforeSubmitPrompt.register(`seed-${seed}`, async (ctx, next) => {
      if (ctx.promptMessage.id !== undefined) submitGate.push(ctx.promptMessage.id);
      await next();
    });

    try {
      await agent.rpc.prompt({ input: [{ type: 'text', text: 'opener' }], promptId: 'opener' });
      await model.hold(`seed-${seed}-hold`).reached();

      const expected: string[] = ['opener'];
      const pool = ['p_1', 'p_2', 'p_3', 'p_4', 'p_5', 'p_6', 'c_1', 'c_2'];
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      const [firstCompact, duplicateCompact] = shuffled.filter((id) => id.startsWith('c_'));
      for (const id of shuffled) {
        if (id === duplicateCompact) continue;
        if (id.startsWith('c_')) {
          queue.submitCompact({ agentId: 'main', commandId: id, instruction: `keep ${id}` });
        } else {
          await agent.rpc.prompt({ input: [{ type: 'text', text: `body ${id}` }], promptId: id });
        }
        expected.push(id);
      }
      expect(firstCompact).toBeDefined();
      expect(duplicateCompact).toBeDefined();
      expect(() => queue.submitCompact({ agentId: 'main', commandId: duplicateCompact!, instruction: `keep ${duplicateCompact}` }))
        .toThrow(/already queued/);

      const movable = expected.slice(1);
      const movedId = pick(movable);
      const anchorId = pick(movable.filter((id) => id !== movedId));
      queue.move('main', movedId, anchorId);
      expected.splice(expected.indexOf(movedId), 1);
      expected.splice(expected.indexOf(anchorId), 0, movedId);

      const cancelPrompt = pick(expected.slice(1).filter((id) => id.startsWith('p_')));
      const cancelCompact = pick(expected.slice(1).filter((id) => id.startsWith('c_')));
      expect(queue.cancel('main', cancelPrompt)).toBe(true);
      expect(queue.cancel('main', cancelCompact)).toBe(true);
      expected.splice(expected.indexOf(cancelPrompt), 1);
      expected.splice(expected.indexOf(cancelCompact), 1);

      const steerTarget = pick(expected.slice(1).filter((id) => id.startsWith('p_')));
      await queue.steer('main', [steerTarget]);
      expected.splice(expected.indexOf(steerTarget), 1);
      expected.splice(1, 0, steerTarget);

      expect(queue.list('main').map((command) => command.commandId)).toEqual(expected.slice(2));

      expect(expected.filter((id) => !id.startsWith('c_'))).toHaveLength(6);
      expect(expected.filter((id) => id.startsWith('c_'))).toHaveLength(0);

      model.hold(`seed-${seed}-hold`).release();
      await loop.settled();

      expect(executed).toEqual(expected);
      const normalPrompts = expected.filter((id) => !id.startsWith('c_') && id !== steerTarget);
      expect(submitGate.toSorted()).toEqual(normalPrompts.toSorted());
      expect(submitGate).not.toContain(cancelPrompt);
      expect(submitGate).not.toContain(steerTarget);
      const mainRequests = model.requests('main');
      expect(mainRequests).toHaveLength(6);
      expect(mainRequests[0]?.state).toBe('aborted');
      expect(mainRequests.slice(1).map((request) => request.state)).not.toContain('aborted');
      expect(busyStates.length).toBeGreaterThan(0);
      expect(busyStates.slice(0, -1)).not.toContain(false);
      expect(busyStates.at(-1)).toBe(false);
      expect(activity.state().busy).toBe(false);
      expect(queue.list('main')).toEqual([]);
    } finally {
      model.hold(`seed-${seed}-hold`).release();
      gate.dispose();
      disposeActivity.dispose();
      disposeQueue();
      disposeEvents.dispose();
    }
  });
}
