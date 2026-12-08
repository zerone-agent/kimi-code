import { describe, expect, it } from 'vitest';
import { parseMarketCardArtifact } from '../src/client';
import { dashboardUrl, readDashboardTargetFromLocation } from '../src/lib/sessionRoute';

const reference = { schema_version: 1, kind: 'market_card', workspace_id: 'workspace A', card_id: '00000000-0000-4000-8000-000000000001', run_id: '00000000-0000-4000-8000-000000000002', title: 'Example' };
const output = [JSON.stringify(reference)];

describe('persisted market card references', () => {
  it('opens the exact saved card only for a complete canonical tool result', () => {
    expect(parseMarketCardArtifact('CreateMarketCard', output)).toEqual({
      workspaceId: reference.workspace_id, cardId: reference.card_id, runId: reference.run_id, title: reference.title,
    });
    expect(parseMarketCardArtifact('mcp__CreateMarketCard', output)).toBeUndefined();
    expect(parseMarketCardArtifact('CreateMarketCard', ['error', ...output])).toBeUndefined();
    for (const overrides of [{ schema_version: 2 }, { kind: 'file' }, { run_id: null }, { card_id: '../card' }, { workspace_id: ' ' }]) {
      expect(parseMarketCardArtifact('CreateMarketCard', [JSON.stringify({ ...reference, ...overrides })])).toBeUndefined();
    }
  });
  it('round trips encoded workspace and card identifiers and rejects malformed paths', () => {
    const target = { workspaceId: '目录/a b', cardId: 'quote%20' };
    expect(readDashboardTargetFromLocation({ pathname: dashboardUrl(target) })).toEqual(target);
    expect(readDashboardTargetFromLocation({ pathname: '/workspaces/a/dashboard/cards/%' })).toBeNull();
    expect(readDashboardTargetFromLocation({ pathname: '/sessions/a' })).toBeUndefined();
  });
});
