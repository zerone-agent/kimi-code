import { ScopeActivation } from '#/_base/di/scope';
import type { CompositionModule } from '#/app/composition/module';
import { CronReadModelService } from '#/features/cron/cronReadModelService';
import { ICronReadModel } from '#/features/cron/cronReadModel';
import { KimiMarketDataSource } from '#/app/marketCards/kimiMarketDataSource';
import { IMarketDataSource, MarketCardService, IMarketCardService } from '#/app/marketCards/marketCardService';
import { CustomWorkbenchService, ICustomWorkbench } from '#/app/custom-workbench/customWorkbenchService';
import { AdvisorRecords, IAdvisorRecords } from '#/app/advisor-workbench/advisorRecords';
import { AdvisorCustomers, IAdvisorCustomers } from '#/app/advisor-workbench/advisorCustomers';
import { AdvisorFollowups, IAdvisorFollowups } from '#/app/advisor-workbench/advisorFollowups';
import { DashboardMarketData, IDashboardMarketData } from '#/app/dashboard/marketData';
import { DashboardService, IDashboardService } from '#/app/dashboard/dashboardService';
import { DashboardBindingService, IDashboardBindingService } from '#/app/dashboard/dashboardBindings';
import { AdvisorTaskContext, IAdvisorTaskContext } from '#/agent/tools/advisor-workbench/advisorTaskContext';

export function workbenchModule(): CompositionModule {
  return {
    name: 'workbench',
    app: (add) => {
      add(ICronReadModel, CronReadModelService, ScopeActivation.OnDemand, 'cronReadModel');
      add(IMarketDataSource, KimiMarketDataSource, ScopeActivation.OnDemand, 'marketDataSource');
      add(IMarketCardService, MarketCardService, ScopeActivation.OnDemand, 'marketCards');
      add(ICustomWorkbench, CustomWorkbenchService, ScopeActivation.OnDemand, 'customWorkbench');
      add(IAdvisorRecords, AdvisorRecords, ScopeActivation.OnDemand, 'advisorWorkbench');
      add(IAdvisorCustomers, AdvisorCustomers, ScopeActivation.OnDemand, 'advisorWorkbench');
      add(IAdvisorFollowups, AdvisorFollowups, ScopeActivation.OnDemand, 'advisorWorkbench');
      add(IDashboardMarketData, DashboardMarketData, ScopeActivation.OnDemand, 'dashboardMarketData');
      add(IDashboardService, DashboardService, ScopeActivation.OnDemand, 'dashboard');
      add(IDashboardBindingService, DashboardBindingService, ScopeActivation.OnDemand, 'dashboardBindings');
    },
    agent: (add) => {
      add(IAdvisorTaskContext, AdvisorTaskContext, ScopeActivation.OnScopeCreated, 'advisorWorkbench');
    },
  };
}
