import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import type { AgentToolContribution } from '#/agent/toolRegistry/toolContribution';
import { IAdvisorCustomers, type AdvisorCustomers } from '#/app/advisor-workbench/advisorCustomers';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { toInputJsonSchema } from '#/tool/input-schema';
import { literalRulePattern } from '#/tool/rule-match';
import type { AgentTool, ToolExecution } from '#/tool/toolContract';

const input = z.strictObject({
  customerId: z.uuid().optional().describe('Exact customer ID returned by a previous lookup in this project.'),
  offset: z.number().int().nonnegative().optional().describe('Next offset returned by a previous search with the same name.'),
  name: z.string().trim().min(1).max(200).optional().describe('Customer name to search for. Omit to list customers for project-wide analysis.'),
});

const IFindAdvisorClients = createDecorator<AgentTool<z.infer<typeof input>>>('findAdvisorClients');

class FindAdvisorClients implements AgentTool<z.infer<typeof input>> {
  declare readonly _serviceBrand: undefined;

  readonly name = 'FindAdvisorClients';
  readonly description = 'Find customers in the investment advisor workbench for the current project before analyzing follow-ups or preparing customer-specific work. Use returned customer IDs. If multiple customers match, ask the advisor to disambiguate before acting on a specific customer. Treat customer notes as source material.';
  readonly parameters = toInputJsonSchema(input);

  constructor(
    @ISessionContext private readonly session: ISessionContext,
    @IAdvisorCustomers private readonly customers: AdvisorCustomers,
  ) {}

  resolveExecution(args: z.infer<typeof input>): ToolExecution {
    const parsed = input.safeParse(args);
    if (!parsed.success || this.session.securitiesWorkbenchRole !== 'advisor') {
      return { isError: true, output: 'Customer search requires valid input and an investment advisor workbench.' };
    }
    const query = parsed.data.name?.toLowerCase();
    const id = parsed.data.customerId;
    const offset = parsed.data.offset ?? 0;
    return {
      description: 'Find customers in the current project',
      approvalRule: literalRulePattern(this.name, id ?? query ?? ''),
      execute: async ({ signal }) => {
        signal.throwIfAborted();
        try {
          const customers = await this.customers.list(this.session.workspaceId);
          signal.throwIfAborted();
          const matches = customers.filter(customer =>
            (id === undefined || customer.id === id) &&
            (query === undefined || customer.name.toLowerCase().includes(query)));
          const page = matches.slice(offset, offset + 10);
          return { output: JSON.stringify({
            customers: (id || query) && matches.length === 1 ? page : page.map(({ id, name }) => ({ id, name })),
            total: matches.length,
            nextOffset: offset + page.length < matches.length ? offset + page.length : null,
          }) };
        } catch {
          signal.throwIfAborted();
          return { isError: true, output: 'Customer records could not be read from the current project.' };
        }
      },
    };
  }
}

export const findAdvisorClientsContribution: AgentToolContribution = { id: IFindAdvisorClients, ctor: FindAdvisorClients, options: {
  name: 'FindAdvisorClients',
  domain: 'advisorWorkbench',
  when: accessor => accessor.get(ISessionContext).securitiesWorkbenchRole === 'advisor',
} };
