// @vitest-environment jsdom
import { createApp, defineComponent, h, nextTick, type App } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { IconResolverKey } from '@moonshot-ai/app-ui';
import { createDashboard, createDashboardWidget, type Dashboard, type DashboardApi, type MarketSnapshot } from '@moonshot-ai/app-core/api';
import CustomDashboard from '../src/dashboard/CustomDashboard.vue';
import DashboardWidgetContent from '../src/dashboard/DashboardWidgetContent.vue';
import DashboardWidgetEditor from '../src/dashboard/DashboardWidgetEditor.vue';

let app: App | undefined;
let host: HTMLDivElement | undefined;
let resize: ResizeObserverCallback | undefined;
let viewportWidth = 1000;

beforeEach(() => {
  localStorage.removeItem('kimi-code.dashboard.closed-tabs');
  viewportWidth = 1000;
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  app?.unmount();
  host?.remove();
  app = undefined;
  host = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount(initial: Dashboard) {
  let persisted = initial;
  const modified = vi.fn();
  const api: DashboardApi = {
    list: vi.fn(async () => [persisted]), get: vi.fn(async () => persisted),
    create: vi.fn(), remove: vi.fn(), grant: vi.fn(), saveState: vi.fn(),
    authorizeSlot: vi.fn(), readSlot: vi.fn(), submitSlot: vi.fn(),
    quotes: vi.fn(async () => []), search: vi.fn(async () => []), series: vi.fn().mockRejectedValue(new Error('Fixture has no chart data')),
    save: vi.fn(async (value, revision) => { persisted = { ...value, revision: revision + 1 }; return persisted; }),
  };
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => h(CustomDashboard, { api, onModify: modified }, { 'directory-footer': () => h('p', { 'data-testid': 'directory-footer' }, 'Project market cards') }) });
  app.use(createKimiI18n({ locale: 'zh' }));
  app.provide(IconResolverKey, name => defineComponent({ setup: () => () => h('svg', { 'data-icon': name }) }));
  app.mount(host);
  await nextTick();
  await nextTick();
  resize?.([{ contentRect: { width: viewportWidth } } as ResizeObserverEntry], {} as ResizeObserver);
  await nextTick();
  return { api, current: () => persisted, root: host, modified };
}

it('lays out weighted heatmap tiles independently of the text labels', () => {
  const board = createDashboard('Securities', true);
  const widget = board.widgets.find(item => item.kind === 'heatmap')!;
  const placement = board.placements.find(item => item.widget_id === widget.id)!;
  const symbols = ['sh600519', 'sz300750'];
  widget.config.symbols = symbols;
  const now = '2026-01-01T00:00:00Z';
  const quotes = Object.fromEntries(symbols.map((symbol, index): [string, MarketSnapshot] => [symbol, {
    security: { symbol, name: index === 0 ? '示例证券甲' : '示例证券乙', market: 'CN', exchange: 'example', currency: 'CNY', kind: 'stock' },
    price: 10, change: 1, change_percent: 10, open: null, high: null, low: null, previous_close: null, volume: null, volume_unit: 'shares',
    market_cap: index === 0 ? 300 : 100, source_time: now, fetched_at: now, source: 'example',
  }]));
  host = document.createElement('div');
  app = createApp({ render: () => h(DashboardWidgetContent, { widget, placement, quotes, now: Date.parse(now), loading: false }) });
  app.mount(host);

  const tiles = [...host.querySelectorAll<HTMLElement>('.heat-cell')];
  expect(tiles.map(tile => tile.style.width)).toEqual(['75%', '25%']);
  expect(tiles[0]?.querySelector('.heat-name')?.textContent).toBe('示例证券甲');
  expect(tiles[0]?.querySelector('.heat-change')?.textContent).toBe('+10.00%');
  expect(host.querySelector('.heatmap svg')).toBeNull();
});

it('opens conversation editing through a button while keeping the dashboard free of a chat composer', async () => {
  const board = createDashboard('Securities', true, 'workspace');
  const { root, modified } = await mount(board);
  expect(root.querySelector('.modify-bar')).toBeNull();
  expect(root.querySelector('input[aria-label="用对话修改看板"]')).toBeNull();
  const open = [...root.querySelectorAll<HTMLButtonElement>('.board-tools button')].find(button => button.textContent?.includes('用对话修改'))!;
  open.click();
  expect(modified).toHaveBeenCalledWith({ board, target: {} });
  const card = root.querySelector(`[data-widget-id="${board.widgets[1]!.id}"]`)!;
  card.querySelector<HTMLButtonElement>('[aria-expanded]')!.click();
  await nextTick();
  const edit = [...card.querySelectorAll<HTMLButtonElement>('.action-menu button')].find(button => button.textContent === '用对话修改')!;
  edit.click();
  expect(modified).toHaveBeenLastCalledWith({ board, target: { widget_id: board.widgets[1]!.id, widget_revision: 0 } });
});

it('remembers closed tabs after remount and reopens them with their cards', async () => {
  const board = createDashboard('Securities', true);
  const { root, api } = await mount(board);
  root.querySelector<HTMLButtonElement>('[aria-label="关闭看板标签：Securities"]')!.click();
  await nextTick();

  expect(root.querySelector('.board-tab')).toBeNull();
  expect(root.querySelector('.board-header')).toBeNull();
  expect(api.remove).not.toHaveBeenCalled();

  app?.unmount();
  host?.remove();
  const { root: reopenedRoot, api: reopenedApi } = await mount(board);
  expect(reopenedRoot.querySelector('.board-tab')).toBeNull();
  expect(reopenedRoot.querySelector('.board-header')).toBeNull();

  const directory = reopenedRoot.querySelector('[aria-label="全部看板"]')!;
  expect(directory.lastElementChild?.getAttribute('data-testid')).toBe('directory-footer');
  expect(directory.querySelector('button')?.textContent).toContain('Securities');
  directory.querySelector<HTMLButtonElement>('button')!.click();
  await nextTick();

  expect(reopenedRoot.querySelector('.board-tab button')?.textContent).toContain('Securities');
  expect(reopenedRoot.querySelectorAll('.dashboard-card')).toHaveLength(board.widgets.length);
  expect(reopenedApi.remove).not.toHaveBeenCalled();
  app?.unmount();
  host?.remove();
  const { root: restoredRoot } = await mount(board);
  expect(restoredRoot.querySelector('.board-tab button')?.textContent).toContain('Securities');
});

it.each(['hkHSCEI', 'hkHSTECH'])('uses the searched %s index identity to save an unadjusted chart', async symbol => {
  vi.useFakeTimers();
  const board = createDashboard('Securities', true);
  const widget = board.widgets[2]!;
  widget.config.symbols = [];
  widget.config.adjustment = 'forward';
  const saved = vi.fn();
  const api = { search: vi.fn(async () => [{ symbol, name: 'Index sample', market: 'HK', exchange: 'HKEX', currency: 'HKD', kind: 'index' }]) } as unknown as DashboardApi;
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => h(DashboardWidgetEditor, { board, widget, api, quotes: {}, busy: false, onSave: saved }) });
  app.use(createKimiI18n({ locale: 'zh' }));
  app.provide(IconResolverKey, name => defineComponent({ setup: () => () => h('svg', { 'data-icon': name }) }));
  app.mount(host);
  await nextTick();
  const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
  search.value = symbol;
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  await vi.advanceTimersByTimeAsync(250);
  document.querySelector<HTMLButtonElement>('.search-results button')!.click();
  await nextTick();
  document.querySelector<HTMLFormElement>('.widget-editor')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  expect(saved).toHaveBeenCalledOnce();
  expect(saved.mock.calls[0]![0].config.symbols).toEqual([symbol]);
  expect(saved.mock.calls[0]![0].config.adjustment).toBe('none');
});

it('selects a watchlist security only in its linked chart, leaving an independent chart unchanged', async () => {
  const board = createDashboard('Securities', true);
  const independent = createDashboardWidget('candles', 'Independent');
  independent.config.symbols = ['usAAPL'];
  board.widgets.push(independent);
  board.placements.push({ ...board.placements[2]!, id: 'b1264785-aec9-48a0-845f-f7dd4b2cd8a3', widget_id: independent.id, grid: { x: 0, y: 20, w: 8, h: 8 } });
  const { api, current, root } = await mount(board);
  const rows = root.querySelectorAll<HTMLButtonElement>('.watchlist-row');
  rows[1]!.click();
  await nextTick();
  expect(api.save).toHaveBeenCalledOnce();
  expect(current().placements.find(item => item.widget_id === board.widgets[2]!.id)?.view.symbol).toBe('sz300750');
  expect(current().placements.find(item => item.widget_id === independent.id)?.view.symbol).toBeUndefined();
});

it('keeps an intentionally empty watchlist empty and exposes the add-security action', async () => {
  const board = createDashboard('Securities', true);
  board.widgets[1]!.config.symbols = [];
  const { root, api } = await mount(board);
  const card = root.querySelector(`[data-widget-id="${board.widgets[1]!.id}"]`)!;
  expect(card.querySelectorAll('.watchlist-row')).toHaveLength(0);
  expect(card.textContent).toContain('尚未选择证券');
  expect(card.querySelector('.add-security')?.textContent).toContain('添加或管理证券');
  expect(api.save).not.toHaveBeenCalled();
});

function pointer(target: EventTarget, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, isPrimary: { value: true } });
  target.dispatchEvent(event);
}

it('cancels a drag with Escape without persisting a partial layout', async () => {
  const initial = createDashboard('Securities', true);
  const { api, root, current } = await mount(initial);
  const handle = root.querySelectorAll<HTMLButtonElement>('.card-handle')[1]!;
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = vi.fn(() => true);
  handle.releasePointerCapture = vi.fn();
  pointer(handle, 'pointerdown', 100, 200);
  pointer(window, 'pointermove', 300, 300);
  await nextTick();
  expect(root.querySelector('.is-dragging')).not.toBeNull();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  pointer(window, 'pointerup', 300, 300);
  await nextTick();
  expect(api.save).not.toHaveBeenCalled();
  expect(current().placements).toEqual(initial.placements);
});

it('switches to a narrow single column without saving or changing desktop geometry', async () => {
  viewportWidth = 500;
  const initial = createDashboard('Securities', true);
  const { api, root, current } = await mount(initial);
  expect(root.querySelector('.dashboard-canvas.narrow')).not.toBeNull();
  expect(root.querySelectorAll('.resize-handle')).toHaveLength(0);
  const handle = root.querySelector<HTMLButtonElement>('.card-handle')!;
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  await nextTick();
  expect(api.save).not.toHaveBeenCalled();
  expect(current().placements).toEqual(initial.placements);
});
