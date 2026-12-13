import { createHash } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z, type ZodType } from 'zod';
import { readPrivateFile, writePrivateFile } from '../auth/privateFiles';
import { KhaRequestError, type KhaClient } from './khaClient';

const sessionIdPattern = /^sesn_[a-zA-Z0-9_-]+$/;
export const sessionStatus = z.enum(['idle', 'running', 'stopping', 'terminated']);
const cachedSession = z.looseObject({
  id: z.string().regex(sessionIdPattern),
  title: z.string(), status: sessionStatus,
  agent_id: z.string(), environment_id: z.string(), updated_at: z.string(),
  metadata: z.looseObject({ kimi_code_chat: z.literal('1') }),
});
export const cachedSessions = z.array(cachedSession);
export const hostedEvent = z.looseObject({
  id: z.string(), type: z.string(), data: z.record(z.string(), z.unknown()).optional(), processed_at: z.string().optional(),
});
export const cachedHistory = z.object({ session: cachedSession, items: z.array(z.unknown()), stream_cursor: z.string().optional() });
export const pendingHistory = z.object({ before: z.string(), previous_cursor: z.string().optional(), snapshot: cachedHistory.optional(), submitted: z.literal(true).optional() });
export const historyEntry = z.union([cachedHistory, pendingHistory]);
export type HostedHistory = z.infer<typeof cachedHistory>;
export type HostedHistoryEntry = z.infer<typeof historyEntry>;
export type HostedEvent = z.infer<typeof hostedEvent>;
export type KhaSession = z.infer<typeof cachedSession>;

export function isActive(session: KhaSession): boolean {
  return session.status === 'running' || session.status === 'stopping';
}

export async function ownedSession(client: KhaClient, id: string, signal?: AbortSignal): Promise<KhaSession> {
  const session = await client.json<KhaSession>(`/v1/sessions/${encodeURIComponent(id)}`, signal ? { signal } : undefined);
  if (session.id !== id || session.metadata?.kimi_code_chat !== '1') throw new KhaRequestError(404, 'Chat not found');
  return session;
}

export async function fetchHistory(client: KhaClient, session: KhaSession, signal?: AbortSignal): Promise<HostedHistory> {
  const items: unknown[] = [];
  let pageToken: string | undefined;
  let streamCursor: string | undefined;
  do {
    const query = new URLSearchParams({ page_size: '100' });
    if (pageToken) query.set('page_token', pageToken);
    const page = await client.json<{ items: unknown[]; next_page_token?: string; stream_cursor?: string }>(
      `/v1/sessions/${encodeURIComponent(session.id)}/events?${query.toString()}`, signal ? { signal } : undefined,
    );
    items.push(...page.items);
    streamCursor = page.stream_cursor ?? streamCursor;
    pageToken = page.next_page_token;
  } while (pageToken);
  return { session, items, stream_cursor: streamCursor };
}

export class HostedChatHistoryCache {
  private readonly pending = new Map<string, Promise<void>>();

  constructor(private readonly directory: string) {}

  path(apiKey: string, entry: string): string {
    return join(this.scope(apiKey), `${entry}.json`);
  }

  private scope(apiKey: string): string {
    return join(this.directory, createHash('sha256').update(apiKey).digest('hex'));
  }

  async activeSessions(apiKey: string): Promise<string[]> {
    try {
      const entries = await readdir(join(this.scope(apiKey), 'active'), { withFileTypes: true });
      return entries.flatMap((entry) => {
        const id = entry.name.slice(0, -5);
        return entry.isFile() && entry.name.endsWith('.json') && sessionIdPattern.test(id) ? [id] : [];
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  async setActive(apiKey: string, id: string, active: boolean): Promise<void> {
    const path = this.path(apiKey, `active/${id}`);
    if (active) await this.write(path, {});
    else await this.remove(path);
  }

  async access<T>(path: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(path);
    const result = Promise.resolve(previous).then(operation);
    const settled = result.then(() => {}, () => {});
    this.pending.set(path, settled);
    try {
      return await result;
    } finally {
      if (this.pending.get(path) === settled) this.pending.delete(path);
    }
  }

  async read<T>(path: string, schema: ZodType<T>): Promise<T | undefined> {
    try {
      const parsed: unknown = JSON.parse((await readPrivateFile(path)).toString('utf8'));
      const result = schema.safeParse(parsed);
      return result.success ? result.data : undefined;
    } catch {
      return undefined;
    }
  }

  async write(path: string, data: unknown): Promise<void> {
    await writePrivateFile(path, JSON.stringify(data));
  }

  async remove(path: string): Promise<void> {
    await rm(path, { force: true });
  }
}
