import type { AgentToolResultData } from '#/agent/toolExecutor/toolResult';
import { createHash } from 'node:crypto';

import type { MarketRunAccepted } from '#/app/marketCards/marketCard';

export function marketCardToolKey(sessionId: string, toolCallId: string): string {
  const digest = createHash('sha256').update(JSON.stringify([sessionId, toolCallId])).digest('hex');
  return `tool:${digest}`;
}

export function marketCardToolResult(workspaceId: string, { card, runId }: MarketRunAccepted): AgentToolResultData {
  if (!card.identity || card.integrityError !== undefined || card.workspaceId !== workspaceId) {
    return { isError: true, output: 'The saved market card could not be verified.' };
  }
  return {
    output: JSON.stringify({
      schema_version: 1,
      kind: 'market_card',
      workspace_id: workspaceId,
      card_id: card.cardId,
      run_id: runId,
      title: card.identity.title,
    }),
  };
}
