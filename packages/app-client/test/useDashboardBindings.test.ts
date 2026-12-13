import { effectScope, nextTick, ref, shallowRef } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import { createDashboard, type DashboardApi, type KimiWebApi } from '@moonshot-ai/app-core/api';
import { initClientApi, resetClientApi } from '../src/client/api';
import { useDashboardBindings } from '../src/composables/useDashboardBindings';
import { createFakeKimiWebApi } from '../src/testing';

afterEach(() => resetClientApi());

function dashboardApi(): DashboardApi {
  return {
    list: vi.fn(), get: vi.fn(), create: vi.fn(), remove: vi.fn(), grant: vi.fn(), saveState: vi.fn(),
    authorizeSlot: vi.fn(), readSlot: vi.fn(), submitSlot: vi.fn(), search: vi.fn(), quotes: vi.fn(), series: vi.fn(),
    save: vi.fn(async (board, revision) => ({ ...board, revision: revision + 1 })),
  };
}

it('saves a selected file binding and authorizes its committed revision before showing success', async () => {
  const suggestFiles = vi.fn<KimiWebApi['suggestFiles']>().mockResolvedValue({ items: [{ path: 'research.csv', name: 'research.csv', kind: 'file', score: 1, matchPositions: [] }], truncated: false });
  initClientApi(createFakeKimiWebApi({ suggestFiles }));
  const api = dashboardApi();
  const board = shallowRef(createDashboard('Test', true, 'workspace'));
  const widget = shallowRef(board.value.widgets[0]!);
  const saved = vi.fn();
  const scope = effectScope();
  const data = scope.run(() => useDashboardBindings({ board, widget, api: shallowRef(api), workspaces: ref([{ id: 'workspace', name: 'Project' }]), saved }))!;
  data.query.value = 'research';
  await nextTick();
  await nextTick();
  expect(data.matches.value.map(item => item.path)).toEqual(['research.csv']);
  data.selectedPath.value = 'research.csv';
  await data.bind();
  expect(saved).toHaveBeenCalledOnce();
  expect(saved.mock.calls[0]![0].widgets[0].config.data_slots).toEqual([{ id: 'data', kind: 'file', workspace_id: 'workspace', path: 'research.csv' }]);
  expect(api.authorizeSlot).toHaveBeenCalledWith(board.value.id, widget.value.id, 'data', 1);
  expect(data.notice.value).toBe('数据来源 data 已授权。');
  scope.stop();
});

it('discards a late file search after changing projects', async () => {
  const pending = Promise.withResolvers<Awaited<ReturnType<KimiWebApi['suggestFiles']>>>();
  const suggestFiles = vi.fn<KimiWebApi['suggestFiles']>().mockReturnValueOnce(pending.promise).mockResolvedValue({ items: [], truncated: false });
  initClientApi(createFakeKimiWebApi({ suggestFiles }));
  const board = shallowRef(createDashboard('Test', true, 'workspace'));
  const scope = effectScope();
  const data = scope.run(() => useDashboardBindings({ board, widget: shallowRef(board.value.widgets[0]!), api: shallowRef(dashboardApi()), workspaces: ref([]), saved: vi.fn() }))!;
  data.query.value = 'research';
  await nextTick();
  data.workspace.value = 'another-project';
  await nextTick();
  pending.resolve({ items: [{ path: 'old.csv', name: 'old.csv', kind: 'file', score: 1, matchPositions: [] }], truncated: false });
  await pending.promise;
  expect(data.matches.value).toEqual([]);
  expect(suggestFiles.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
  scope.stop();
});
