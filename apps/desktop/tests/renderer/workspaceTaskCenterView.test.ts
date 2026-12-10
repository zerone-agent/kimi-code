// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import type { TaskCenterTarget } from '@moonshot-ai/app-core/lib';

const api = vi.hoisted(() => ({ getMeta: vi.fn(), listSessions: vi.fn(), listWorkspaceTasks: vi.fn(), getWorkspaceTask: vi.fn(),
  runWorkspaceTask: vi.fn(), cancelWorkspaceTask: vi.fn(), getWorkspaceTaskRun: vi.fn(), listWorkspaceTaskRuns: vi.fn(), getMarketCardRun: vi.fn(), getSessionMediaBlob: vi.fn() }));
const device = vi.hoisted(() => vi.fn(() => api));
const connection = ref('connected');
const workspaceHost = ref<string | undefined>('remote');
const session = { id: 's', workspaceId: 'w', hostId: 'remote', title: 'Source' };
const target = ref<TaskCenterTarget>({ workspaceId: 'w' });
const client = { taskCenterTarget: target, openTaskCenter: (page: TaskCenterTarget) => { target.value = page; }, sessionsForView: ref([session]), activeSessionId: ref('s'), loadAllSessions: vi.fn(),
  experimentalFlags: ref({ workspace_task_center: true }) };
vi.mock('../../../../packages/app-client/src/client/api', () => ({ getClientApi: () => api, getDeviceApi: device }));
vi.mock('@moonshot-ai/app-client/client', () => ({ useKimiWebClient: () => client, getClientApi: () => api, getDeviceApi: device }));
vi.mock('@moonshot-ai/app-client/stores', () => ({ connectionStore: () => ({ get connection() { return connection.value; } }),
  sessionsStore: () => ({ sessions: [session] }),
  hostsStore: () => ({ displayState: () => 'ready' }),
  formatTime: () => 'now', workspacesStore: () => ({ get workspaceById() { return new Map([['w', { id: 'w', hostId: workspaceHost.value }]]); }, workspacesView: [], sessionBelongsToWorkspace: () => true }) }));
vi.mock('@moonshot-ai/app-components', async () => ({
  WorkspaceTaskCenter: (await import('../../../../packages/app-components/src/task-center/WorkspaceTaskCenter.vue')).default,
  TaskRunDetail: (await import('../../../../packages/app-components/src/task-center/TaskRunDetail.vue')).default,
  MarketCardEvidence: (await import('../../../../packages/app-components/src/market-cards/MarketCardEvidence.vue')).default,
  SearchSessionsDialog: { props: ['sessions'], setup: (props: { sessions: { title: string }[] }) => () => h('div', props.sessions.map(row => row.title).join(', ')) }, FilePreview: { props: ['file', 'documentBlob'], setup: (props: { file?: { content: string } }) => () => h('div', props.file?.content) },
}));
vi.mock('../../../../packages/app-components/src/FilePreview.vue', () => ({ default: {} }));
import View from '../../src/renderer/components/WorkspaceTaskCenterView.vue';

afterEach(() => { target.value = { workspaceId: 'w' }; client.activeSessionId.value = 's'; vi.useRealTimers(); vi.clearAllMocks(); });
async function mount() {
  const host = document.createElement('div');
  const conversation = vi.fn();
  const app = createApp(View, { onConversation: conversation }).use(createKimiI18n({ locale: 'en' }));
  app.mount(host);
  await vi.advanceTimersByTimeAsync(0);
  return { host, conversation, app };
}
it('checks the owner capability and does not poll an older remote host', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: {} });
  const { host, app } = await mount();
  try {
    expect(device).toHaveBeenCalledWith('remote');
    expect(host.textContent).toContain('This host does not support Task Center');
    await vi.advanceTimersByTimeAsync(6000);
    expect(api.listWorkspaceTasks).not.toHaveBeenCalled();
  } finally { app.unmount(); }
});

it('returns to the existing conversation and shows a timestamp for its disconnected snapshot', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.listSessions.mockResolvedValue({ items: [session] });
  const { host, app, conversation } = await mount();
  try {
    expect(host.querySelector('main h1')?.textContent).toBe('Task Center');
    expect(host.textContent).toContain('No scheduled tasks');
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === 'Create in conversation')!;
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(conversation).toHaveBeenCalledWith({ sessionId: 's', workspaceId: 'w', expectedHostId: 'remote' }, { compose: true });
    connection.value = 'disconnected';
    await nextTick();
    expect(host.textContent).toContain('Last updated');
    expect(button.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(api.listWorkspaceTasks).toHaveBeenCalledTimes(1);
  } finally { app.unmount(); connection.value = 'connected'; }
});

it('opens source-session media and the referenced market run only after an explicit click', async () => {
  vi.useFakeTimers();
  target.value = { workspaceId: 'w', sessionId: 's', taskId: 'task', executionId: 'execution' };
  client.activeSessionId.value = 'unrelated';
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.getWorkspaceTask.mockResolvedValue({ sessionId: 's', task: { prompt: 'Example report' } });
  api.listWorkspaceTaskRuns.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.getWorkspaceTaskRun.mockResolvedValue({ executionId: 'execution', state: 'needs_review', trigger: 'manual', turnNumbers: [4], toolCallIds: [], requestedAt: 1,
    resultRefs: [{ kind: 'file', artifactId: 'source-file' }, { kind: 'market', workspaceId: 'w', cardId: 'card', runId: 'prior-run' }] });
  api.getSessionMediaBlob.mockResolvedValue({ size: 6, type: 'text/plain', text: async () => 'Source text' });
  const create = vi.fn(() => 'blob:source-file');
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static override createObjectURL = create; static override revokeObjectURL = revoke; });
  const { host, app } = await mount();
  try {
    expect(api.getSessionMediaBlob).not.toHaveBeenCalled();
    expect(api.getMarketCardRun).not.toHaveBeenCalled();
    const click = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.includes(label))!.click();
    click('source-file');
    await vi.advanceTimersByTimeAsync(0);
    expect(device).toHaveBeenLastCalledWith('remote');
    expect(api.getSessionMediaBlob).toHaveBeenCalledWith('s', 'source-file', { workspaceId: 'w', expectedHostId: 'remote', maxBytes: expect.any(Number), signal: expect.any(AbortSignal) });
    expect(host.textContent).toContain('Source text');
    click('prior-run');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.getMarketCardRun).toHaveBeenCalledWith('w', 'card', 'prior-run', { expectedHostId: 'remote', signal: expect.any(AbortSignal) });
    expect(revoke).toHaveBeenCalledWith('blob:source-file');
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});

it('names unloaded sources from owner summaries and refreshes after actions and visibility changes', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  const task = { workspaceId: 'w', sessionId: 'archived-source', taskId: 't', task: { prompt: 'Review notes', cron: '* * * * *' },
    planState: 'active', nextFireAt: null, hasUnresolvedExecution: false, staleThresholdAt: null, runCondition: 'busy', sourceLoaded: true, timeZone: 'UTC' };
  api.listWorkspaceTasks.mockResolvedValue({ items: [task], incompleteSessionIds: [] });
  api.listSessions.mockResolvedValueOnce({ items: [], nextPageToken: 'next' })
    .mockResolvedValueOnce({ items: [{ id: 'archived-source', title: 'Older conversation' }], nextPageToken: null });
  api.runWorkspaceTask.mockResolvedValue({ executionId: 'r' });
  api.cancelWorkspaceTask.mockResolvedValue(undefined);
  const { host, app } = await mount();
  const hidden = vi.spyOn(document, 'hidden', 'get');
  try {
    const row = host.querySelector('li')!;
    expect(row.textContent).toContain('Older conversation');
    expect(api.listSessions).toHaveBeenLastCalledWith({ workspaceId: 'w', archived: 'all', localOnly: true, pageToken: 'next' }, { expectedHostId: 'remote', signal: expect.any(AbortSignal) });
    const click = (label: string) => [...row.querySelectorAll('button')].find(b => b.textContent === label)!.click();
    click('Run now');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.runWorkspaceTask).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Execution request accepted');
    click('Cancel future schedule');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.cancelWorkspaceTask).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Work already handed off and manual requests continue');
    expect(api.listWorkspaceTasks).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(9000);
    expect(api.listWorkspaceTasks).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.listWorkspaceTasks).toHaveBeenCalledTimes(4);
  } finally { app.unmount(); hidden.mockRestore(); }
});

it('shows a readable older run and its source even when the latest execution corrupts the parent summary', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  target.value = { workspaceId: 'w', sessionId: 's', taskId: 'task', executionId: 'older' };
  const older = { executionId: 'older', taskId: 'task', trigger: 'manual', requestedAt: 1, state: 'finished', turnNumbers: [3], toolCallIds: [], resultRefs: [] };
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: ['s'] });
  let rejectParent!: (reason: Error) => void;
  const delayed = new Promise<never>((_, reject) => { rejectParent = reject; });
  api.getWorkspaceTask.mockReturnValueOnce(delayed).mockRejectedValue(new Error('Session task history is incomplete'));
  api.listWorkspaceTaskRuns.mockResolvedValue({ items: [older], incompleteSessionIds: ['s'] });
  api.getWorkspaceTaskRun.mockResolvedValue(older);
  const { host, app, conversation } = await mount();
  try {
    expect(host.textContent).toContain('Requested');
    rejectParent(new Error('Session task history is incomplete'));
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Session task history is incomplete');
    expect(host.textContent).toContain('older');
    const source = [...host.querySelectorAll('button')].find(b => b.textContent === 'Source')!;
    source.click();
    expect(conversation).toHaveBeenCalledWith({ sessionId: 's', workspaceId: 'w', expectedHostId: 'remote' }, undefined);
    target.value = { workspaceId: 'w', sessionId: 's', taskId: 'task' };
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Execution history');
    expect(host.textContent).toContain('older');
    expect(host.textContent).toContain('Could not read these sessions');
    api.getWorkspaceTaskRun.mockRejectedValue(new Error('Execution unreadable'));
    target.value = { workspaceId: 'w', sessionId: 's', taskId: 'task', executionId: 'damaged' };
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Execution unreadable');
    expect(host.textContent).not.toContain('Requested');
  } finally { app.unmount(); }
});

it('retries a failed candidate read and reports an empty workspace only after a successful read', async () => {
  vi.useFakeTimers();
  client.activeSessionId.value = 'other';
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.listSessions.mockResolvedValueOnce({ items: [], nextPageToken: 'next' })
    .mockRejectedValueOnce(new Error('Candidates unavailable')).mockResolvedValueOnce({ items: [], unavailableHosts: ['remote'], nextPageToken: null })
    .mockResolvedValueOnce({ items: [], nextPageToken: null });
  const { host, app } = await mount();
  try {
    const click = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!.click();
    click('Create in conversation');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Candidates unavailable');
    expect(host.textContent).not.toContain('No existing conversation');
    click('Reload');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Session list is incomplete');
    expect(host.textContent).not.toContain('No existing conversation');
    click('Reload');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('No existing conversation');
    expect(host.textContent).not.toContain('Candidates unavailable');
    expect(api.listSessions).toHaveBeenCalledWith({ workspaceId: 'w', archived: false, localOnly: true, pageToken: 'next' }, { expectedHostId: 'remote', signal: expect.any(AbortSignal) });
    expect(device).toHaveBeenLastCalledWith('remote');
  } finally { app.unmount(); }
});

it('suppresses stale resource retries offline and on an older host while allowing a failed probe to retry', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValueOnce({ capabilities: { workspace_task_center: true } })
    .mockRejectedValueOnce(new Error('Probe unavailable')).mockResolvedValueOnce({ capabilities: {} });
  api.listWorkspaceTasks.mockRejectedValue(new Error('List unavailable'));
  const { host, app } = await mount();
  try {
    expect(host.textContent).toContain('List unavailable');
    connection.value = 'disconnected';
    await nextTick();
    expect(host.textContent).not.toContain('Reload');
    connection.value = 'connected';
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Probe unavailable');
    [...host.querySelectorAll('button')].find(b => b.textContent === 'Reload')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('This host does not support Task Center');
    expect(host.textContent).not.toContain('Reload');
  } finally { app.unmount(); connection.value = 'connected'; }
});

it('uses the latest candidate title and ignores a cached active session that moved away', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.listSessions.mockResolvedValueOnce({ items: [], nextPageToken: null })
    .mockResolvedValueOnce({ items: [{ ...session, title: 'Renamed conversation', archived: false }], nextPageToken: null });
  const { host, app, conversation } = await mount();
  try {
    const create = [...host.querySelectorAll('button')].find(button => button.textContent === 'Create in conversation')!;
    create.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(conversation).not.toHaveBeenCalled();
    expect(host.textContent).toContain('No existing conversation');
    client.activeSessionId.value = 'other';
    create.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Renamed conversation');
  } finally { app.unmount(); }
});

it('keeps a selected row on its host until the user explicitly reselects the moved workspace', async () => {
  vi.useFakeTimers();
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  const { host, app } = await mount();
  try {
    expect(target.value.expectedHostId).toBe('remote');
    workspaceHost.value = undefined;
    await vi.advanceTimersByTimeAsync(3000);
    expect(host.textContent).toContain('Select the workspace again');
    expect(api.listWorkspaceTasks).toHaveBeenCalledTimes(1);
    expect(target.value.expectedHostId).toBe('remote');
    host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(target.value.expectedHostId).toBeNull();
    expect(api.listWorkspaceTasks).toHaveBeenLastCalledWith('w', { before: undefined }, { expectedHostId: null, signal: expect.any(AbortSignal) });
  } finally { app.unmount(); workspaceHost.value = 'remote'; }
});

it('keeps the run visible as a historical observation during delayed or failed source checks', async () => {
  vi.useFakeTimers();
  target.value = { workspaceId: 'w', sessionId: 's', taskId: 'task', executionId: 'run' };
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.listWorkspaceTaskRuns.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  let rejectSource!: (reason: Error) => void;
  const delayed = new Promise<never>((_, reject) => { rejectSource = reject; });
  api.getWorkspaceTask.mockReturnValueOnce(delayed).mockResolvedValueOnce({ sourceLoaded: true, task: { prompt: 'Report' } });
  const record = { executionId: 'run', taskId: 'task', trigger: 'manual', requestedAt: 1, state: 'running', turnNumbers: [], toolCallIds: [], resultRefs: [] };
  api.getWorkspaceTaskRun.mockResolvedValueOnce(record).mockResolvedValue({ ...record, state: 'needs_review' });
  const { host, app } = await mount();
  try {
    expect(host.textContent).toContain('Last recorded as Running');
    rejectSource(new Error('Source unavailable'));
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Source unavailable');
    expect(host.textContent).toContain('Last recorded as Running');
    await vi.advanceTimersByTimeAsync(3000);
    expect(host.textContent).toContain('Needs review');
    expect(host.textContent).not.toContain('Last recorded');
  } finally { app.unmount(); }
});

it('uses the current candidate title even when a cached session with the same ID has an older title', async () => {
  vi.useFakeTimers();
  client.activeSessionId.value = 'other';
  api.getMeta.mockResolvedValue({ capabilities: { workspace_task_center: true } });
  api.listWorkspaceTasks.mockResolvedValue({ items: [], incompleteSessionIds: [] });
  api.listSessions.mockResolvedValue({ items: [{ ...session, title: 'Current source name' }] });
  const { host, app } = await mount();
  try {
    [...host.querySelectorAll('button')].find(button => button.textContent === 'Create in conversation')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.textContent).toContain('Current source name');
  } finally { app.unmount(); }
});
