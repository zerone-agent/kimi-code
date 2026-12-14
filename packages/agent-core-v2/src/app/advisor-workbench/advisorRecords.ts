import { createHash, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import lockfile from 'proper-lockfile';
import { z } from 'zod';

import { createDecorator } from '#/_base/di/instantiation';
import { registerScopedService, ScopeActivation } from '#/_base/di/scope';
import { FILE_ID_REGEX, IFileService } from '#/app/file/fileService';
import { LifecycleScope } from '#/app/scopes';
import { IAtomicDocumentStore } from '#/persistence/interface/atomicDocumentStore';
import { IFileSystemStorageService } from '#/persistence/interface/storage';
import { IAdvisorCustomers, type AdvisorCustomers } from './advisorCustomers';
import { IAdvisorFollowups, type AdvisorFollowups } from './advisorFollowups';

const hashId = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1).max(20_000);
const timestamp = z.iso.datetime();
const revision = z.number().int().positive();
const advisorEvidenceInput = z.strictObject({
  customerId: z.uuid(),
  roundId: hashId.optional(),
  sessionId: z.string().min(1),
  sourceMessageId: z.string().min(1).max(300).optional(),
  text: z.string().max(50_000),
  actualVisitTime: z.string().trim().min(1).max(200).optional(),
});
export const recordAdvisorEvidenceSchema = advisorEvidenceInput.extend({
  fileId: z.string().regex(FILE_ID_REGEX).optional(),
}).refine(value => value.text.trim().length > 0 || value.fileId !== undefined, 'Enter a record or select a file.');
const attachmentSchema = z.discriminatedUnion('status', [
  z.strictObject({ name: z.string(), mediaType: z.string(), size: z.number().int().nonnegative(), status: z.literal('unreadable') }),
  z.strictObject({ name: z.string(), mediaType: z.string(), size: z.number().int().nonnegative(), status: z.literal('readable'), extractedText: z.string().max(50_000) }),
]);
export const advisorVisitEvidenceSchema = advisorEvidenceInput.extend({
  attachment: attachmentSchema.optional(),
  id: z.uuid(),
  roundId: hashId,
  createdAt: timestamp,
});

const taskInput = z.strictObject({ description: text, timing: text });
export const editAdvisorRecapSchema = z.strictObject({
  summary: text,
  message: text,
  expectedRevision: revision,
});
const advisorRecapContentSchema = z.strictObject({
  roundId: hashId,
  evidenceIds: z.array(z.uuid()).min(1).max(30),
  summary: text,
  message: text,
  proposedTasks: z.array(taskInput).max(30),
});
export const submitAdvisorRecapSchema = advisorRecapContentSchema.extend({ expectedRevision: revision.optional() });
const advisorRecapSchema = advisorRecapContentSchema.extend({
  id: hashId,
  sessionId: z.string().min(1),
  revision,
  createdAt: timestamp,
});
const advisorArchiveSchema = z.strictObject({
  id: hashId,
  recap: advisorRecapSchema,
  archivedAt: timestamp,
});
const advisorTaskSchema = taskInput.extend({
  id: hashId,
  archiveId: hashId,
  status: z.enum(['pending', 'completed']),
  progress: z.array(z.strictObject({
    text,
    at: timestamp,
    source: z.strictObject({
      sessionId: z.string().min(1),
      turnId: z.number().int().nonnegative(),
      toolCallId: z.string().min(1),
    }).optional(),
  })),
  revision,
});
export const advisorVisitSchema = z.strictObject({
  id: hashId,
  customerId: z.uuid(),
  evidence: z.array(advisorVisitEvidenceSchema),
  draft: advisorRecapSchema.optional(),
  submissions: z.array(advisorRecapSchema).default([]),
  archives: z.array(advisorArchiveSchema),
  tasks: z.array(advisorTaskSchema),
});
export const archiveAdvisorVisitSchema = z.strictObject({ expectedRevision: revision });
export const updateAdvisorTaskSchema = z.strictObject({
  expectedRevision: revision,
  status: z.enum(['pending', 'completed']),
  progress: text,
});

type EvidenceInput = z.infer<typeof recordAdvisorEvidenceSchema>;
type RecapInput = z.infer<typeof submitAdvisorRecapSchema>;
type EditInput = z.infer<typeof editAdvisorRecapSchema>;
type TaskInput = z.infer<typeof updateAdvisorTaskSchema>;
type Visit = z.infer<typeof advisorVisitSchema>;

const prefix = 'visit-';
const scopeOf = (projectId: string) => `advisor-workbench/${projectId}`;
const keyOf = (roundId: string) => `${prefix}${hashId.parse(roundId)}.json`;
const digest = (parts: readonly unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export class AdvisorRecordError extends Error {
  constructor(readonly kind: 'missing' | 'conflict' | 'invalid', message: string) {
    super(message);
  }
}

export const IAdvisorRecords = createDecorator<AdvisorRecords>('advisorRecords');

export class AdvisorRecords {
  declare readonly _serviceBrand: undefined;

  constructor(
    @IAdvisorCustomers private readonly customers: AdvisorCustomers,
    @IAdvisorFollowups private readonly followups: AdvisorFollowups,
    @IAtomicDocumentStore private readonly documents: IAtomicDocumentStore,
    @IFileSystemStorageService private readonly storage: IFileSystemStorageService,
    @IFileService private readonly files: IFileService,
  ) {}

  async list(projectId: string): Promise<Visit[]> {
    await this.customers.requireAdvisorProject(projectId);
    const scope = scopeOf(projectId);
    const keys = await this.documents.list(scope, prefix);
    const results = await Promise.all(keys.filter(key => /^visit-[a-f0-9]{64}\.json$/.test(key))
      .map(key => this.documents.get<unknown>(scope, key)));
    return results.flatMap(value => value === undefined ? [] : [advisorVisitSchema.parse(value)]);
  }

  async readAttachment(projectId: string, roundId: string, evidenceId: string) {
    await this.customers.requireAdvisorProject(projectId);
    const scope = scopeOf(projectId);
    const raw = await this.documents.get<unknown>(scope, keyOf(roundId));
    const visit = raw === undefined ? undefined : advisorVisitSchema.parse(raw);
    const evidence = visit?.evidence.find(item => item.id === evidenceId);
    if (!evidence?.attachment) throw new AdvisorRecordError('missing', 'Evidence attachment not found.');
    const bytes = await this.storage.read(scope, `attachment-${evidence.id}`);
    if (!bytes) throw new AdvisorRecordError('missing', 'Evidence attachment not found.');
    return { name: evidence.attachment.name, bytes };
  }

  async recordEvidence(projectId: string, input: EvidenceInput): Promise<Visit> {
    const { fileId, ...evidence } = recordAdvisorEvidenceSchema.parse(input);
    const clients = await this.customers.list(projectId);
    if (!clients.some(client => client.id === evidence.customerId)) {
      throw new AdvisorRecordError('missing', 'Customer not found in the current project.');
    }
    const roundId = evidence.roundId ?? digest([projectId, randomUUID()]);
    const preparationExists = evidence.roundId !== undefined && (await this.followups.list(projectId)).some(item =>
      item.type === 'preparation' && item.roundId === roundId && item.customerId === evidence.customerId);
    const evidenceId = randomUUID();
    const attachment = fileId ? await this.copyAttachment(projectId, evidenceId, fileId) : undefined;
    try {
      return await this.transaction(projectId, roundId, visit => {
        if (!visit && evidence.roundId && !preparationExists) {
          throw new AdvisorRecordError('missing', 'Follow-up round not found for this customer.');
        }
        const current: Visit = visit ?? { id: roundId, customerId: evidence.customerId, evidence: [], submissions: [], archives: [], tasks: [] };
        if (current.customerId !== evidence.customerId) {
          throw new AdvisorRecordError('invalid', 'Follow-up round belongs to a different customer.');
        }
        current.evidence.push({
          ...evidence, id: evidenceId, roundId, createdAt: new Date().toISOString(),
          ...(attachment ? { attachment } : {}),
        });
        return current;
      });
    } catch (error) {
      if (attachment) {
        const stored = await this.documents.get<Visit>(scopeOf(projectId), keyOf(roundId));
        if (!stored?.evidence.some(item => item.id === evidenceId)) {
          await this.storage.delete(scopeOf(projectId), `attachment-${evidenceId}`);
        }
      }
      throw error;
    }
  }

  async submitRecap(
    context: { projectId: string; sessionId: string; turnId: number; toolCallId: string },
    input: RecapInput,
    signal: AbortSignal,
  ): Promise<{ id: string; roundId: string }> {
    const { expectedRevision, ...recap } = submitAdvisorRecapSchema.parse(input);
    const id = digest([context.projectId, context.sessionId, context.turnId, context.toolCallId, 'recap']);
    const visit = await this.transaction(context.projectId, recap.roundId, current => {
      if (!current) throw new AdvisorRecordError('missing', 'A follow-up record with original evidence is required.');
      if (current.submissions.some(item => item.id === id)) return current;
      if (current.draft?.revision !== expectedRevision) {
        throw new AdvisorRecordError('conflict', 'Follow-up draft has changed. Review its current revision before regenerating.');
      }
      if (new Set(recap.evidenceIds).size !== recap.evidenceIds.length ||
        recap.evidenceIds.some(evidenceId => !current.evidence.some(evidence =>
          evidence.id === evidenceId && (evidence.text.trim() || evidence.attachment?.status === 'readable')))) {
        throw new AdvisorRecordError('invalid', 'Evidence must belong to this follow-up round.');
      }
      const draft = {
        ...recap, id, sessionId: context.sessionId,
        revision: (current.draft?.revision ?? 0) + 1,
        createdAt: new Date().toISOString(),
      };
      current.draft = draft;
      current.submissions.push(draft);
      return current;
    }, signal);
    return { id, roundId: visit.id };
  }

  editRecap(projectId: string, roundId: string, input: EditInput): Promise<Visit> {
    const { expectedRevision, ...fields } = editAdvisorRecapSchema.parse(input);
    return this.transaction(projectId, roundId, visit => {
      if (!visit?.draft) throw new AdvisorRecordError('missing', 'Follow-up draft not found.');
      if (visit.draft.revision !== expectedRevision) throw new AdvisorRecordError('conflict', 'Follow-up draft has changed. Reload before editing.');
      visit.draft = { ...visit.draft, ...fields, revision: expectedRevision + 1 };
      return visit;
    });
  }

  archive(projectId: string, roundId: string, expectedRevision: number, signal?: AbortSignal): Promise<Visit> {
    return this.transaction(projectId, roundId, visit => {
      if (!visit?.draft) throw new AdvisorRecordError('missing', 'Follow-up draft not found.');
      if (visit.archives.some(item => item.recap.revision === expectedRevision)) return visit;
      if (visit.draft.revision !== expectedRevision) throw new AdvisorRecordError('conflict', 'Follow-up draft has changed. Reload before archiving.');
      const archivedAt = new Date().toISOString();
      const archive = { id: digest([visit.id, expectedRevision]), recap: structuredClone(visit.draft), archivedAt };
      visit.archives.push(archive);
      for (const item of archive.recap.proposedTasks) {
        const id = digest([visit.id, item.description, item.timing]);
        if (visit.tasks.some(task => task.id === id)) continue;
        visit.tasks.push({ ...item, id, archiveId: archive.id, status: 'pending', progress: [], revision: 1 });
      }
      return visit;
    }, signal);
  }

  updateTask(
    context: { projectId: string; sessionId: string; turnId: number; toolCallId: string },
    roundId: string, taskId: string, input: TaskInput, signal: AbortSignal,
  ): Promise<Visit> {
    const { expectedRevision, status, progress } = updateAdvisorTaskSchema.parse(input);
    return this.transaction(context.projectId, roundId, visit => {
      const task = visit?.tasks.find(item => item.id === taskId);
      if (!visit || !task) throw new AdvisorRecordError('missing', 'Follow-up task not found.');
      if (task.revision === expectedRevision + 1 && task.status === status && task.progress.at(-1)?.text === progress) return visit;
      if (task.revision !== expectedRevision) throw new AdvisorRecordError('conflict', 'Follow-up task has changed. Reload before editing.');
      task.status = status;
      task.revision += 1;
      task.progress.push({
        text: progress, at: new Date().toISOString(),
        source: { sessionId: context.sessionId, turnId: context.turnId, toolCallId: context.toolCallId },
      });
      return visit;
    }, signal);
  }

  private async copyAttachment(projectId: string, evidenceId: string, fileId: string) {
    const limit = 10 * 1024 * 1024;
    let file: Awaited<ReturnType<IFileService['get']>>;
    try {
      file = await this.files.get(fileId);
    } catch {
      throw new AdvisorRecordError('missing', 'The uploaded file is unavailable. Upload it again before saving.');
    }
    const { name, media_type: mediaType, size } = file.meta;
    if (size > limit) throw new AdvisorRecordError('invalid', 'The attachment exceeds the 10 MiB limit.');
    const chunks: Buffer[] = [];
    let bytesRead = 0;
    for await (const chunk of file.stream() as AsyncIterable<Uint8Array>) {
      bytesRead += chunk.byteLength;
      if (bytesRead > limit) throw new AdvisorRecordError('invalid', 'The attachment exceeds the 10 MiB limit.');
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    const metadata = { name, mediaType, size: bytes.length };
    let attachment: z.infer<typeof attachmentSchema> = { ...metadata, status: 'unreadable' };
    if (mediaType.startsWith('text/') || /\.(txt|md|csv|tsv)$/i.test(name)) {
      try {
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (decoded.trim() && decoded.length <= 50_000 && !decoded.includes('\0')) {
          attachment = { ...metadata, status: 'readable', extractedText: decoded };
        }
      } catch {
        return this.storeAttachment(projectId, evidenceId, bytes, attachment);
      }
    }
    return this.storeAttachment(projectId, evidenceId, bytes, attachment);
  }

  private async storeAttachment(
    projectId: string, evidenceId: string, bytes: Uint8Array, attachment: z.infer<typeof attachmentSchema>,
  ) {
    await this.storage.write(scopeOf(projectId), `attachment-${evidenceId}`, bytes, { atomic: true });
    return attachment;
  }

  private async transaction(
    projectId: string, roundId: string, mutate: (visit: Visit | undefined) => Visit, signal?: AbortSignal,
  ): Promise<Visit> {
    signal?.throwIfAborted();
    await this.customers.requireAdvisorProject(projectId);
    const scope = scopeOf(projectId);
    const key = keyOf(roundId);
    const path = this.storage.pathFor(scope, key);
    if (path) await mkdir(dirname(path), { recursive: true });
    const release = path ? await lockfile.lock(path, {
      realpath: false, retries: { retries: 15, minTimeout: 25, maxTimeout: 150 },
    }) : undefined;
    try {
      signal?.throwIfAborted();
      const raw = await this.documents.get<unknown>(scope, key);
      const current = raw === undefined ? undefined : advisorVisitSchema.parse(raw);
      const next = advisorVisitSchema.parse(mutate(current));
      if (JSON.stringify(raw) !== JSON.stringify(next)) await this.documents.set(scope, key, next, signal);
      return next;
    } finally {
      if (release) await release();
    }
  }
}

registerScopedService(LifecycleScope.App, IAdvisorRecords, AdvisorRecords, ScopeActivation.OnDemand, 'advisorWorkbench');
