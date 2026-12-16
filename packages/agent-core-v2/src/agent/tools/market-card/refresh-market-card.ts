import { type WorkbenchTool } from '#/agent/tools/workbenchAction';
import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import { marketId } from '#/app/marketCards/marketCardStorageSchema';

export const RefreshMarketCardInputSchema = z.strictObject({
  card_id: marketId.describe('The exact saved card ID from a previous market-card reference in the current workspace.'),
});

export type RefreshMarketCardInput = z.infer<typeof RefreshMarketCardInputSchema>;

export interface IRefreshMarketCardTool extends WorkbenchTool<RefreshMarketCardInput> {}
export const IRefreshMarketCardTool = createDecorator<IRefreshMarketCardTool>('refreshMarketCardTool');
