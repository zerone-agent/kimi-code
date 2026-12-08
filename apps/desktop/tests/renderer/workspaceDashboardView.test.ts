// @vitest-environment jsdom
import { createApp, nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import type { DashboardTarget } from '@moonshot-ai/app-core/lib';

const api = vi.hoisted(() => ({ listMarketCards: vi.fn(), getMarketCard: vi.fn(), refreshMarketCard: vi.fn() }));
const mainView = ref('dashboard');
const dashboardTarget = ref<DashboardTarget>({ workspaceId: 'A' });
const client = {
  mainView, dashboardTarget,
  openDashboard: (workspaceId: string, cardId?: string) => { dashboardTarget.value = { workspaceId, cardId }; },
};
vi.mock('../../../../packages/app-client/src/client/api', () => ({ getClientApi: () => api }));
vi.mock('@moonshot-ai/app-client/client', () => ({ useKimiWebClient: () => client }));
vi.mock('@moonshot-ai/app-client/stores', () => ({ workspacesStore: () => ({
  visibleWorkspaceIds: new Set(['A', 'B']), workspaceById: new Map(['A', 'B'].map(id => [id, { id, name: id }])),
}) }));
vi.mock('@moonshot-ai/app-components', async () => ({
  WorkspaceDashboard: (await import('../../../../packages/app-components/src/market-cards/WorkspaceDashboard.vue')).default,
  MarketCardDetail: (await import('../../../../packages/app-components/src/market-cards/MarketCardDetail.vue')).default,
}));
vi.mock('../../../../packages/app-components/src/FilePreview.vue', () => ({ default: {} }));
import WorkspaceDashboardView from '../../src/renderer/components/WorkspaceDashboardView.vue';

it('preserves workspace scroll through detail and only polls visible running cards until the view closes', async () => {
  vi.useFakeTimers();
  const observed = new Map<Element, IntersectionObserverCallback>();
  class Observer {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(element: Element) { observed.set(element, this.callback); }
    unobserve(element: Element) { observed.delete(element); }
    disconnect() { for (const [element, callback] of observed) if (callback === this.callback) observed.delete(element); }
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  const rows = (workspaceId: string) => ['one', 'two'].map(cardId => ({ workspaceId, cardId,
    lastAttempt: { runId: cardId, state: 'running', requestedDate: '2026-12-08' } }));
  api.listMarketCards.mockImplementation(async (id: string) => rows(id));
  api.getMarketCard.mockImplementation(async (id: string, cardId: string) => rows(id).find(row => row.cardId === cardId));
  const host = document.createElement('div');
  const app = createApp(WorkspaceDashboardView);
  async function settled() { await nextTick(); await Promise.resolve(); await nextTick(); }
  try {
    app.mount(host);
    await settled();
    const scroller = host.querySelector<HTMLElement>('.dashboard-scroll')!;
    scroller.scrollTop = 135;
    const visible = host.querySelector('[data-card-id="one"]')!;
    observed.get(visible)!([{ target: visible, isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    await nextTick();
    await vi.advanceTimersByTimeAsync(2000);
    const edge = host.querySelector('[data-card-id="two"]')!;
    function toggleEdge(isIntersecting: boolean) {
      observed.get(edge)!([{ target: edge, isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
    toggleEdge(true);
    await nextTick();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.getMarketCard).toHaveBeenCalledTimes(1);
    expect(api.getMarketCard).toHaveBeenLastCalledWith('A', 'one', { signal: expect.any(AbortSignal) });
    expect(api.refreshMarketCard).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30 * 3000);
    toggleEdge(false);
    await nextTick();
    await vi.advanceTimersByTimeAsync(35 * 3000);
    const readsOfFirst = () => api.getMarketCard.mock.calls.filter(([, id]) => id === 'one').length;
    expect(readsOfFirst()).toBe(60);
    const firstRow = host.querySelector('[data-card-id="one"]')!;
    expect(firstRow.querySelector('[role="alert"]')).not.toBeNull();
    firstRow.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settled();
    const beforePolling = readsOfFirst();
    await vi.advanceTimersByTimeAsync(3000);
    expect(readsOfFirst()).toBe(beforePolling + 1);
    host.querySelector<HTMLButtonElement>('article button')!.click();
    await settled();
    expect(dashboardTarget.value.cardId).toBe('one');
    host.querySelector<HTMLButtonElement>('.detail-content > button')!.click();
    await settled();
    expect(scroller.scrollTop).toBe(135);
    client.openDashboard('B');
    await settled();
    expect(scroller.scrollTop).toBe(0);
    scroller.scrollTop = 51;
    client.openDashboard('A');
    await settled();
    expect(scroller.scrollTop).toBe(135);
    api.getMarketCard.mockRejectedValueOnce(new Error('Example read failure'));
    client.openDashboard('A', 'unknown');
    await settled();
    expect(host.querySelector('.dashboard-scroll:last-child')?.textContent).toContain('Example read failure');
    api.getMarketCard.mockResolvedValueOnce({ workspaceId: 'A', cardId: 'unknown' });
    const retry = [...host.querySelectorAll<HTMLButtonElement>('.dashboard-scroll:last-child button')].find(button => button.textContent?.includes('retry'));
    retry!.click();
    await settled();
    expect(host.querySelector('.detail-content')).not.toBeNull();
    expect(host.textContent).not.toContain('Example read failure');
    mainView.value = 'chat';
    await settled();
    const count = api.getMarketCard.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.getMarketCard).toHaveBeenCalledTimes(count);
  } finally {
    app.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
