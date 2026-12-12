// @vitest-environment jsdom
import { createApp, h, nextTick, shallowRef } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { createDashboard, createDashboardWidget, type DashboardApi } from '@moonshot-ai/app-core/api';
import DashboardHtmlWidget from '../src/dashboard/DashboardHtmlWidget.vue';

const cleanup: (() => void)[] = [];
afterEach(() => { for (const dispose of cleanup.splice(0)) dispose(); });

it('keeps the HTML instance across polling and acknowledges saved state without discarding its runtime', async () => {
  const nonce = document.createElement('meta');
  nonce.name = 'kimi-script-nonce';
  nonce.content = 'SG9zdC9ub25jZSs=';
  document.head.append(nonce);
  cleanup.push(() => nonce.remove());
  const initial = createDashboard('Research', false);
  const widget = createDashboardWidget('html', 'Interactive note');
  widget.config.html = '<input aria-label="Draft"><button>Save</button>';
  initial.widgets.push(widget);
  const board = shallowRef(initial);
  const api = {
    saveState: vi.fn(async (_boardId, _widgetId, revision, state) => ({ ...board.value, revision: revision + 1, widgets: [{ ...widget, state }] })),
  } satisfies Pick<DashboardApi, 'saveState'>;
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp({ render: () => h(DashboardHtmlWidget, { board: board.value, widget: board.value.widgets[0]!, api: api as unknown as DashboardApi, onSaved: saved => { board.value = saved; } }) });
  app.mount(root);
  cleanup.push(() => { app.unmount(); root.remove(); });
  await nextTick();
  const frame = root.querySelector('iframe')!;
  const source = frame.srcdoc;
  expect(new DOMParser().parseFromString(source, 'text/html').querySelector('script')?.getAttribute('nonce')).toBe(nonce.content);
  const channel = source.match(/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/)?.[0];
  expect(channel).toBeTruthy();
  board.value = structuredClone(initial);
  await nextTick();
  await nextTick();
  expect(root.querySelector('iframe')).toBe(frame);
  expect(frame.srcdoc).toBe(source);
  const reply = vi.spyOn(frame.contentWindow!, 'postMessage');
  window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { version: 1, channel, id: 1, action: 'save-state', data: { text: 'Saved note' } } }));
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ channel, id: 1, ok: true, result: { saved: true, revision: 1 } }), '*'));
  expect(board.value.widgets[0]?.state).toEqual({ text: 'Saved note' });
  expect(root.querySelector('iframe')).toBe(frame);
});

it('submits only after confirmation and includes the version shown to the user', async () => {
  const board = createDashboard('Tasks', false);
  const widget = createDashboardWidget('html', 'Report');
  widget.revision = 7;
  widget.config.html = '<button>Run report</button>';
  widget.config.data_slots = [{ id: 'report', kind: 'task', workspace_id: 'workspace', session_id: 'session', task_id: 'task' }];
  board.widgets.push(widget);
  const api = { submitSlot: vi.fn<DashboardApi['submitSlot']>().mockResolvedValue({ run_id: 'example-run' }) } satisfies Pick<DashboardApi, 'submitSlot'>;
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp({ render: () => h(DashboardHtmlWidget, { board, widget, api: api as unknown as DashboardApi }) });
  app.mount(root);
  cleanup.push(() => { app.unmount(); root.remove(); });
  await nextTick();
  const frame = root.querySelector('iframe')!;
  const channel = frame.srcdoc.match(/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/)?.[0];
  const reply = vi.spyOn(frame.contentWindow!, 'postMessage');
  window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { version: 1, channel, id: 1, action: 'submit', data: { id: 'report' } } }));
  await vi.waitFor(() => expect(root.querySelector('[role="alertdialog"]')).not.toBeNull());
  expect(api.submitSlot).not.toHaveBeenCalled();
  const confirm = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find(button => button.textContent === '运行任务')!;
  confirm.click();
  await vi.waitFor(() => expect(api.submitSlot).toHaveBeenCalledWith(board.id, widget.id, 'report', expect.any(String), 7));
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ channel, id: 1, ok: true, result: { run_id: 'example-run' } }), '*'));
});
