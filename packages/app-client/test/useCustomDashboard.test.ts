import { effectScope, nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { createDashboard, type DashboardApi, type Dashboard } from '@moonshot-ai/app-core/api';
import { useCustomDashboard } from '../src/composables/useCustomDashboard';

function fixture(initial: Dashboard): DashboardApi {
  return {
    list: vi.fn(async () => [initial]), get: vi.fn(async () => initial),
    create: vi.fn(async input => createDashboard(input.title, input.preset, input.workspace_id)),
    save: vi.fn(async (board, revision) => ({ ...board, revision: revision + 1 })),
    remove: vi.fn(), grant: vi.fn(), saveState: vi.fn(), authorizeSlot: vi.fn(), readSlot: vi.fn(), submitSlot: vi.fn(),
    search: vi.fn(async () => []), quotes: vi.fn(async () => []), series: vi.fn(),
  };
}

it('saves edited layout and symbols with the confirmed revision, then reloads persisted content', async () => {
  let persisted = createDashboard('Test', true);
  const api = fixture(persisted);
  api.list = vi.fn(async () => [persisted]);
  api.save = vi.fn(async (next, revision) => {
    expect(revision).toBe(persisted.revision);
    persisted = { ...next, revision: revision + 1 };
    return persisted;
  });
  const scope = effectScope();
  const model = scope.run(() => useCustomDashboard(api, ref(undefined), ref(false)))!;
  await model.reload();
  const edited = structuredClone(model.board.value!);
  edited.placements[1]!.grid.x = 1;
  edited.widgets[1]!.config.symbols = ['sz300750'];
  expect(await model.save(edited)).toBe(true);
  await model.reload();
  expect(model.board.value?.placements[1]?.grid.x).toBe(1);
  expect(model.board.value?.widgets[1]?.config.symbols).toEqual(['sz300750']);
  expect(model.board.value?.revision).toBe(1);
  scope.stop();
});

it('rolls back a failed edit and reads the newer server revision without silent overwrite', async () => {
  const initial = createDashboard('Test', false);
  const latest = { ...initial, revision: 2, title: 'Another client' };
  const api = fixture(initial);
  api.save = vi.fn().mockRejectedValue(new Error('Revision conflict'));
  api.get = vi.fn(async () => latest);
  const scope = effectScope();
  const model = scope.run(() => useCustomDashboard(api, ref(undefined), ref(false)))!;
  await model.reload();
  expect(await model.save({ ...initial, title: 'Local edit' })).toBe(false);
  expect(model.board.value?.title).toBe('Another client');
  expect(model.error.value).toContain('Revision conflict');
  expect(api.save).toHaveBeenCalledTimes(1);
  scope.stop();
});

it('shows global and current project boards together while creating boards in the project', async () => {
  const global = createDashboard('Global', false);
  const project = createDashboard('Project', false, 'current');
  const unrelated = createDashboard('Unrelated', false, 'other');
  const api = fixture(global);
  api.list = vi.fn(async id => id ? [project] : [global, unrelated, project]);
  const scope = effectScope();
  try {
    const model = scope.run(() => useCustomDashboard(api, ref('current'), ref(false)))!;
    await model.reload();
    expect(model.boards.value.map(board => board.id)).toEqual([global.id, project.id]);
    model.activeId.value = global.id;
    expect(model.board.value?.title).toBe('Global');
    expect(await model.create('New board', false)).toBe(true);
    expect(api.create).toHaveBeenCalledWith({ title: 'New board', preset: false, workspace_id: 'current' });
    expect(model.board.value?.workspace_id).toBe('current');
  } finally {
    scope.stop();
  }
});

it('does not leak a late board list across workspace changes', async () => {
  const pending = Promise.withResolvers<Dashboard[]>();
  const initial = createDashboard('First', false, 'first');
  const second = createDashboard('Second', false, 'second');
  const api = fixture(initial);
  api.list = vi.fn(async () => [second]).mockImplementationOnce(() => pending.promise);
  const workspace = ref<string | undefined>('first');
  const scope = effectScope();
  const model = scope.run(() => useCustomDashboard(api, workspace, ref(false)))!;
  workspace.value = 'second';
  await nextTick();
  pending.resolve([initial]);
  await pending.promise;
  expect(model.board.value?.id).toBe(second.id);
  scope.stop();
});

it('reads a conversational update into the current board without overwriting a pending local save', async () => {
  const initial = createDashboard('Before', false);
  const api = fixture(initial);
  api.get = vi.fn(async () => ({ ...initial, title: 'From conversation', revision: 1 }));
  const scope = effectScope();
  const model = scope.run(() => useCustomDashboard(api, ref(undefined), ref(false)))!;
  await model.reload();
  await model.readCurrent();
  expect(model.board.value?.title).toBe('From conversation');
  const save = Promise.withResolvers<Dashboard>();
  api.save = vi.fn(() => save.promise);
  const pending = model.save({ ...model.board.value!, title: 'Editing' });
  await model.readCurrent();
  expect(api.get).toHaveBeenCalledTimes(1);
  save.resolve({ ...initial, title: 'Editing', revision: 2 });
  await pending;
  expect(model.board.value?.title).toBe('Editing');
  scope.stop();
});
