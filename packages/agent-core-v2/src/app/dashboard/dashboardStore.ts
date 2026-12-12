import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import type { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';
import { createDashboard, dashboardIdSchema, dashboardSchema, type Dashboard, type DashboardEditTarget } from './dashboard';

export class DashboardError extends Error {
  constructor(readonly kind: 'disabled' | 'not_found' | 'conflict' | 'invalid' | 'forbidden' | 'storage', message: string) {
    super(message);
    this.name = 'DashboardError';
  }
}

export const dashboardEditTargetSchema = z.strictObject({
  widget_id: dashboardIdSchema.optional(),
  widget_revision: z.number().int().nonnegative().optional(),
  selector: z.string().max(2000).optional(),
}).refine(target => target.widget_id !== undefined || (target.widget_revision === undefined && target.selector === undefined), 'Element targeting requires a widget');

const grantSchema = z.strictObject({
  dashboard_id: dashboardIdSchema,
  session_id: z.string().min(1).max(200),
  workspace_id: z.string().min(1).max(200),
  target: dashboardEditTargetSchema,
});
const documentSchema = z.strictObject({
  version: z.literal(1),
  boards: z.array(dashboardSchema).max(50),
  grants: z.array(grantSchema).max(1000),
  binding_tokens: z.record(z.string(), z.uuid()).default({}),
}).refine(document => new Set(document.boards.map(board => board.id)).size === document.boards.length, 'Duplicate dashboard identity');
type DashboardDocument = z.infer<typeof documentSchema>;
const documentKey = 'dashboard/document.json';
const maxDocumentBytes = 16 * 1024 * 1024;

export class DashboardStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly docs: IAtomicDocumentStore, private readonly homeDir: string) {}

  read(): Promise<Dashboard[]> {
    return this.transaction(document => structuredClone(document.boards));
  }

  async get(id: string): Promise<Dashboard> {
    return this.transaction(document => structuredClone(this.requireBoard(document, id)));
  }

  binding(id: string, widgetId: string, slotId: string): Promise<{ board: Dashboard; token: string }> {
    return this.transaction(document => {
      const board = this.requireBoard(document, id);
      const token = document.binding_tokens[JSON.stringify([id, widgetId, slotId])];
      if (!token) throw new DashboardError('invalid', 'Data slot is missing or has an ambiguous identity');
      return { board: structuredClone(board), token };
    });
  }

  create(board: Dashboard): Promise<Dashboard> {
    return this.transaction(document => {
      if (document.boards.some(candidate => candidate.id === board.id)) throw new DashboardError('conflict', 'Dashboard already exists');
      document.boards.push(dashboardSchema.parse(board));
      return structuredClone(board);
    });
  }

  save(id: string, expectedRevision: number, incoming: Dashboard, guard?: (board: Dashboard) => Promise<void>, session?: { id: string; workspaceId: string }): Promise<Dashboard> {
    return this.transaction(async document => {
      const current = this.requireBoard(document, id);
      if (current.revision !== expectedRevision) throw new DashboardError('conflict', 'Dashboard changed in another client. Reload before saving.');
      const parsed = dashboardSchema.safeParse(incoming);
      if (!parsed.success) throw new DashboardError('invalid', 'Invalid dashboard: ' + parsed.error.issues.map(issue => issue.message).join('; '));
      const next = parsed.data;
      if (next.id !== id || next.workspace_id !== current.workspace_id) throw new DashboardError('invalid', 'Dashboard identity and scope cannot change');
      if (session) this.verifyTarget(document, current, next, session.id, session.workspaceId);
      for (const placement of next.placements) {
        const old = current.widgets.find(widget => widget.id === placement.widget_id);
        const widget = next.widgets.find(item => item.id === placement.widget_id);
        if (!old || !widget) continue;
        if (JSON.stringify(old.config.symbols) !== JSON.stringify(widget.config.symbols)) delete placement.view.symbol;
        if (old.config.period !== widget.config.period) delete placement.view.period;
      }
      next.widgets = next.widgets.map(widget => {
        const old = current.widgets.find(candidate => candidate.id === widget.id);
        if (Buffer.byteLength(JSON.stringify(widget.state)) > 64 * 1024) throw new DashboardError('invalid', 'Widget state exceeds 64 KiB');
        if (!old) {
          const { previous: _previous, ...created } = widget;
          return { ...created, revision: current.revision + 1 };
        }
        const changed = JSON.stringify([old.kind, old.title, old.config]) !== JSON.stringify([widget.kind, widget.title, widget.config]);
        const { previous: _previous, ...updated } = widget;
        return {
          ...updated,
          revision: old.revision + (changed ? 1 : 0),
          ...(changed ? { previous: { kind: old.kind, title: old.title, config: old.config, revision: old.revision } } : old.previous ? { previous: old.previous } : {}),
        };
      });
      next.revision = current.revision + 1;
      next.created_at = current.created_at;
      next.updated_at = new Date().toISOString();
      next.preset = current.preset;
      if (guard) await guard(current);
      document.boards[document.boards.indexOf(current)] = next;
      if (session) {
        const grant = this.requireGrant(document, id, session.id, session.workspaceId);
        const widget = next.widgets.find(candidate => candidate.id === grant.target.widget_id);
        if (widget) grant.target.widget_revision = widget.revision;
      }
      return structuredClone(next);
    });
  }

  remove(id: string, expectedRevision: number, guard?: (board: Dashboard) => Promise<void>): Promise<void> {
    return this.transaction(async document => {
      const board = this.requireBoard(document, id);
      if (guard) await guard(board);
      if (board.revision !== expectedRevision) throw new DashboardError('conflict', 'Dashboard changed in another client. Reload before deleting.');
      document.boards = document.boards.filter(candidate => candidate.id !== id);
      document.grants = document.grants.filter(grant => grant.dashboard_id !== id);
    });
  }

  grant(id: string, sessionId: string, workspaceId: string, target: DashboardEditTarget): Promise<void> {
    return this.transaction(document => {
      const board = this.requireBoard(document, id);
      if (board.execution_workspace_id !== workspaceId) throw new DashboardError('forbidden', 'Choose the dashboard execution workspace before starting an edit');
      const parsed = dashboardEditTargetSchema.parse(target);
      if (parsed.widget_id) {
        const widget = board.widgets.find(candidate => candidate.id === parsed.widget_id);
        if (!widget) throw new DashboardError('not_found', 'Widget does not exist');
        if (parsed.widget_revision !== undefined && widget.revision !== parsed.widget_revision) throw new DashboardError('conflict', 'Widget changed before the edit started');
        parsed.widget_revision = widget.revision;
      }
      document.grants = document.grants.filter(grant => grant.dashboard_id !== id || grant.session_id !== sessionId);
      document.grants.push({ dashboard_id: id, session_id: sessionId, workspace_id: workspaceId, target: parsed });
    });
  }

  authorized(id: string, sessionId: string, workspaceId: string): Promise<Dashboard> {
    return this.transaction(document => {
      const board = this.requireBoard(document, id);
      const grant = this.requireGrant(document, id, sessionId, workspaceId);
      this.verifyGrantRevision(board, grant.target);
      return structuredClone(board);
    });
  }

  private verifyTarget(document: DashboardDocument, current: Dashboard, next: Dashboard, sessionId: string, workspaceId: string): void {
    const grant = this.requireGrant(document, current.id, sessionId, workspaceId);
    this.verifyGrantRevision(current, grant.target);
    if (!grant.target.widget_id) return;
    const selected = grant.target.widget_id;
    const outsideTarget = (board: Dashboard) => ({
      ...board,
      widgets: board.widgets.filter(widget => widget.id !== selected),
      placements: board.placements.map(placement => placement.widget_id === selected ? { ...placement, view: {} } : placement),
    });
    const before = outsideTarget(current);
    const after = outsideTarget(next);
    if (JSON.stringify(before) !== JSON.stringify(after) || !next.widgets.some(widget => widget.id === selected)) {
      throw new DashboardError('forbidden', 'This conversation may only edit the selected widget');
    }
  }

  private verifyGrantRevision(board: Dashboard, target: DashboardEditTarget): void {
    if (!target.widget_id) return;
    const widget = board.widgets.find(candidate => candidate.id === target.widget_id);
    if (!widget || widget.revision !== target.widget_revision) throw new DashboardError('conflict', 'The selected widget changed. Start a new edit from the dashboard.');
  }

  private requireGrant(document: DashboardDocument, boardId: string, sessionId: string, workspaceId: string) {
    const board = this.requireBoard(document, boardId);
    const grant = document.grants.find(candidate => candidate.dashboard_id === boardId && candidate.session_id === sessionId && candidate.workspace_id === workspaceId);
    if (!grant || board.execution_workspace_id !== workspaceId) throw new DashboardError('forbidden', 'This conversation has no permission to edit this dashboard');
    return grant;
  }

  private requireBoard(document: DashboardDocument, id: string): Dashboard {
    const board = document.boards.find(candidate => candidate.id === id);
    if (!board) throw new DashboardError('not_found', 'Dashboard does not exist');
    return board;
  }

  private synchronizeBindings(document: DashboardDocument, previous: Dashboard[]): void {
    const sources = (boards: Dashboard[]) => new Map(boards.flatMap(board => board.widgets.flatMap(widget => widget.kind === 'html' ? widget.config.data_slots.map(slot => [JSON.stringify([board.id, widget.id, slot.id]), JSON.stringify(slot)] as const) : [])));
    const before = sources(previous);
    document.binding_tokens = Object.fromEntries([...sources(document.boards)].map(([key, source]) => [key,
      source === before.get(key) ? document.binding_tokens[key] ?? randomUUID() : randomUUID(),
    ]));
  }

  private transaction<T>(operation: (document: DashboardDocument) => T | Promise<T>): Promise<T> {
    const run = async () => {
      const dir = join(this.homeDir, 'dashboard');
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const release = await lockfile.lock(join(dir, 'document.json'), { realpath: false, retries: { retries: 60, minTimeout: 25, maxTimeout: 250, randomize: true } });
      try {
        const raw = await this.docs.get<unknown>('', documentKey);
        const parsed = raw === undefined ? undefined : documentSchema.safeParse(raw);
        if (parsed && !parsed.success) throw new DashboardError('storage', 'Dashboard storage is invalid. Existing data has been preserved.');
        const document = parsed?.success ? parsed.data : { version: 1 as const, boards: [createDashboard('证券观察', true)], grants: [], binding_tokens: {} };
        const before = JSON.stringify(raw);
        this.synchronizeBindings(document, document.boards);
        const previous = structuredClone(document.boards);
        const result = await operation(document);
        this.synchronizeBindings(document, previous);
        const validated = documentSchema.safeParse(document);
        if (!validated.success) throw new DashboardError('invalid', 'Dashboard document limits or structure are invalid');
        const serialized = JSON.stringify(validated.data);
        if (Buffer.byteLength(serialized) > maxDocumentBytes) throw new DashboardError('invalid', 'Dashboard storage exceeds 16 MiB');
        if (before !== serialized) await this.docs.set('', documentKey, validated.data);
        return result;
      } finally {
        await release();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
