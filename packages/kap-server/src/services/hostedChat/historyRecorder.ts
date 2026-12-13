import { setTimeout as delay } from 'node:timers/promises';
import { createParser, type EventSourceMessage } from 'eventsource-parser';
import {
  fetchHistory, historyEntry, hostedEvent, isActive, ownedSession, sessionStatus,
  type HostedChatHistoryCache, type HostedEvent, type HostedHistory, type HostedHistoryEntry,
} from './historyCache';
import { KhaClient, KhaRequestError } from './khaClient';

interface Recording {
  controller: AbortController;
  done: Promise<void>;
  restart: boolean;
}

interface RecordedEvent {
  cursor?: string;
  event: HostedEvent;
}

function snapshotOf(entry: HostedHistoryEntry | undefined): HostedHistory | undefined {
  return entry && ('before' in entry ? entry.snapshot : entry);
}

function needsRecording(entry: HostedHistoryEntry): boolean {
  return 'before' in entry || isActive(entry.session);
}

function eventIds(items: unknown[]): Set<string> {
  return new Set(items.flatMap((item) => {
    const id: unknown = item && typeof item === 'object' && 'id' in item ? item.id : undefined;
    return typeof id === 'string' ? [id] : [];
  }));
}

async function* readBatches(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<RecordedEvent[]> {
  const reader = body.getReader();
  const cancel = (): void => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder();
  let messages: EventSourceMessage[] = [];
  const parser = createParser({ onEvent: (message) => { messages.push(message); } });
  try {
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      parser.feed(decoder.decode(chunk.value, { stream: true }));
      const batch: RecordedEvent[] = [];
      let error: Error | undefined;
      for (const message of messages) {
        if (message.event === 'control') continue;
        if (message.event === 'error') {
          error = /cursor/i.test(message.data)
            ? new KhaRequestError(400, 'KHA history stream cursor was rejected')
            : new Error('KHA history stream returned an error');
          break;
        }
        const event = hostedEvent.parse(JSON.parse(message.data));
        if (event.type !== 'agent.delta') batch.push({ event, ...(message.id ? { cursor: message.id } : {}) });
      }
      messages = [];
      if (batch.length) yield batch;
      if (error) throw error;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export class HostedChatHistoryRecorder {
  private readonly recordings = new Map<string, Recording>();
  private key: string | undefined;
  private closed = false;

  constructor(
    private readonly cache: HostedChatHistoryCache,
    private readonly reportError: (cause: unknown) => void,
  ) {}

  useKey(key: string | undefined): void {
    if (this.key === key) return;
    this.key = key;
    for (const recording of this.recordings.values()) recording.controller.abort();
  }

  async recover(key: string | undefined): Promise<void> {
    this.useKey(key);
    if (!key) return;
    const ids = await this.cache.activeSessions(key);
    const client = new KhaClient(key);
    for (const id of ids) this.start(key, client, id);
  }

  async close(): Promise<void> {
    this.closed = true;
    const recordings = [...this.recordings.values()];
    for (const recording of recordings) recording.controller.abort();
    await Promise.all(recordings.map(({ done }) => done));
  }

  start(key: string, client: KhaClient, id: string, restart = false): void {
    if (this.closed || this.key !== key) return;
    const path = this.cache.path(key, id);
    const existing = this.recordings.get(path);
    if (existing) {
      existing.restart ||= restart || existing.controller.signal.aborted;
      return;
    }
    const controller = new AbortController();
    const recording: Recording = {
      controller,
      restart: false,
      done: this.record(key, client, id, controller.signal).catch(this.reportError).finally(() => {
        this.recordings.delete(path);
        if (recording.restart) this.start(key, client, id);
      }),
    };
    this.recordings.set(path, recording);
  }

  async history(key: string, client: KhaClient, id: string, refresh: boolean): Promise<HostedHistory> {
    const path = this.cache.path(key, id);
    const entry = await this.cache.access(path, async () => {
      const previous = await this.cache.read(path, historyEntry);
      if (!refresh && previous && snapshotOf(previous)) return previous;
      const current = await this.reload(key, client, id, previous);
      await this.save(key, id, current).catch(this.reportError);
      return current;
    });
    if (needsRecording(entry)) this.start(key, client, id);
    const snapshot = snapshotOf(entry);
    if (!snapshot) throw new Error('Hosted Chat history is unavailable');
    return 'before' in entry && entry.submitted ? { ...snapshot, session: { ...snapshot.session, status: 'running' } } : snapshot;
  }

  private async reload(key: string, client: KhaClient, id: string, previous?: HostedHistoryEntry, signal?: AbortSignal): Promise<HostedHistoryEntry> {
    try {
      const session = await ownedSession(client, id, signal);
      const snapshot = await fetchHistory(client, session, signal);
      if (!previous || !('before' in previous) || session.status !== 'idle') return snapshot;
      const caughtUp = previous.before !== session.updated_at && (!previous.previous_cursor || previous.previous_cursor !== snapshot.stream_cursor);
      return caughtUp ? snapshot : { ...previous, snapshot };
    } catch (cause) {
      if (cause instanceof KhaRequestError && [401, 403, 404].includes(cause.status)) {
        await this.cache.remove(this.cache.path(key, id));
        await this.cache.setActive(key, id, false);
      }
      throw cause;
    }
  }

  private async save(key: string, id: string, entry: HostedHistoryEntry): Promise<void> {
    const active = needsRecording(entry);
    if (active) await this.cache.setActive(key, id, true);
    await this.cache.write(this.cache.path(key, id), entry);
    if (!active) await this.cache.setActive(key, id, false);
  }

  private async record(key: string, client: KhaClient, id: string, signal: AbortSignal): Promise<void> {
    const path = this.cache.path(key, id);
    let refresh = false;
    let retry = 500;
    while (!signal.aborted) {
      try {
        const entry = await this.cache.access(path, async () => {
          signal.throwIfAborted();
          const saved = await this.cache.read(path, historyEntry);
          if (!refresh && saved && snapshotOf(saved)) return saved;
          const current = await this.reload(key, client, id, saved, signal);
          await this.save(key, id, current);
          return current;
        });
        refresh = false;
        if (!needsRecording(entry)) {
          await this.cache.access(path, async () => {
            const current = await this.cache.read(path, historyEntry);
            if (current && !needsRecording(current)) await this.cache.setActive(key, id, false);
          });
          return;
        }
        await this.follow(key, client, id, snapshotOf(entry)?.stream_cursor, signal);
        retry = 500;
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof KhaRequestError && [401, 403, 404].includes(cause.status)) {
          await this.cache.access(path, async () => {
            if (signal.aborted) return;
            await this.cache.remove(path);
            await this.cache.setActive(key, id, false);
          });
          return;
        }
        refresh = cause instanceof KhaRequestError && [400, 410, 422].includes(cause.status);
        this.reportError(cause);
        await delay(retry, undefined, { signal }).catch(() => undefined);
        retry = Math.min(retry * 2, 10000);
      }
    }
  }

  private async follow(key: string, client: KhaClient, id: string, startCursor: string | undefined, signal: AbortSignal): Promise<void> {
    const query = new URLSearchParams({ cursor: startCursor ?? '0' });
    const response = await client.request(`/v1/sessions/${id}/events/stream?${query.toString()}`, { headers: { Accept: 'text/event-stream' }, signal });
    if (!response.body) throw new Error('KHA history stream has no body');
    let cursor = startCursor;
    const path = this.cache.path(key, id);
    for await (const batch of readBatches(response.body, signal)) {
      const saved = await this.cache.access(path, async () => {
        if (signal.aborted) return;
        const entry = await this.cache.read(path, historyEntry);
        const snapshot = snapshotOf(entry);
        if (!entry || !snapshot || !needsRecording(entry) || snapshot.session.id !== id || snapshot.stream_cursor !== cursor) return;
        const next = this.append(entry, snapshot, batch);
        await this.cache.write(path, next);
        if (!needsRecording(next)) await this.cache.setActive(key, id, false);
        return next;
      });
      if (!saved || !needsRecording(saved)) return;
      cursor = snapshotOf(saved)?.stream_cursor;
    }
    if (!signal.aborted) throw new Error('KHA history stream disconnected');
  }

  private append(entry: HostedHistoryEntry, snapshot: HostedHistory, batch: RecordedEvent[]): HostedHistoryEntry {
    const known = eventIds(snapshot.items);
    let awaiting = 'before' in entry ? entry : undefined;
    for (const { event, cursor } of batch) {
      if (cursor) snapshot.stream_cursor = cursor;
      if (known.has(event.id)) continue;
      known.add(event.id);
      snapshot.items.push(event);
      const status = event.type === 'session.status' ? sessionStatus.safeParse(event.data?.['status']) : undefined;
      if (awaiting && (event.type === 'user.message' || (status?.success && status.data !== 'idle'))) {
        awaiting = undefined;
        snapshot.session = { ...snapshot.session, status: 'running' };
      }
      if (!awaiting && status?.success) snapshot.session = { ...snapshot.session, status: status.data };
      if (event.processed_at && Date.parse(event.processed_at) > Date.parse(snapshot.session.updated_at)) {
        snapshot.session = { ...snapshot.session, updated_at: event.processed_at };
      }
    }
    return awaiting ? { ...awaiting, snapshot } : snapshot;
  }
}
