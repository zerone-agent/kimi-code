import { createDecorator, type ServiceIdentifier } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { IBootstrapService } from '#/app/bootstrap/bootstrap';
import { isVisibleToClient, visibilityClientKind, type VisibilityClientKind } from '#/app/clientKind/clientKind';
import { IFlagService } from '#/app/flag/flag';
import { registerFlagDefinition, type FlagDefinitionInput } from '#/app/flag/flagRegistry';
import { IProjectService } from '#/app/project/project';
import { LifecycleScope } from '#/app/scopes';
import { ISessionManager } from '#/app/sessionManager/sessionManager';
import { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';
import { IProjectTrustStore } from '#/project/projectTrust/projectTrustStore';
import { createDashboard, type Dashboard, type DashboardEditTarget, type DashboardWidget } from './dashboard';
import { DashboardError, DashboardStore } from './dashboardStore';
import { validateDashboardHtml } from './dashboardHtml';

export const CUSTOM_DASHBOARD_FLAG = 'custom_dashboard';
const CUSTOM_DASHBOARD_DEFINITION: FlagDefinitionInput = {
  id: CUSTOM_DASHBOARD_FLAG,
  title: 'Custom dashboards',
  description: 'Editable dashboards with securities presets and custom widgets.',
  env: 'KIMI_CODE_EXPERIMENTAL_CUSTOM_DASHBOARD',
  stages: { desktop: 'experimental', web: 'experimental' },
  effectTiming: 'immediate',
};
registerFlagDefinition(CUSTOM_DASHBOARD_DEFINITION);

export interface CreateDashboardInput {
  title: string;
  preset: boolean;
  workspace_id?: string;
}

export interface IDashboardService {
  list(workspaceId?: string, visibility?: VisibilityClientKind): Promise<Dashboard[]>;
  create(input: CreateDashboardInput, visibility?: VisibilityClientKind): Promise<Dashboard>;
  get(id: string, visibility?: VisibilityClientKind): Promise<Dashboard>;
  getBinding(boardId: string, widgetId: string, slotId: string, visibility?: VisibilityClientKind): Promise<{ board: Dashboard; token: string }>;
  save(id: string, expectedRevision: number, board: Dashboard, visibility?: VisibilityClientKind): Promise<Dashboard>;
  remove(id: string, expectedRevision: number, visibility?: VisibilityClientKind): Promise<void>;
  saveWidgetState(boardId: string, widgetId: string, expectedRevision: number, state: DashboardWidget['state'], visibility?: VisibilityClientKind): Promise<Dashboard>;
  grant(boardId: string, sessionId: string, workspaceId: string, target: DashboardEditTarget, visibility?: VisibilityClientKind): Promise<void>;
  getForSession(boardId: string, sessionId: string, workspaceId: string): Promise<Dashboard>;
  saveForSession(boardId: string, sessionId: string, workspaceId: string, expectedRevision: number, board: Dashboard, signal?: AbortSignal): Promise<Dashboard>;
}
export const IDashboardService: ServiceIdentifier<IDashboardService> = createDecorator('dashboardService');

export class DashboardService implements IDashboardService {
  private readonly store: DashboardStore;

  constructor(
    @IAtomicDocumentStore docs: IAtomicDocumentStore,
    @IBootstrapService private readonly bootstrap: IBootstrapService,
    @IFlagService private readonly flags: IFlagService,
    @IProjectService private readonly projects: IProjectService,
    @IProjectTrustStore private readonly trusts: IProjectTrustStore,
    @ISessionManager private readonly sessions: ISessionManager,
  ) {
    this.store = new DashboardStore(docs, bootstrap.homeDir);
  }

  async list(workspaceId?: string, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<Dashboard[]> {
    this.assertEnabled();
    if (workspaceId) await this.assertProject(workspaceId, false, visibility);
    const boards = await this.store.read();
    const filtered = workspaceId ? boards.filter(board => board.workspace_id === workspaceId) : boards;
    const visible = await Promise.all(filtered.map(async board => await this.visibleBoard(board, visibility) ? board : undefined));
    return visible.filter((board): board is Dashboard => board !== undefined);
  }

  async create(input: CreateDashboardInput, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<Dashboard> {
    this.assertEnabled();
    if (input.workspace_id) await this.assertProject(input.workspace_id, false, visibility);
    return this.store.create(createDashboard(input.title, input.preset, input.workspace_id));
  }

  async get(id: string, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<Dashboard> {
    this.assertEnabled();
    const board = await this.store.get(id);
    await this.assertBoard(board, visibility);
    return board;
  }

  async getBinding(boardId: string, widgetId: string, slotId: string, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<{ board: Dashboard; token: string }> {
    this.assertEnabled();
    const result = await this.store.binding(boardId, widgetId, slotId);
    await this.assertBoard(result.board, visibility);
    return result;
  }

  async save(id: string, expectedRevision: number, board: Dashboard, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<Dashboard> {
    this.assertEnabled();
    this.assertContent(board);
    await this.assertBoard(board, visibility);
    return this.store.save(id, expectedRevision, board, async current => {
      this.assertEnabled();
      await this.assertBoard(current, visibility);
      await this.assertBoard(board, visibility);
    });
  }

  remove(id: string, expectedRevision: number, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<void> {
    this.assertEnabled();
    return this.store.remove(id, expectedRevision, board => this.assertBoard(board, visibility));
  }

  async saveWidgetState(boardId: string, widgetId: string, expectedRevision: number, state: DashboardWidget['state'], visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<Dashboard> {
    const board = await this.get(boardId, visibility);
    const widget = board.widgets.find(candidate => candidate.id === widgetId);
    if (!widget) throw new DashboardError('not_found', 'Widget does not exist');
    widget.state = state;
    return this.save(boardId, expectedRevision, board, visibility);
  }

  async grant(boardId: string, sessionId: string, workspaceId: string, target: DashboardEditTarget, visibility = visibilityClientKind(this.bootstrap.clientKind)): Promise<void> {
    await this.get(boardId, visibility);
    await this.assertSession(sessionId, workspaceId, visibility);
    await this.store.grant(boardId, sessionId, workspaceId, target);
  }

  async getForSession(boardId: string, sessionId: string, workspaceId: string): Promise<Dashboard> {
    const visibility = await this.assertSession(sessionId, workspaceId);
    const board = await this.store.authorized(boardId, sessionId, workspaceId);
    await this.assertBoard(board, visibility);
    return board;
  }

  async saveForSession(boardId: string, sessionId: string, workspaceId: string, expectedRevision: number, board: Dashboard, signal?: AbortSignal): Promise<Dashboard> {
    signal?.throwIfAborted();
    await this.assertSession(sessionId, workspaceId);
    this.assertContent(board);
    return this.store.save(boardId, expectedRevision, board, async current => {
      const visibility = await this.assertSession(sessionId, workspaceId);
      await this.assertBoard(current, visibility);
      await this.assertBoard(board, visibility);
      signal?.throwIfAborted();
    }, { id: sessionId, workspaceId });
  }

  private async assertSession(sessionId: string, workspaceId: string, visibility?: VisibilityClientKind): Promise<VisibilityClientKind | undefined> {
    this.assertEnabled();
    const session = await this.sessions.status(sessionId);
    const client = visibility ?? visibilityClientKind(session?.clientKind ?? this.bootstrap.clientKind);
    await this.assertProject(workspaceId, true, client);
    if (!session || session.projectId !== workspaceId || session.archived || !isVisibleToClient(session.visibility, client)) throw new DashboardError('forbidden', 'An active conversation in the execution workspace is required');
    return client;
  }

  private async assertProject(id: string, trusted: boolean, visibility: VisibilityClientKind | undefined): Promise<void> {
    const project = await this.projects.get(id);
    if (!project || !isVisibleToClient(project.visibility, visibility)) throw new DashboardError('not_found', 'Workspace does not exist');
    if (trusted && !await this.trusts.forProject(project).get()) throw new DashboardError('forbidden', 'Workspace is not trusted');
  }

  private async visibleBoard(board: Dashboard, visibility: VisibilityClientKind | undefined): Promise<boolean> {
    const ids = new Set([board.workspace_id, board.execution_workspace_id, ...board.widgets.flatMap(widget => [widget.config, widget.previous?.config].flatMap(config => config?.data_slots.map(slot => slot.workspace_id) ?? []))].filter((id): id is string => !!id));
    const projects = await Promise.all([...ids].map(id => this.projects.get(id)));
    return projects.every(project => !!project && isVisibleToClient(project.visibility, visibility));
  }

  private async assertBoard(board: Dashboard, visibility: VisibilityClientKind | undefined): Promise<void> {
    if (!await this.visibleBoard(board, visibility)) throw new DashboardError('not_found', 'Dashboard does not exist');
  }

  private assertContent(board: Dashboard): void {
    for (const widget of board.widgets) {
      if (widget.kind !== 'html') continue;
      try {
        validateDashboardHtml(widget.config.html);
      } catch (error) {
        throw new DashboardError('invalid', error instanceof Error ? error.message : 'Invalid custom HTML');
      }
    }
  }

  private assertEnabled(): void {
    if (!this.flags.enabled(CUSTOM_DASHBOARD_FLAG)) throw new DashboardError('disabled', 'Enable custom dashboards in experimental settings');
  }
}

registerScopedService(LifecycleScope.App, IDashboardService, DashboardService, ScopeActivation.OnDemand, 'dashboard');
