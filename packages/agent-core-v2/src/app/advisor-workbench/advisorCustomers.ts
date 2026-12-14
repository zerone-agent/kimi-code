import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { IProjectService } from '#/app/project/project';
import { LifecycleScope } from '#/app/scopes';
import { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';

export const createAdvisorCustomerSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  notes: z.string().max(20_000),
});

export const advisorCustomerSchema = createAdvisorCustomerSchema.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});

type CreateAdvisorCustomer = z.infer<typeof createAdvisorCustomerSchema>;
type AdvisorCustomer = z.infer<typeof advisorCustomerSchema>;

const customerPrefix = 'customer-';
const customerScope = (projectId: string) => `advisor-workbench/${projectId}`;

export const IAdvisorCustomers = createDecorator<AdvisorCustomers>('advisorCustomers');

export class AdvisorCustomers {
  declare readonly _serviceBrand: undefined;

  constructor(
    @IProjectService private readonly projects: IProjectService,
    @IAtomicDocumentStore private readonly documents: IAtomicDocumentStore,
  ) {}

  async create(projectId: string, input: CreateAdvisorCustomer): Promise<AdvisorCustomer> {
    await this.requireAdvisorProject(projectId);
    const customer = advisorCustomerSchema.parse({
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    });
    await this.documents.set(customerScope(projectId), `${customerPrefix}${customer.id}.json`, customer);
    return customer;
  }

  async list(projectId: string): Promise<AdvisorCustomer[]> {
    await this.requireAdvisorProject(projectId);
    const scope = customerScope(projectId);
    const keys = await this.documents.list(scope, customerPrefix);
    const entries = await Promise.all(keys.map(key => this.documents.get<unknown>(scope, key)));
    return entries.flatMap(entry => entry === undefined ? [] : [advisorCustomerSchema.parse(entry)])
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  async requireAdvisorProject(projectId: string): Promise<void> {
    const project = await this.projects.get(projectId);
    if (project?.kind !== 'managed' || project.securitiesWorkbenchRole !== 'advisor') {
      throw new Error('The project does not have an investment advisor workbench.');
    }
  }
}

registerScopedService(LifecycleScope.App, IAdvisorCustomers, AdvisorCustomers, ScopeActivation.OnDemand, 'advisorWorkbench');
