// @vitest-environment jsdom
import { createApp, createSSRApp, h, nextTick } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it, vi } from 'vitest';
import type { AppMarketCard } from '@moonshot-ai/app-core/api';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import MarketCardDetail from '../src/market-cards/MarketCardDetail.vue';
import WorkspaceDashboard from '../src/market-cards/WorkspaceDashboard.vue';

it('shows each card independently, keeping the successful quote through an empty attempt', async () => {
  const cards = [
    { cardId: 'one', workspaceId: 'ws', lastSuccess: { quote: { close: '128.40', tradeDate: '2026-12-07' }, refreshedAt: '2026-12-07' }, lastAttempt: { state: 'empty', requestedDate: '2026-12-08' } },
    { cardId: 'two', workspaceId: 'ws', lastAttempt: { state: 'empty', requestedDate: '2026-12-08' } },
    { cardId: 'three', workspaceId: 'ws', integrityError: 'damaged card' },
  ] as AppMarketCard[];
  const html = await renderToString(createSSRApp({ render: () => h(WorkspaceDashboard, { cards, loading: false, error: '', refreshing: new Set<string>(), cardErrors: {} }) }));
  expect(html).toContain('128.40');
  expect(html).toContain('2026-12-07');
  expect(html).toContain('2026-12-08');
  expect(html).toContain('damaged card');
  expect(html.match(/<article/g)).toHaveLength(3);
});

vi.mock('../src/FilePreview.vue', () => ({
  default: { props: ['file', 'documentBlob'], render(this: { file: { content: string } | null; documentBlob: Blob | undefined }) {
    return h('div', { 'data-blob-size': this.documentBlob?.size }, this.file?.content);
  } },
}));

it('keeps the table and price evidence on the successful run and opens the latest empty attempt separately', async () => {
  const card = { cardId: 'card', workspaceId: 'workspace', lastAttempt: { runId: 'empty', state: 'empty', requestedDate: '2026-12-08' },
    lastSuccess: { runId: 'success', quote: { close: '84.60', tradeDate: '2026-12-07' }, refreshedAt: '2026-12-07' } } as AppMarketCard;
  const getRun = vi.fn(async (_id: string, runId: string) => ({ runId, requestedDate: '2026-12-07', state: runId === 'success' ? 'success' : 'empty', queryParameters: {} }));
  const csv = 'code,close\nEXAMPLE-B,84.60';
  const readArtifact = vi.fn(async () => ({ size: csv.length, text: async () => csv }));
  const host = document.createElement('div');
  document.body.append(host);
  const app = createApp({ render: () => h(MarketCardDetail, { card, busy: false, reads: { getRun, readArtifact } as never }) });
  app.use(createKimiI18n({ locale: 'en' }));
  app.mount(host);
  async function click(label: string) {
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)!;
    button.click();
    await nextTick();
    await Promise.resolve();
    await nextTick();
    return button;
  }
  try {
    const trigger = await click('Price evidence');
    expect(getRun).toHaveBeenLastCalledWith('card', 'success', expect.any(AbortSignal));
    await click('Close');
    expect(document.activeElement).toBe(trigger);
    await click('Latest attempt');
    expect(getRun).toHaveBeenLastCalledWith('card', 'empty', expect.any(AbortSignal));
    await click('Close');
    await click('Linked table');
    expect(readArtifact).toHaveBeenLastCalledWith('card', 'success', 'table', expect.any(AbortSignal));
    expect(host.querySelector('[data-blob-size]')?.textContent).toBe(csv);
  } finally {
    app.unmount();
    host.remove();
  }
});
