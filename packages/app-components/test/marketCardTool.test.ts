import { expect, it, vi } from 'vitest';
import type { ToolCall } from '@moonshot-ai/app-core/client/types';
import { resolveToolRenderer } from '../src/chat/tool-calls/toolRegistry';
import GenericTool from '../src/chat/tool-calls/GenericTool.vue';
import MarketCardTool from '../src/chat/tool-calls/MarketCardTool.vue';

vi.mock('@moonshot-ai/app-markdown', () => ({ Markdown: {} }));

it('keeps failed and malformed restored output visible in the generic tool', () => {
  const ref = JSON.stringify({ kind: 'market_card', schema_version: 1, workspace_id: 'ws', card_id: '00000000-0000-4000-8000-000000000001', run_id: '00000000-0000-4000-8000-000000000002', title: 'Example' });
  const tool = { name: 'CreateMarketCard', output: [ref], status: 'ok' } as ToolCall;
  expect(resolveToolRenderer(tool)).toBe(MarketCardTool);
  expect(resolveToolRenderer({ ...tool, status: 'error' })).toBe(GenericTool);
  expect(resolveToolRenderer({ ...tool, output: ['rejected'] })).toBe(GenericTool);
});
