import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { createTestHome } from '@moonshot-ai/testkit/fixtures';
import { expect, it, onTestFinished } from 'vitest';
import { createDashboard, createDashboardWidget, dashboardWidgetStateSchema, securitySymbolSchema } from '#/app/dashboard/dashboard';
import { DashboardStore } from '#/app/dashboard/dashboardStore';
import { JsonAtomicDocumentStore } from '#/persistence/backends/node-fs/atomicDocumentStore';
import { FileStorageService } from '#/persistence/backends/node-fs/fileStorageService';

async function setup() {
  const home = await createTestHome('dashboard-store');
  onTestFinished(() => home.remove());
  const docs = new JsonAtomicDocumentStore(new FileStorageService(home.home));
  const open = () => new DashboardStore(docs, home.home);
  return { home, open, store: open() };
}

it('installs one editable preset, restores changes and never reinstalls removed defaults', async () => {
  const { store, open } = await setup();
  const [initial] = await store.read();
  expect(initial?.widgets.map(widget => widget.kind)).toEqual(['indices', 'watchlist', 'candles', 'heatmap', 'clock']);
  expect(await open().read()).toEqual([initial]);
  const edited = structuredClone(initial!);
  edited.title = '研究';
  edited.widgets[1]!.config.symbols = [];
  edited.placements[1]!.grid.x = 1;
  const saved = await store.save(edited.id, 0, edited);
  expect(saved.revision).toBe(1);
  expect(saved.widgets[1]!.revision).toBe(1);
  expect(saved.widgets[1]!.previous?.config.symbols.length).toBeGreaterThan(0);
  expect(await open().get(saved.id)).toEqual(saved);
  await open().remove(saved.id, 1);
  expect(await open().read()).toEqual([]);
});

it('rejects concurrent saves and preserves the committed board across independent stores', async () => {
  const { store, open } = await setup();
  const [board] = await store.read();
  const one = { ...board!, title: 'one' };
  const two = { ...board!, title: 'two' };
  const results = await Promise.allSettled([store.save(one.id, 0, one), open().save(two.id, 0, two)]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
  const failure = results.find(result => result.status === 'rejected');
  expect(failure?.status === 'rejected' && failure.reason).toMatchObject({ kind: 'conflict' });
  expect((await open().get(one.id)).revision).toBe(1);
});

it('preserves corrupted storage and rejects invalid revisions and document references', async () => {
  const { home, store, open } = await setup();
  const [board] = await store.read();
  const invalid = structuredClone(board!);
  invalid.placements[0]!.widget_id = randomUUID();
  await expect(store.save(invalid.id, 0, invalid)).rejects.toMatchObject({ kind: 'invalid' });
  expect(await open().get(board!.id)).toEqual(board);
  const file = join(home.home, 'dashboard/document.json');
  await writeFile(file, '{"version":999}');
  await expect(open().read()).rejects.toMatchObject({ kind: 'storage' });
  expect(await readFile(file, 'utf8')).toBe('{"version":999}');
});

it('scopes conversation grants to one board and widget and persists grants across restart', async () => {
  const { store, open } = await setup();
  const board = createDashboard('Draft', false, 'workspace');
  board.widgets.push(createDashboardWidget('note', 'Note'), createDashboardWidget('note', 'Other'));
  await store.create(board);
  const selected = board.widgets[0]!;
  await expect(store.authorized(board.id, 'session', 'workspace')).rejects.toMatchObject({ kind: 'forbidden' });
  await store.grant(board.id, 'session', 'workspace', { widget_id: selected.id, widget_revision: selected.revision });
  expect(await open().authorized(board.id, 'session', 'workspace')).toEqual(board);
  await expect(store.authorized(board.id, 'other', 'workspace')).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(store.authorized(board.id, 'session', 'other')).rejects.toMatchObject({ kind: 'forbidden' });
  const invalid = structuredClone(board);
  invalid.widgets[1]!.config.text = 'unauthorized';
  await expect(store.save(board.id, 0, invalid, undefined, { id: 'session', workspaceId: 'workspace' })).rejects.toMatchObject({ kind: 'forbidden' });
  const edited = structuredClone(board);
  edited.widgets[0]!.config.text = 'saved';
  const saved = await store.save(board.id, 0, edited, undefined, { id: 'session', workspaceId: 'workspace' });
  expect(saved.widgets[0]!.config.text).toBe('saved');
  expect((await open().authorized(board.id, 'session', 'workspace')).revision).toBe(1);
  const userEdit = structuredClone(saved);
  userEdit.widgets[0]!.config.text = 'later user change';
  await store.save(board.id, 1, userEdit);
  await expect(open().authorized(board.id, 'session', 'workspace')).rejects.toMatchObject({ kind: 'conflict' });
});

it('publishes only after the authorization guard and ignores client-supplied content history', async () => {
  const { store, open } = await setup();
  const board = createDashboard('Draft', false);
  const widget = createDashboardWidget('html', 'Custom');
  widget.config.html = '<p>Saved</p>';
  board.widgets.push(widget);
  await store.create(board);
  const edited = structuredClone(board);
  edited.widgets[0]!.config.html = '<p>New</p>';
  await expect(store.save(board.id, 0, edited, async () => { throw new Error('revoked'); })).rejects.toThrow('revoked');
  expect(await open().get(board.id)).toEqual(board);
  edited.widgets[0]!.previous = { kind: 'html', title: 'Injected title', config: { ...widget.config, html: '<p>Injected history</p>' }, revision: 80 };
  const saved = await store.save(board.id, 0, edited);
  expect(saved.widgets[0]!.previous).toEqual({ kind: widget.kind, title: widget.title, config: widget.config, revision: 0 });
  const restore = structuredClone(saved);
  restore.widgets[0]!.config = saved.widgets[0]!.previous!.config;
  const restored = await store.save(board.id, 1, restore);
  expect(restored.widgets[0]!.config.html).toBe('<p>Saved</p>');
});

it('keeps a restored widget newer than its deleted identity and does not revive its conversation grant', async () => {
  const { store, open } = await setup();
  const board = createDashboard('Restorable notes', false, 'workspace');
  const widget = createDashboardWidget('note', 'Note');
  board.widgets.push(widget);
  await store.create(board);
  await store.grant(board.id, 'session', 'workspace', { widget_id: widget.id, widget_revision: widget.revision });
  const removed = await store.save(board.id, board.revision, { ...board, widgets: [] });
  const restored = await store.save(board.id, removed.revision, board);
  expect(restored.widgets[0]!.id).toBe(widget.id);
  expect(restored.widgets[0]!.revision).toBeGreaterThan(widget.revision);
  await expect(open().authorized(board.id, 'session', 'workspace')).rejects.toMatchObject({ kind: 'conflict' });
  await store.grant(board.id, 'session', 'workspace', { widget_id: widget.id, widget_revision: restored.widgets[0]!.revision });
  expect((await open().authorized(board.id, 'session', 'workspace')).widgets[0]!.revision).toBe(restored.widgets[0]!.revision);
});

it('clears chart view overrides when the granted widget changes symbols or period without widening edit scope', async () => {
  const { store } = await setup();
  const board = createDashboard('Securities', true, 'workspace');
  const chart = board.widgets.find(widget => widget.kind === 'candles')!;
  const placement = board.placements.find(item => item.widget_id === chart.id)!;
  placement.view = { symbol: 'usAAPL', period: '60' };
  await store.create(board);
  await store.grant(board.id, 'session', 'workspace', { widget_id: chart.id });
  const changed = structuredClone(board);
  changed.widgets.find(widget => widget.id === chart.id)!.config.symbols = ['sz300750'];
  changed.widgets.find(widget => widget.id === chart.id)!.config.period = '300';
  const saved = await store.save(board.id, 0, changed, undefined, { id: 'session', workspaceId: 'workspace' });
  expect(saved.placements.find(item => item.id === placement.id)!.view).toEqual({});
  expect(saved.placements.filter(item => item.id !== placement.id)).toEqual(board.placements.filter(item => item.id !== placement.id));
  const layoutEdit = structuredClone(saved);
  layoutEdit.placements.find(item => item.id === placement.id)!.grid.y += 1;
  await expect(store.save(board.id, saved.revision, layoutEdit, undefined, { id: 'session', workspaceId: 'workspace' })).rejects.toMatchObject({ kind: 'forbidden' });
  const otherView = structuredClone(saved);
  otherView.placements.find(item => item.id !== placement.id)!.view.symbol = 'usAAPL';
  await expect(store.save(board.id, saved.revision, otherView, undefined, { id: 'session', workspaceId: 'workspace' })).rejects.toMatchObject({ kind: 'forbidden' });
});

it.each(['bj920001', 'hkHSCEI', 'hkHSTECH'])('accepts supported market search symbols in saved widgets: %s', symbol => {
  expect(securitySymbolSchema.safeParse(symbol).success).toBe(true);
});

it('accepts nested JSON widget state and enforces its key length limit', () => {
  const state = { ['x'.repeat(100)]: [null, true, 12.5, 'text', { nested: ['value'] }] };
  expect(dashboardWidgetStateSchema.parse(state)).toEqual(state);
  expect(dashboardWidgetStateSchema.safeParse({ ['x'.repeat(101)]: null }).success).toBe(false);
});

it.each([
  { name: 'undefined', value: undefined },
  { name: 'NaN', value: Number.NaN },
  { name: 'infinity', value: Number.POSITIVE_INFINITY },
  { name: 'bigint', value: 1n },
  { name: 'function', value: () => 1 },
  { name: 'nested undefined', value: { nested: [undefined] } },
])('rejects non-JSON widget state: $name', ({ value }) => {
  expect(dashboardWidgetStateSchema.safeParse({ value }).success).toBe(false);
});
