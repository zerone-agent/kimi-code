import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTestHome, deferred } from '@moonshot-ai/testkit/fixtures';
import { expect, it, onTestFinished, vi } from 'vitest';
import '#/index';
import { SyncDescriptor } from '#/_base/di/descriptors';
import { logSeed, resolveLoggingConfig } from '#/_base/log/logConfig';
import { bootstrap } from '#/app/bootstrap/bootstrap';
import { DashboardBindingService, IDashboardBindingService } from '#/app/dashboard/dashboardBindings';
import { IDashboardService } from '#/app/dashboard/dashboardService';
import { createDashboardWidget } from '#/app/dashboard/dashboard';
import { IProjectService } from '#/app/project/project';
import { ISessionManager } from '#/app/sessionManager/sessionManager';
import { IProjectInstanceManager } from '#/project/projectInstance/projectInstanceManager';
import { IProjectTrustStore } from '#/project/projectTrust/projectTrustStore';
import { IAgentCronService } from '#/features/cron/cronService';
import { IAgentLifecycleService, MAIN_AGENT_ID } from '#/session/agentLifecycle/agentLifecycle';
import { IWireService } from '#/wire/wire';
import { ICronReadModel } from '#/features/cron/cronReadModel';
import { IDashboardMarketData } from '#/app/dashboard/marketData';
import { stubClientIdentity } from '../bootstrap/stubs';

async function setup(path = 'report.json') {
  vi.stubEnv('KIMI_CODE_EXPERIMENTAL_CUSTOM_DASHBOARD', '1');
  const home = await createTestHome('dashboard-bindings');
  const app = bootstrap({ homeDir: home.home, clientIdentity: stubClientIdentity }, logSeed(resolveLoggingConfig({ homeDir: home.home, env: { KIMI_LOG_LEVEL: 'off' } }))).app;
  onTestFinished(async () => {
    app.dispose();
    await app.instantiation.disposeAsync();
    await home.remove();
  });
  const project = await app.accessor.get(IProjectService).create({ root: home.workspace });
  const trust = app.accessor.get(IProjectTrustStore).forProject(project);
  await trust.trust();
  const dashboards = app.accessor.get(IDashboardService);
  const initial = await dashboards.create({ title: 'Bound files', preset: false });
  const widget = createDashboardWidget('html', 'Report');
  widget.config.html = '<p>Report</p>';
  widget.config.data_slots = [{ id: 'report', kind: 'file', workspace_id: project.id, path }];
  initial.widgets.push(widget);
  const board = await dashboards.save(initial.id, 0, initial);
  const ref = { dashboard_id: board.id, widget_id: widget.id, slot_id: 'report' };
  const bindings = app.accessor.get(IDashboardBindingService);
  return { home, app, project, trust, dashboards, board, widget, ref, bindings };
}

it('requires explicit authorization for the exact source and preserves that grant on reopening', async () => {
  const { home, app, bindings, board, ref } = await setup();
  await writeFile(join(home.workspace, 'report.json'), '{"value":12}');
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(bindings.authorize(ref, board.revision - 1)).rejects.toMatchObject({ kind: 'conflict' });
  await bindings.authorize(ref, board.revision);
  const reopened = app.instantiation.createInstance<DashboardBindingService>(new SyncDescriptor(DashboardBindingService));
  const result = await reopened.read(ref);
  expect(result).toMatchObject({ kind: 'file', file: { path: 'report.json', content: '{"value":12}', truncated: false } });
  await expect(bindings.submit(ref, 'run', board.widgets[0]!.revision)).rejects.toMatchObject({ kind: 'invalid' });
});

it('revokes effective access when the source changes or the workspace becomes untrusted', async () => {
  const { home, bindings, board, ref, trust, dashboards } = await setup();
  await writeFile(join(home.workspace, 'report.json'), 'first');
  await writeFile(join(home.workspace, 'second.json'), 'second');
  await bindings.authorize(ref, board.revision);
  await trust.untrust();
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await trust.trust();
  const edited = structuredClone(board);
  edited.widgets[0]!.config.data_slots[0]!.path = 'second.json';
  const saved = await dashboards.save(board.id, board.revision, edited);
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await bindings.authorize(ref, saved.revision);
  expect(await bindings.read(ref)).toMatchObject({ kind: 'file', file: { content: 'second' } });
});

it.each(['remove', 'replace'] as const)('does not revive a private grant after a source is %s and restored', async change => {
  const { home, bindings, board, ref, dashboards } = await setup();
  await writeFile(join(home.workspace, 'report.json'), 'private');
  await bindings.authorize(ref, board.revision);
  const edited = structuredClone(board);
  if (change === 'remove') edited.widgets[0]!.config.data_slots = [];
  else edited.widgets[0]!.config.data_slots[0]!.path = 'other.json';
  const changed = await dashboards.save(board.id, board.revision, edited);
  const restored = await dashboards.save(board.id, changed.revision, board);
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await bindings.authorize(ref, restored.revision);
  expect(await bindings.read(ref)).toMatchObject({ kind: 'file', file: { content: 'private' } });
});

it('reads explicitly configured public quotes without a private-source grant', async () => {
  const { app, bindings, board, ref, dashboards } = await setup();
  board.widgets[0]!.config.data_slots = [{ id: 'report', kind: 'quotes', symbols: ['sh600519'] }];
  await dashboards.save(board.id, board.revision, board);
  const market = vi.spyOn(app.accessor.get(IDashboardMarketData), 'snapshots').mockResolvedValue([]);
  try {
    expect(await bindings.read(ref)).toEqual({ kind: 'quotes', items: [] });
    expect(market).toHaveBeenCalledWith(['sh600519']);
  } finally { market.mockRestore(); }
});

it('preserves an authorized source across presentation edits and state saves', async () => {
  const { home, bindings, board, ref, dashboards } = await setup();
  await writeFile(join(home.workspace, 'report.json'), 'private');
  await bindings.authorize(ref, board.revision);
  board.widgets[0]!.config.html = '<h1>Updated presentation</h1>';
  const edited = await dashboards.save(board.id, board.revision, board);
  await dashboards.saveWidgetState(board.id, ref.widget_id, edited.revision, { count: 1 });
  expect(await bindings.read(ref)).toMatchObject({ kind: 'file', file: { content: 'private' } });
});

it.each(['trust', 'source'] as const)('does not submit a task when %s is revoked while reading its state', async change => {
  const { app, project, bindings, board, ref, dashboards, trust } = await setup();
  const session = await app.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: project.root, sessionId: 'task-race-session', ensureMainAgent: true });
  const agent = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID)!;
  const cron = agent.accessor.get(IAgentCronService);
  const task = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate a report' });
  await agent.accessor.get(IWireService).flush();
  board.widgets[0]!.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: project.id, session_id: 'task-race-session', task_id: task.id }];
  const saved = await dashboards.save(board.id, board.revision, board);
  await bindings.authorize(ref, saved.revision);
  const entered = deferred();
  const release = deferred();
  const model = app.accessor.get(ICronReadModel);
  const original = model.getTask.bind(model);
  const read = vi.spyOn(model, 'getTask').mockImplementationOnce(async (...args) => {
    const result = await original(...args);
    entered.resolve();
    await release.promise;
    return result;
  });
  const request = vi.spyOn(cron, 'requestRun').mockRejectedValue(new Error('The task must not run'));
  const submitting = bindings.submit(ref, 'race', saved.widgets[0]!.revision).then(value => value, (error: unknown) => error);
  try {
    await entered.promise;
    if (change === 'trust') { await trust.untrust(); await trust.trust(); }
    else {
      saved.widgets[0]!.config.data_slots = [];
      await dashboards.save(saved.id, saved.revision, saved);
    }
    release.resolve();
    expect(await submitting).toMatchObject({ kind: expect.stringMatching(/forbidden|invalid/) });
    expect(request).not.toHaveBeenCalled();
  } finally { release.resolve(); read.mockRestore(); request.mockRestore(); }
});

it.each(['../outside.json', '..\\outside.json'])('refuses traversal before persisting a grant: %s', async path => {
  const { home, bindings, board, ref } = await setup(path);
  await writeFile(join(home.root, 'outside.json'), 'private');
  await expect(bindings.authorize(ref, board.revision)).rejects.toThrow();
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
});

it('refuses an external symlink and a previously authorized file replaced by one', async () => {
  const { home, bindings, board, ref } = await setup('link/report.json');
  const outside = join(home.home, 'private');
  await mkdir(outside);
  await writeFile(join(outside, 'report.json'), 'private');
  await symlink(outside, join(home.workspace, 'link'), 'junction');
  await expect(bindings.authorize(ref, board.revision)).rejects.toThrow();
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await rm(join(home.workspace, 'link'));
  await mkdir(join(home.workspace, 'link'));
  await writeFile(join(home.workspace, 'link/report.json'), 'allowed');
  await bindings.authorize(ref, board.revision);
  await rm(join(home.workspace, 'link'), { recursive: true });
  await symlink(outside, join(home.workspace, 'link'), 'junction');
  await expect(bindings.read(ref)).rejects.toThrow();
});

it('rejects files larger than 256 KiB and binary inputs', async () => {
  const { home, bindings, board, ref } = await setup();
  await writeFile(join(home.workspace, 'report.json'), Buffer.alloc(256 * 1024 + 1, 65));
  await expect(bindings.authorize(ref, board.revision)).rejects.toMatchObject({ kind: 'invalid' });
  await writeFile(join(home.workspace, 'report.json'), Buffer.from([0, 1, 2, 3]));
  await expect(bindings.authorize(ref, board.revision)).rejects.toThrow();
});

it('requires a task session belonging to the chosen workspace', async () => {
  const { home, app, project, bindings, board, ref, dashboards } = await setup();
  const otherRoot = join(home.root, 'other');
  await mkdir(otherRoot);
  const other = await app.accessor.get(IProjectService).create({ root: otherRoot });
  await app.accessor.get(ISessionManager).create({ workspaceId: other.id, workDir: other.root, sessionId: 'other-session', ensureMainAgent: false });
  board.widgets[0]!.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: project.id, session_id: 'other-session', task_id: 'task' }];
  const saved = await dashboards.save(board.id, board.revision, board);
  await expect(bindings.authorize(ref, saved.revision)).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(bindings.submit(ref, 'run', board.widgets[0]!.revision)).rejects.toMatchObject({ kind: 'forbidden' });
});

it('discards data if workspace trust is revoked during the read', async () => {
  const { home, app, project, bindings, board, ref, trust } = await setup();
  await writeFile(join(home.workspace, 'report.json'), 'private');
  await bindings.authorize(ref, board.revision);
  const lease = await app.accessor.get(IProjectInstanceManager).acquire({ workspaceId: project.id });
  const entered = deferred();
  const release = deferred();
  const fs = lease.instance.program.fs;
  const original = fs.read.bind(fs);
  const spy = vi.spyOn(fs, 'read').mockImplementationOnce(async input => {
    const data = await original(input);
    entered.resolve();
    await release.promise;
    return data;
  });
  try {
    const reading = bindings.read(ref);
    await entered.promise;
    await trust.untrust();
    release.resolve();
    await expect(reading).rejects.toMatchObject({ kind: 'forbidden' });
  } finally {
    release.resolve();
    spy.mockRestore();
    lease.dispose();
  }
});

it('submits only the explicitly bound existing task and reports acceptance rather than success', async () => {
  const { app, project, bindings, board, ref, dashboards, trust } = await setup();
  const session = await app.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: project.root, sessionId: 'task-session', ensureMainAgent: true });
  const agent = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID)!;
  const cron = agent.accessor.get(IAgentCronService);
  const task = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate the bound report' });
  await agent.accessor.get(IWireService).flush();
  board.widgets[0]!.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: project.id, session_id: 'task-session', task_id: task.id }];
  const saved = await dashboards.save(board.id, board.revision, board);
  const request = vi.spyOn(cron, 'requestRun').mockResolvedValue({
    executionId: 'example-run', taskId: task.id, idempotencyKey: 'example-key', promptId: 'example-prompt',
    trigger: 'manual', requestedAt: 1, state: 'queued', turnIds: [], toolCallIds: [], resultRefs: [],
  });
  try {
    await expect(bindings.submit(ref, 'example-key', saved.widgets[0]!.revision)).rejects.toMatchObject({ kind: 'forbidden' });
    await bindings.authorize(ref, saved.revision);
    expect(await bindings.read(ref)).toMatchObject({ kind: 'task', task: { taskId: task.id, sourceLoaded: true } });
    expect(await bindings.submit(ref, 'example-key', saved.widgets[0]!.revision)).toEqual({ run_id: 'example-run' });
    expect(request).toHaveBeenCalledWith(task.id, { idempotencyKey: 'example-key' });
    await trust.untrust();
    await expect(bindings.submit(ref, 'second-request', saved.widgets[0]!.revision)).rejects.toMatchObject({ kind: 'forbidden' });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    request.mockRestore();
  }
});

it('rejects confirmation for an older task binding even when the replacement is authorized', async () => {
  const { app, project, bindings, board, ref, dashboards } = await setup();
  const session = await app.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: project.root, sessionId: 'confirmation-session', ensureMainAgent: true });
  const agent = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID)!;
  const cron = agent.accessor.get(IAgentCronService);
  const first = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate first report' });
  const second = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate second report' });
  await agent.accessor.get(IWireService).flush();
  board.widgets[0]!.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: project.id, session_id: 'confirmation-session', task_id: first.id }];
  const confirmed = await dashboards.save(board.id, board.revision, board);
  await bindings.authorize(ref, confirmed.revision);
  const expectedWidgetRevision = confirmed.widgets[0]!.revision;
  confirmed.widgets[0]!.config.data_slots[0]!.task_id = second.id;
  const replaced = await dashboards.save(board.id, confirmed.revision, confirmed);
  await bindings.authorize(ref, replaced.revision);
  const request = vi.spyOn(cron, 'requestRun').mockRejectedValue(new Error('The replacement task must not run'));
  try {
    await expect(bindings.submit(ref, 'old-confirmation', expectedWidgetRevision)).rejects.toMatchObject({ kind: 'conflict' });
    expect(request).not.toHaveBeenCalled();
  } finally { request.mockRestore(); }
});

it('requires a new confirmation after a deleted task card is restored with the same identity', async () => {
  const { app, project, bindings, dashboards } = await setup();
  const session = await app.accessor.get(ISessionManager).create({ workspaceId: project.id, workDir: project.root, sessionId: 'restored-task-session', ensureMainAgent: true });
  const agent = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID)!;
  const cron = agent.accessor.get(IAgentCronService);
  const first = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate the original report' });
  const second = cron.addTask({ cron: '0 0 1 1 *', prompt: 'Generate the replacement report' });
  await agent.accessor.get(IWireService).flush();
  const initial = await dashboards.create({ title: 'Restorable task card', preset: false });
  const widget = createDashboardWidget('html', 'Task');
  widget.config.html = '<button>Run report</button>';
  widget.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: project.id, session_id: 'restored-task-session', task_id: first.id }];
  initial.widgets.push(widget);
  const confirmed = await dashboards.save(initial.id, initial.revision, initial);
  const ref = { dashboard_id: confirmed.id, widget_id: widget.id, slot_id: 'report' };
  await bindings.authorize(ref, confirmed.revision);
  const expectedWidgetRevision = confirmed.widgets[0]!.revision;
  const removed = await dashboards.save(confirmed.id, confirmed.revision, { ...confirmed, widgets: [] });
  confirmed.widgets[0]!.config.data_slots[0]!.task_id = second.id;
  const restored = await dashboards.save(confirmed.id, removed.revision, confirmed);
  await expect(bindings.read(ref)).rejects.toMatchObject({ kind: 'forbidden' });
  await bindings.authorize(ref, restored.revision);
  const request = vi.spyOn(cron, 'requestRun').mockRejectedValue(new Error('The replacement task must not run'));
  try {
    await expect(bindings.submit(ref, 'deleted-card-confirmation', expectedWidgetRevision)).rejects.toMatchObject({ kind: 'conflict' });
    expect(request).not.toHaveBeenCalled();
  } finally { request.mockRestore(); }
});
