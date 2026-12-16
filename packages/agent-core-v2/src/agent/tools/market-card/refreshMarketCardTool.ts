import { executeWorkbenchAction, type WorkbenchPreparation } from '#/agent/tools/workbenchAction';
import type { ToolPrepareContext } from '@moonshot-ai/core/tool/types';
import { syntheticToolFailure } from '#/agent/toolExecutor/toolPrepared';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import { marketDataErrorMessage } from '#/app/marketCards/kimiDatasource';
import { IMarketCardService } from '#/app/marketCards/marketCardService';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';

import { marketCardToolKey, marketCardToolResult } from './marketCardToolResult';
import { IRefreshMarketCardTool, RefreshMarketCardInputSchema, type RefreshMarketCardInput } from './refresh-market-card';
import DESCRIPTION from './refresh-market-card.md?raw';

export class RefreshMarketCardTool implements IRefreshMarketCardTool {
  declare readonly _serviceBrand: undefined;

  readonly name = 'RefreshMarketCard';
  readonly description = DESCRIPTION;
  readonly parameters = toInputJsonSchema(RefreshMarketCardInputSchema);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IMarketCardService private readonly cards: IMarketCardService,
  ) {}

  readonly execute = executeWorkbenchAction;

  prepare({ args }: ToolPrepareContext<RefreshMarketCardInput>): WorkbenchPreparation {
    const parsed = RefreshMarketCardInputSchema.safeParse(args);
    if (!parsed.success) {
      return syntheticToolFailure('Invalid market card input. Provide the exact saved card ID.', undefined);
    }
    const { card_id } = parsed.data;
    const summary = `Refresh market card ${card_id}`;
    return { type: 'execute', prepared: {
        description: summary,
        display: { kind: 'generic', summary, detail: parsed.data },
        approvalRule: literalRulePattern(this.name, card_id),
        run: async ({ toolCallId, signal }) => {
          signal.throwIfAborted();
          const { sessionId, workspaceId } = this.session;
          try {
            const accepted = await this.cards.refresh(workspaceId, card_id, { idempotencyKey: marketCardToolKey(sessionId, toolCallId) }, signal);
            return marketCardToolResult(workspaceId, accepted);
          } catch (error) {
            signal.throwIfAborted();
            return { isError: true, output: marketDataErrorMessage(error) ?? 'The market card could not be refreshed. Check that it belongs to the current workspace.' };
          }
        },
    } };
  }
}

export const refreshMarketCardToolContribution: AgentToolContribution = { id: IRefreshMarketCardTool, ctor: RefreshMarketCardTool, options: { name: 'RefreshMarketCard', domain: 'marketCard' } };
