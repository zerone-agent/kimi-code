// @vitest-environment jsdom
import { effectScope, ref } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDashboard, type DashboardApi } from '@moonshot-ai/app-core/api';
import { draftStorageKey } from '@moonshot-ai/app-core/lib';
import { initClientApi, resetClientApi } from '../src/client/api';
import { createFakeKimiWebApi } from '../src/testing';
import { useDashboardHost } from '../src/composables/useDashboardHost';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return values.size; },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
  });
});
afterEach(() => { resetClientApi(); vi.unstubAllGlobals(); });

function dashboardApi(): DashboardApi {
  return { list: vi.fn(), get: vi.fn(), create: vi.fn(), remove: vi.fn(), grant: vi.fn(), saveState: vi.fn(), authorizeSlot: vi.fn(), readSlot: vi.fn(), submitSlot: vi.fn(), search: vi.fn(), quotes: vi.fn(), series: vi.fn(), save: vi.fn() };
}

it('opens an authorized chat with a recoverable context draft and never sends a model prompt', async () => {
  const api = dashboardApi();
  const events: string[] = [];
  api.grant = vi.fn(async () => { events.push('granted'); });
  const createSession = vi.fn().mockResolvedValue({ id: 'dashboard-draft', workspaceId: 'workspace' });
  const submitPrompt = vi.fn();
  initClientApi(createFakeKimiWebApi({ getDashboardApi: () => api, createSession, submitPrompt }));
  localStorage.setItem(draftStorageKey('existing-chat'), 'Keep my unfinished request');
  const board = createDashboard('Securities', true, 'workspace');
  const target = { widget_id: board.widgets[2]!.id, widget_revision: 0, selector: '[data-dashboard-element="price"]' };
  const openSessionLink = vi.fn(async () => {
    expect(events).toEqual(['granted']);
    const draft = localStorage.getItem(draftStorageKey('dashboard-draft'));
    expect(draft).toContain(board.id);
    expect(draft).toContain(target.widget_id);
    expect(draft).toContain('price');
    expect(draft).toContain('我的修改要求：');
    events.push('opened');
    return 1;
  });
  const scope = effectScope();
  const host = scope.run(() => useDashboardHost(ref(undefined), { experimentalFlags: ref({ custom_dashboard: true }), openSessionLink }))!;
  await host.modifyDashboard({ board, target });
  expect(createSession).toHaveBeenCalledWith({ workspaceId: 'workspace', title: `修改看板 · ${board.widgets[2]!.title}` });
  expect(api.grant).toHaveBeenCalledWith(board.id, 'dashboard-draft', 'workspace', target);
  expect(openSessionLink).toHaveBeenCalledWith('dashboard-draft', 'deep_link');
  expect(submitPrompt).not.toHaveBeenCalled();
  expect(localStorage.getItem(draftStorageKey('existing-chat'))).toBe('Keep my unfinished request');
  expect(host.customError.value).toBe('');
  scope.stop();
});

it('keeps the user on the board when its execution project has not been trusted', async () => {
  const api = dashboardApi();
  const createSession = vi.fn();
  initClientApi(createFakeKimiWebApi({ getDashboardApi: () => api, createSession, getWorkspaceTrust: vi.fn(async () => ({ trusted: false })) }));
  const openSessionLink = vi.fn();
  const scope = effectScope();
  const host = scope.run(() => useDashboardHost(ref(undefined), { experimentalFlags: ref({ custom_dashboard: true }), openSessionLink }))!;
  await host.modifyDashboard({ board: createDashboard('Test', true, 'workspace'), target: {} });
  expect(createSession).not.toHaveBeenCalled();
  expect(api.grant).not.toHaveBeenCalled();
  expect(openSessionLink).not.toHaveBeenCalled();
  expect(host.customError.value).toContain('信任确认');
  scope.stop();
});
