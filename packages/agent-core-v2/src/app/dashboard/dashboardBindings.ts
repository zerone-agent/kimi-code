import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { createDecorator, type ServiceIdentifier } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { IBootstrapService } from '#/app/bootstrap/bootstrap';
import { isVisibleToClient, type VisibilityClientKind } from '#/app/clientKind/clientKind';
import { IProjectService, type Project } from '#/app/project/project';
import { LifecycleScope } from '#/app/scopes';
import { ISessionManager } from '#/app/sessionManager/sessionManager';
import { ICronReadModel, type CronTaskRef, type CronTaskView } from '#/features/cron/cronReadModel';
import { IAgentCronService } from '#/features/cron/cronService';
import { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';
import type { FsReadResponse } from '#/project/projectFs/fs';
import { IProjectInstanceManager } from '#/project/projectInstance/projectInstanceManager';
import { IProjectTrustStore } from '#/project/projectTrust/projectTrustStore';
import { IAgentLifecycleService, MAIN_AGENT_ID } from '#/session/agentLifecycle/agentLifecycle';
import { ISessionContext } from '#/session/sessionContext/sessionContext';
import { dashboardIdSchema, type DashboardWidgetConfig } from './dashboard';
import { IDashboardService } from './dashboardService';
import { DashboardError } from './dashboardStore';
import { IDashboardMarketData, type MarketSnapshot } from './marketData';

export interface DashboardSlotRef {
  dashboard_id: string;
  widget_id: string;
  slot_id: string;
}

export type DashboardSlotData =
  | { kind: 'file'; file: FsReadResponse }
  | { kind: 'task'; task: CronTaskView }
  | { kind: 'quotes'; items: MarketSnapshot[] };

export interface IDashboardBindingService {
  authorize(ref: DashboardSlotRef, expectedRevision: number, visibility?: VisibilityClientKind): Promise<void>;
  read(ref: DashboardSlotRef, visibility?: VisibilityClientKind): Promise<DashboardSlotData>;
  submit(ref: DashboardSlotRef, idempotencyKey: string, expectedWidgetRevision: number, visibility?: VisibilityClientKind): Promise<{ run_id: string }>;
}

export const IDashboardBindingService: ServiceIdentifier<IDashboardBindingService> = createDecorator('dashboardBindingService');

type DataSlot = DashboardWidgetConfig['data_slots'][number];
interface BindingContext {
  ref: DashboardSlotRef;
  slot: DataSlot;
  fingerprint: string;
  board_revision: number;
  widget_revision: number;
  project?: Project;
}

const grantSchema = z.strictObject({
  dashboard_id: dashboardIdSchema, widget_id: dashboardIdSchema, slot_id: z.string().min(1).max(41),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u), granted_at: z.iso.datetime(),
});
const documentSchema = z.strictObject({ version: z.literal(1), grants: z.array(grantSchema).max(10_000) });
const documentKey = 'dashboard/bindings.json';
const maxFileBytes = 256 * 1024;

function sameRef(one: DashboardSlotRef, two: DashboardSlotRef) {
  return one.dashboard_id === two.dashboard_id && one.widget_id === two.widget_id && one.slot_id === two.slot_id;
}

function taskRef(slot: DataSlot): CronTaskRef {
  if (!slot.workspace_id || !slot.session_id || !slot.task_id) throw new DashboardError('invalid', 'Choose a workspace, conversation and task for this data slot');
  return { workspaceId: slot.workspace_id, sessionId: slot.session_id, taskId: slot.task_id };
}

export class DashboardBindingService implements IDashboardBindingService {
  private readonly homeDir: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    @IDashboardService private readonly dashboards: IDashboardService,
    @IAtomicDocumentStore private readonly docs: IAtomicDocumentStore,
    @IBootstrapService bootstrap: IBootstrapService,
    @IProjectService private readonly projects: IProjectService,
    @IProjectTrustStore private readonly trusts: IProjectTrustStore,
    @IProjectInstanceManager private readonly instances: IProjectInstanceManager,
    @ISessionManager private readonly sessions: ISessionManager,
    @ICronReadModel private readonly tasks: ICronReadModel,
    @IDashboardMarketData private readonly market: IDashboardMarketData,
  ) {
    this.homeDir = bootstrap.homeDir;
  }

  async authorize(ref: DashboardSlotRef, expectedRevision: number, visibility?: VisibilityClientKind): Promise<void> {
    const context = await this.context(ref, visibility);
    if (context.board_revision !== expectedRevision) throw new DashboardError('conflict', 'Dashboard changed before binding authorization. Review the source again.');
    if (context.slot.kind === 'file') await this.readFile(context);
    if (context.slot.kind === 'task') await this.readTask(context.slot, visibility);
    const run = async () => {
      await mkdir(join(this.homeDir, 'dashboard'), { recursive: true, mode: 0o700 });
      const release = await lockfile.lock(join(this.homeDir, documentKey), { realpath: false, retries: { retries: 60, minTimeout: 25, maxTimeout: 250, randomize: true } });
      try {
        const latest = await this.context(ref, visibility);
        if (latest.board_revision !== expectedRevision || latest.fingerprint !== context.fingerprint) throw new DashboardError('conflict', 'Data source changed before authorization');
        const document = await this.document();
        document.grants = document.grants.filter(grant => !sameRef(grant, ref));
        document.grants.push({ ...ref, fingerprint: context.fingerprint, granted_at: new Date().toISOString() });
        const parsed = documentSchema.safeParse(document);
        if (!parsed.success) throw new DashboardError('invalid', 'Too many dashboard data bindings');
        await this.docs.set('', documentKey, parsed.data);
      } finally {
        await release();
      }
    };
    const pending = this.queue.then(run, run);
    this.queue = pending.catch(() => undefined);
    await pending;
  }

  async read(ref: DashboardSlotRef, visibility?: VisibilityClientKind): Promise<DashboardSlotData> {
    const context = await this.authorized(ref, visibility);
    const trust = context.project && this.trusts.forProject(context.project);
    let revoked = false;
    const subscription = trust?.onDidChange(() => { if (!trust.isTrusted()) revoked = true; });
    try {
      let data: DashboardSlotData;
      switch (context.slot.kind) {
        case 'quotes': data = { kind: 'quotes', items: await this.market.snapshots(context.slot.symbols ?? []) }; break;
        case 'file': data = { kind: 'file', file: await this.readFile(context) }; break;
        case 'task': data = { kind: 'task', task: await this.readTask(context.slot, visibility) }; break;
      }
      const latest = await this.authorized(ref, visibility);
      if (revoked || latest.fingerprint !== context.fingerprint) throw new DashboardError('forbidden', 'Data binding changed while reading. Review and authorize the source again.');
      return data;
    } finally {
      subscription?.dispose();
    }
  }

  async submit(ref: DashboardSlotRef, idempotencyKey: string, expectedWidgetRevision: number, visibility?: VisibilityClientKind): Promise<{ run_id: string }> {
    if (!idempotencyKey.trim() || idempotencyKey.length > 200) throw new DashboardError('invalid', 'A valid idempotency key is required');
    if (!Number.isSafeInteger(expectedWidgetRevision) || expectedWidgetRevision < 0) throw new DashboardError('invalid', 'Confirm the current widget revision before submitting a task');
    const context = await this.authorized(ref, visibility);
    if (context.widget_revision !== expectedWidgetRevision) throw new DashboardError('conflict', 'The task binding changed after confirmation. Review it and confirm again.');
    if (context.slot.kind !== 'task') throw new DashboardError('invalid', 'Only an explicitly bound task can be submitted');
    const target = taskRef(context.slot);
    const trust = context.project && this.trusts.forProject(context.project);
    let revoked = false;
    const subscription = trust?.onDidChange(() => { if (!trust.isTrusted()) revoked = true; });
    try {
      return await this.sessions.withLifecycleSerialization(target.sessionId, async () => {
        const latest = await this.authorized(ref, visibility);
        if (latest.widget_revision !== expectedWidgetRevision) throw new DashboardError('conflict', 'The task binding changed after confirmation. Review it and confirm again.');
        if (revoked || latest.fingerprint !== context.fingerprint) throw new DashboardError('forbidden', 'Task binding changed before execution');
        await this.readTask(context.slot, visibility);
        const current = await this.authorized(ref, visibility);
        if (current.widget_revision !== expectedWidgetRevision) throw new DashboardError('conflict', 'The task binding changed after confirmation. Review it and confirm again.');
        if (revoked || current.fingerprint !== context.fingerprint) throw new DashboardError('forbidden', 'Task binding changed before execution');
        const session = this.sessions.get(target.sessionId);
        if (!session || session.accessor.get(ISessionContext).workspaceId !== target.workspaceId) throw new DashboardError('forbidden', 'Open the original task conversation before running this binding');
        const agent = session.accessor.get(IAgentLifecycleService).handleOf(MAIN_AGENT_ID);
        if (!agent) throw new DashboardError('forbidden', 'The original task conversation is unavailable');
        const run = await agent.accessor.get(IAgentCronService).requestRun(target.taskId, { idempotencyKey });
        return { run_id: run.executionId };
      });
    } finally { subscription?.dispose(); }
  }

  private async context(ref: DashboardSlotRef, visibility?: VisibilityClientKind): Promise<BindingContext> {
    const { board, token } = await this.dashboards.getBinding(ref.dashboard_id, ref.widget_id, ref.slot_id, visibility);
    const widget = board.widgets.find(item => item.id === ref.widget_id);
    if (!widget || widget.kind !== 'html') throw new DashboardError('not_found', 'Custom widget does not exist');
    const slots = widget.config.data_slots.filter(item => item.id === ref.slot_id);
    if (slots.length !== 1) throw new DashboardError('invalid', 'Data slot is missing or has an ambiguous identity');
    const slot = slots[0]!;
    let project: Project | undefined;
    if (slot.kind !== 'quotes') {
      if (!slot.workspace_id) throw new DashboardError('invalid', 'Choose a workspace for this data slot');
      project = await this.projects.get(slot.workspace_id);
      if (!project || !isVisibleToClient(project.visibility, visibility)) throw new DashboardError('not_found', 'Binding workspace does not exist');
      if (!await this.trusts.forProject(project).get()) throw new DashboardError('forbidden', 'Binding workspace is not trusted');
      if (slot.kind === 'file' && (!slot.path?.trim() || slot.path.includes('\0'))) throw new DashboardError('invalid', 'Choose a file for this data slot');
      if (slot.kind === 'task') await this.assertTaskSession(taskRef(slot), visibility);
    }
    const fingerprint = createHash('sha256').update(JSON.stringify([
      ref.dashboard_id, ref.widget_id, ref.slot_id, token, slot.kind, slot.symbols ?? null,
      slot.workspace_id ?? null, slot.path ?? null, slot.session_id ?? null, slot.task_id ?? null,
      project?.root ?? null, project?.additionalDirs ?? null,
    ])).digest('hex');
    return { ref, slot, fingerprint, board_revision: board.revision, widget_revision: widget.revision, ...(project ? { project } : {}) };
  }

  private async authorized(ref: DashboardSlotRef, visibility?: VisibilityClientKind) {
    const context = await this.context(ref, visibility);
    if (context.slot.kind === 'quotes') return context;
    const document = await this.document();
    if (!document.grants.some(grant => sameRef(grant, ref) && grant.fingerprint === context.fingerprint)) {
      throw new DashboardError('forbidden', 'Authorize this exact data source from the dashboard editor first');
    }
    return context;
  }

  private async document() {
    const value = await this.docs.get<unknown>('', documentKey);
    if (value === undefined) return { version: 1 as const, grants: [] as z.infer<typeof grantSchema>[] };
    const parsed = documentSchema.safeParse(value);
    if (!parsed.success) throw new DashboardError('storage', 'Data binding authorization storage is invalid and has been preserved');
    return parsed.data;
  }

  private async readFile(context: BindingContext): Promise<FsReadResponse> {
    const { slot, project } = context;
    if (!project || !slot.path) throw new DashboardError('invalid', 'File binding is incomplete');
    const lease = await this.instances.acquire({ workspaceId: project.id });
    try {
      const fs = lease.instance.program.fs;
      const entry = await fs.stat({ path: slot.path });
      if (entry.kind !== 'file' || entry.size === undefined || entry.size > maxFileBytes) throw new DashboardError('invalid', 'Choose a regular text file no larger than 256 KiB');
      const result = await fs.read({ path: slot.path, offset: 0, length: maxFileBytes, encoding: 'utf-8', allow_external_symlinks: false });
      if (result.size > maxFileBytes || result.truncated || result.is_binary || Buffer.byteLength(result.content) > maxFileBytes) throw new DashboardError('invalid', 'Bound file is not a complete text file within 256 KiB');
      const after = await fs.stat({ path: slot.path });
      if (after.kind !== 'file' || after.etag !== entry.etag) throw new DashboardError('conflict', 'Bound file changed while reading');
      return result;
    } finally {
      lease.dispose();
    }
  }

  private async assertTaskSession(ref: CronTaskRef, visibility?: VisibilityClientKind) {
    const session = await this.sessions.status(ref.sessionId);
    if (!session || session.archived || session.projectId !== ref.workspaceId || !isVisibleToClient(session.visibility, visibility)) {
      throw new DashboardError('forbidden', 'Task conversation does not belong to the authorized workspace');
    }
  }

  private async readTask(slot: DataSlot, visibility?: VisibilityClientKind) {
    const ref = taskRef(slot);
    await this.assertTaskSession(ref, visibility);
    const task = await this.tasks.getTask(ref, visibility);
    if (!task) throw new DashboardError('not_found', 'Bound task does not exist');
    if (task.latestExecution) {
      const execution = await this.tasks.getExecution({ ...ref, executionId: task.latestExecution.executionId }, visibility);
      if (!execution) throw new DashboardError('conflict', 'Bound task result changed. Refresh and try again.');
      return { ...task, latestExecution: execution };
    }
    return task;
  }
}

registerScopedService(LifecycleScope.App, IDashboardBindingService, DashboardBindingService, ScopeActivation.OnDemand, 'dashboardBindings');
