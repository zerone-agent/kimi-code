import { createDatasourceHistory, createDatasourceQuote } from '#/app/dashboard/datasourceHistory';
import type { Security } from '#/app/dashboard/marketData';
import type { KimiDatasourceConnection } from '#/app/marketCards/kimiDatasource';
import type { CustomWorkbenchDefinition } from './customWorkbenchManifest';

type Tab = NonNullable<CustomWorkbenchDefinition['tabs']>[number];
type Query = Exclude<NonNullable<Tab['bindings']>[number], { tool: 'chat' }>;

export async function readWorkbenchQuery(connection: Pick<KimiDatasourceConnection, 'withTool'>, workspaceId: string, query: Query, now: number, signal?: AbortSignal) {
  const history = createDatasourceHistory(connection, workspaceId, { includeIndices: true, signal });
  const quote = createDatasourceQuote(connection, workspaceId, signal);
  const items = await Promise.all(query.symbols.map(async symbol => {
    const security: Security = {
      symbol, name: symbol, currency: 'CNY', market: 'CN', exchange: symbol.startsWith('sh') ? 'SSE' : 'SZSE',
      kind: /^(?:sh000|sz399)/u.test(symbol) ? 'index' : 'stock',
    };
    switch (query.tool) {
      case 'kimi.history': {
        const result = await history(security, query.days, 'none', now);
        if (!result) throw new Error('History unavailable');
        return { symbol, bars: result.bars, source_time: result.source_time };
      }
      case 'kimi.quote': {
        const result = await quote({ security }, now);
        if (!result) throw new Error('Quote unavailable');
        return { symbol, price: result.price, change_percent: result.change_percent, source_time: result.source_time };
      }
    }
  }));
  return { items, fetched_at: new Date(now).toISOString(), source: 'Kimi Datasource' };
}
