import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createTestHome, deferred } from '@moonshot-ai/testkit/fixtures';
import { call, held, say } from '@moonshot-ai/testkit/model';
import { expect, test as base, vi } from 'vitest';

import { IAgentLoopService } from '#/agent/loop/loop';
import { CoreLoopEvent } from '#/agent/loop/coreLoopEvent';
import { IEventBus } from '#/app/event/eventBus';
import { CronExecutionFinished } from '#/features/cron/cronExecutionOps';
import { IAgentCronService } from '#/features/cron/cronService';
import { testkitAgentFixtures, type TestkitAgentFixtures } from '../../harness';

const test = base.extend<TestkitAgentFixtures & { clockFile: string }>({
  ...testkitAgentFixtures(),
  clockFile: async ({ agent }, use) => {
    vi.stubEnv('KIMI_CODE_EXPERIMENTAL_WORKSPACE_TASK_CENTER', '1');
    const home = await createTestHome('cron-task-center');
    const file = join(home.workspace, 'clock');
    try {
      writeFileSync(file, '1800000000000');
      agent.kimiConfig = {
        ...agent.kimiConfig,
        cron: { clock: `file:${file}`, manualTick: true, noJitter: true },
      };
      await agent.restorePersisted();
      await agent.rpc.setPermission({ mode: 'yolo' });
      await use(file);
    } finally {
      await home.remove();
    }
  },
});

test('does not process the second scheduled prompt before the first settles', async ({ agent, model, clockFile }) => {
  model.script(
    call('CronCreate', { cron: '* * * * *', prompt: 'first', recurring: false }),
    call('CronCreate', { cron: '* * * * *', prompt: 'second', recurring: false }),
    say('scheduled'), held('first', say('first done')), held('second', say('second done')),
  );
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule two runs' }] });
  await agent.untilTurnEnd();
  const cron = agent.get(IAgentCronService);
  writeFileSync(clockFile, '1800000060000');
  await cron.tick();
  await model.hold('first').reached();
  expect([...cron.getExecutionState().executions.values()].map((run) => run.state)).toEqual(['running', 'queued']);
  model.hold('first').release();
  await model.hold('second').reached();
  expect([...cron.getExecutionState().executions.values()].map((run) => run.state)).toEqual(['finished', 'running']);
  model.hold('second').release();
  await agent.untilTurnEnd();
});

test('keeps the scheduled occurrence after a manual run', async ({ agent, model, clockFile }) => {
  model.script(call('CronCreate', { cron: '* * * * *', prompt: 'check', recurring: false }),
    say('scheduled'), held('manual', say('manual done')), held('scheduled', say('scheduled done')));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule one run' }] });
  await agent.untilTurnEnd();
  const cron = agent.get(IAgentCronService);
  const [task] = cron.list();
  const manual = await cron.requestRun(task!.id, { idempotencyKey: 'request' });
  await model.hold('manual').reached();
  expect(cron.getTask(task!.id)).toEqual(task);
  await expect(cron.requestRun(task!.id, { idempotencyKey: 'another' })).rejects.toThrow(/unresolved/);
  writeFileSync(clockFile, '1800000060000');
  model.hold('manual').release();
  await model.hold('scheduled').reached();
  const retry = await cron.requestRun(task!.id, { idempotencyKey: 'request' });
  expect(retry.executionId).toBe(manual.executionId);
  expect(cron.getTask(task!.id)).toBeUndefined();
  expect([...cron.getExecutionState().executions.values()][1]?.executionId).not.toBe(manual.executionId);
  model.hold('scheduled').release();
  await agent.untilTurnEnd();
});

test('cancel wins before handoff and preserves a running execution', async ({ agent, model, clockFile }) => {
  model.script(
    call('CronCreate', { cron: '* * * * *', prompt: 'first', recurring: true }),
    call('CronCreate', { cron: '* * * * *', prompt: 'second', recurring: true }),
    say('scheduled'), held('first', say('first done')),
  );
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule tasks' }] });
  await agent.untilTurnEnd();
  const cron = agent.get(IAgentCronService);
  writeFileSync(clockFile, '1800000060000');
  await cron.tick();
  await model.hold('first').reached();
  const [first, second] = [...cron.getExecutionState().executions.values()];
  await cron.cancelSchedule(first!.taskId);
  await cron.cancelSchedule(second!.taskId);
  expect(cron.getExecutionState().executions.get(first!.executionId)?.state).toBe('running');
  expect(cron.getExecutionState().executions.get(second!.executionId)?.state).toBe('cancelled');
  model.hold('first').release();
  await agent.untilTurnEnd();
  expect(model.requests()).toHaveLength(4);
});

test('delivers a queued manual run after the schedule is cancelled', async ({ agent, model, clockFile }) => {
  expect(clockFile).toBeTruthy();
  model.script(call('CronCreate', { cron: '* * * * *', prompt: 'manual after cancel', recurring: false }),
    say('scheduled'), held('user', say('user done')), held('manual', say('manual done')));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule one run' }] });
  await agent.untilTurnEnd();
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'another question' }] });
  await model.hold('user').reached();
  const cron = agent.get(IAgentCronService);
  const [task] = cron.list();
  const manual = await cron.requestRun(task!.id, { idempotencyKey: 'request' });
  await cron.cancelSchedule(task!.id);
  expect(cron.getExecutionState().executions.get(manual.executionId)?.state).toBe('queued');
  model.hold('user').release();
  await model.hold('manual').reached();
  expect(model.requests().at(-1)?.texts('user').at(-1)).toContain('manual after cancel');
  model.hold('manual').release();
  await agent.untilTurnEnd();
});

test('honors cancellation submitted while the first due intent is being recorded', async ({ agent, model, clockFile }) => {
  model.script(call('CronCreate', { cron: '* * * * *', prompt: 'cancel me', recurring: false }), say('scheduled'));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule one run' }] });
  await agent.untilTurnEnd();
  const cron = agent.get(IAgentCronService);
  const [task] = cron.list();
  writeFileSync(clockFile, '1800000060000');
  await Promise.all([cron.tick(), cron.cancelSchedule(task!.id)]);
  expect([...cron.getExecutionState().executions.values()]).toMatchObject([{ state: 'cancelled' }]);
  expect(model.requests()).toHaveLength(2);
});

test('does not claim a competing notification response as a completed cron run', async ({ agent, model, clockFile }) => {
  model.script(call('CronCreate', { cron: '* * * * *', prompt: 'run report', recurring: false }), say('scheduled'), say('interleaved input handled'), held('last competing request', say('final response')));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'schedule one run' }] });
  await agent.untilTurnEnd();
  const loop = agent.get(IAgentLoopService);
  const cron = agent.get(IAgentCronService);
  const finished = deferred();
  const terminal = agent.dispatcher.onDidDispatch(CronExecutionFinished, () => { finished.resolve(); });
  const subscription = agent.get(IEventBus).subscribe(CoreLoopEvent, ({ event }) => {
    if (event.type === 'prompt.notified' && event.message.attributes?.origin?.kind === 'cron_job') {
      loop.notify({ role: 'user', content: [{ type: 'text', text: 'other notification' }] });
      loop.submit({ role: 'user', content: [{ type: 'text', text: 'ordinary user question' }] });
    }
  });
  try {
    writeFileSync(clockFile, '1800000060000');
    await cron.tick();
    await model.hold('last competing request').reached();
    const texts = model.requests().flatMap((request) => request.texts('user'));
    expect(texts).toContain('ordinary user question');
    expect(texts).toContain('other notification');
    model.hold('last competing request').release();
    await finished.promise;
    await loop.settled();
    expect([...cron.getExecutionState().executions.values()]).toMatchObject([{ state: 'needs_review' }]);
  } finally {
    subscription.dispose();
    terminal.dispose();
  }
});
