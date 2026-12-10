import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { canRunWorkspaceTask } from '@moonshot-ai/app-client/composables';
import type { AppWorkspaceTask, AppWorkspaceTaskRun } from '@moonshot-ai/app-core/api';
import WorkspaceTaskCenter from '../src/task-center/WorkspaceTaskCenter.vue';
import TaskRunDetail from '../src/task-center/TaskRunDetail.vue';

const run: AppWorkspaceTaskRun = { trigger: 'manual', executionId: 'r', taskId: 't', idempotencyKey: 'k', promptId: 'p', state: 'needs_review', turnNumbers: [7], toolCallIds: [], requestedAt: 1, resultRefs: [] };
const task: AppWorkspaceTask = { workspaceId: 'w', sessionId: 's', taskId: 't', task: { id: 't', cron: '* * * * *', prompt: 'Summarize expenses', createdAt: 1 }, timeZone: 'UTC', planState: 'active', nextFireAt: 2, runCondition: 'busy', sourceLoaded: true, historyIncomplete: false, staleThresholdAt: 604800001, hasUnresolvedExecution: false };

it('shows the source and instruction together and distinguishes busy from unresolved work', async () => {
  expect(canRunWorkspaceTask(task)).toBe(true);
  const app = createSSRApp(() => h(WorkspaceTaskCenter, { tasks: [{ ...task, latestExecution: { ...run, state: 'finished' }, hasUnresolvedExecution: true }], runs: [], names: new Map([['s', 'Source session']]), pending: false, available: true, canRun: canRunWorkspaceTask }));
  app.use(createKimiI18n({ locale: 'zh' }));
  const html = await renderToString(app);
  expect(html).toMatch(/<li[^>]*>(?:(?!<\/li>).)*Summarize expenses(?:(?!<\/li>).)*Source session(?:(?!<\/li>).)*<\/li>/s);
  expect(html).toMatch(/<button disabled[^>]*>立即运行/);
  expect(html).toContain('取消后续定时');
});

it('displays an unresolved execution and absence of evidence', async () => {
  const app = createSSRApp(() => h(TaskRunDetail, { run, available: false }));
  app.use(createKimiI18n({ locale: 'zh' }));
  const html = await renderToString(app);
  expect(html).toContain('待核对');
  expect(html).toContain('暂无结果引用');
  expect(html).not.toContain('刷新成功');
});

it('distinguishes one-time and recurring handoff rules and shows the coalesced occurrence range', async () => {
  const rows = [
    { ...task, taskId: 'first', task: { ...task.task, recurring: false }, staleThresholdAt: null },
    { ...task, taskId: 'repeat', staleThresholdAt: 604800001 },
    { ...task, taskId: 'unlimited', staleThresholdAt: null },
  ];
  const app = createSSRApp(() => h(WorkspaceTaskCenter, { tasks: rows, runs: [], names: new Map(), pending: false, available: true, canRun: canRunWorkspaceTask }));
  app.use(createKimiI18n({ locale: 'en' }));
  const html = await renderToString(app);
  const [first, repeat, unlimited] = html.match(/<li\b[^>]*>.*?<\/li>/gs) ?? [];
  expect(first).toContain('One-time');
  expect(first).toContain('Ends on scheduled handoff');
  expect(repeat).toContain('Recurring');
  expect(repeat).toContain('Ends on the next scheduled handoff at or after ' + new Date(604800001).toLocaleString('en', { timeZone: 'UTC' }));
  expect(unlimited).toContain('Recurring');
  expect(unlimited).toContain('No age limit');
  const detail = createSSRApp(() => h(TaskRunDetail, { run: { ...run, trigger: 'scheduled', scheduledAt: 1, occurrenceEnd: 5000, coalescedCount: 3 }, available: true }));
  detail.use(createKimiI18n({ locale: 'en' }));
  const output = await renderToString(detail);
  expect(output).toContain('3 scheduled occurrences');
  expect(output).toContain(new Date(5000).toLocaleString('en'));
});

it.each([true, false])('offers cancellation with disabled scheduling only for a loaded source (%s)', async sourceLoaded => {
  const app = createSSRApp(() => h(WorkspaceTaskCenter, { tasks: [{ ...task, sourceLoaded, runCondition: 'disabled' }],
    runs: [], names: new Map(), pending: false, available: true, canRun: canRunWorkspaceTask }));
  app.use(createKimiI18n({ locale: 'en' }));
  const html = await renderToString(app);
  expect(html).toMatch(sourceLoaded ? /<button(?! disabled)[^>]*>Cancel future schedule/ : /<button disabled[^>]*>Cancel future schedule/);
  expect(html.includes('Open the source conversation to')).toBe(!sourceLoaded);
});

it.each([true, false, undefined])('qualifies an in-progress record until its source is known to be loaded (%s)', async sourceLoaded => {
  const app = createSSRApp(() => h(TaskRunDetail, { run: { ...run, state: 'running' }, available: true, sourceLoaded }));
  app.use(createKimiI18n({ locale: 'en' }));
  const html = await renderToString(app);
  expect(html.includes('Last recorded')).toBe(sourceLoaded !== true);
});
