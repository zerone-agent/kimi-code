import type { HostedEvent } from './api';

export interface HostedTextMessage {
  id: string;
  role: 'user' | 'assistant' | 'status';
  text: string;
  createdAt?: string;
}

interface HostedToolCall {
  id: string;
  role: 'call';
  name?: string;
  result?: { text: string; isError: boolean };
}

interface HostedThought {
  id: string;
  role: 'thinking';
  text: string;
  durationMs?: number;
}

export interface HostedThinkingGroup {
  id: string;
  role: 'thinking';
  items: Array<HostedThought | HostedToolCall>;
  streaming?: { startedAt?: string };
}

export type HostedMessage = HostedTextMessage | HostedThinkingGroup;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function contentText(value: unknown, kind: 'text' | 'thinking' = 'text'): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.map((part) => {
    const item = record(part);
    return item?.['type'] === kind && typeof item[kind] === 'string' ? item[kind] : '';
  }).filter(Boolean).join('\n');
}

export function messagesFromHostedEvents(events: HostedEvent[], streaming?: { hasThinkingText: boolean }): HostedMessage[] {
  const messages: HostedMessage[] = [];
  const thinkingStarts = new Map<string | undefined, number>();
  const toolCalls = new Map<string, HostedToolCall>();
  let thinkingGroup: HostedThinkingGroup | undefined;
  let thinkingStart: HostedEvent | undefined;

  function groupFor(eventId: string): HostedThinkingGroup {
    if (!thinkingGroup) {
      thinkingGroup = { id: `thinking-${eventId}`, role: 'thinking', items: [] };
      messages.push(thinkingGroup);
    }
    return thinkingGroup;
  }

  function toolCall(eventId: string, callId: unknown): HostedToolCall {
    const known = typeof callId === 'string' && callId ? toolCalls.get(callId) : undefined;
    if (known) return known;
    const call: HostedToolCall = { id: eventId, role: 'call' };
    groupFor(eventId).items.push(call);
    if (typeof callId === 'string' && callId) toolCalls.set(callId, call);
    return call;
  }

  for (const event of events) {
    const data = event.data;
    if (event.type === 'agent.thinking_started') {
      thinkingStarts.set(event.session_thread_id, Date.parse(event.processed_at ?? ''));
      thinkingStart = event;
      groupFor(event.id);
    } else if (event.type === 'agent.thinking') {
      const start = thinkingStarts.get(event.session_thread_id);
      const duration = start === undefined ? NaN : Date.parse(event.processed_at ?? '') - start;
      const text = contentText(data?.['content'], 'thinking');
      if (text) {
        groupFor(event.id).items.push({ id: event.id, role: 'thinking', text, ...(duration >= 0 ? { durationMs: duration } : {}) });
      }
      thinkingStarts.delete(event.session_thread_id);
      thinkingStart = undefined;
    } else if (event.type === 'agent.message_started') {
      thinkingStart = undefined;
    } else if (event.type === 'user.message' || event.type === 'agent.message') {
      if (event.type === 'user.message') {
        thinkingStarts.clear();
        thinkingGroup = undefined;
      } else thinkingStarts.delete(event.session_thread_id);
      thinkingStart = undefined;
      const text = contentText(data?.['content']);
      if (text) {
        messages.push({
          id: event.id, role: event.type === 'user.message' ? 'user' : 'assistant', text,
          ...(event.processed_at ? { createdAt: event.processed_at } : {}),
        });
      }
    } else if (event.type === 'agent.tool_use') {
      const tool = record(data?.['tool_use']);
      const call = toolCall(event.id, tool?.['id']);
      if (typeof tool?.['name'] === 'string') call.name = tool['name'];
    } else if (event.type === 'agent.tool_result') {
      const result = record(data?.['tool_result']);
      if (!result) continue;
      const structured = Array.isArray(result['structured_content']) ? result['structured_content'] : [];
      const content = structured.length ? structured : result['content'];
      const text = Array.isArray(content) ? content.map((part) => {
        const item = record(part);
        if (item?.['type'] === 'text' && typeof item['text'] === 'string') return item['text'];
        if (item?.['type'] === 'artifact' && typeof item['name'] === 'string') return item['name'];
        if (item?.['type'] === 'file' && typeof item['path'] === 'string') return item['path'];
        return '';
      }).filter(Boolean).join('\n') : '';
      toolCall(event.id, result['tool_use_id']).result = { text, isError: result['is_error'] === true };
    } else if (event.type === 'session.error') {
      thinkingStarts.clear();
      thinkingGroup = undefined;
      thinkingStart = undefined;
      const text = typeof data?.['message'] === 'string' ? data['message'] : 'KHA task failed';
      messages.push({ id: event.id, role: 'status', text });
    } else if (event.type === 'session.status' && (data?.['status'] === 'idle' || data?.['status'] === 'terminated')) {
      thinkingStarts.clear();
      thinkingGroup = undefined;
      thinkingStart = undefined;
    }
  }
  if (streaming && (thinkingGroup || thinkingStart || streaming.hasThinkingText)) {
    const startedAt = thinkingStart?.processed_at;
    groupFor(events.at(-1)?.id ?? 'stream').streaming = startedAt ? { startedAt } : {};
  }
  return messages.filter((message) => message.role !== 'thinking' || message.items.length || message.streaming);
}

export function parseSseFrame(frame: string): { cursor?: string; event?: HostedEvent; error?: string } {
  let cursor: string | undefined;
  let type: string | undefined;
  const data: string[] = [];
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('id:')) cursor = line.slice(3).trimStart();
    else if (line.startsWith('event:')) type = line.slice(6).trimStart();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (type === 'control') return { cursor };
  if (type === 'error') {
    try {
      const parsed = JSON.parse(data.join('\n')) as { error?: { message?: string } };
      return { cursor, error: parsed.error?.message ?? 'KHA stream failed' };
    } catch {
      return { cursor, error: 'KHA stream failed' };
    }
  }
  if (!data.length) return { cursor };
  try {
    const event = JSON.parse(data.join('\n')) as HostedEvent;
    return event && typeof event.id === 'string' && typeof event.type === 'string' ? { cursor, event } : { cursor };
  } catch {
    return { cursor };
  }
}
