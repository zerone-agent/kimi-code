import type { HostedEvent } from './api';

export interface HostedMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'status';
  text: string;
  source?: string;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.map((part) => {
    const item = record(part);
    return item?.['type'] === 'text' && typeof item['text'] === 'string' ? item['text'] : '';
  }).filter(Boolean).join('\n');
}

export function messagesFromHostedEvents(events: HostedEvent[]): HostedMessage[] {
  const messages: HostedMessage[] = [];
  for (const event of events) {
    const data = event.data;
    if (event.type === 'user.message' || event.type === 'agent.message') {
      const text = contentText(data?.['content']);
      if (text) messages.push({ id: event.id, role: event.type === 'user.message' ? 'user' : 'assistant', text });
    } else if (event.type === 'agent.tool_use') {
      const tool = record(data?.['tool_use']);
      const name = typeof tool?.['name'] === 'string' ? tool['name'] : 'Tool';
      messages.push({ id: event.id, role: 'tool', text: name });
    } else if (event.type === 'agent.tool_result') {
      const result = record(data?.['tool_result']);
      const structured = Array.isArray(result?.['structured_content']) ? result['structured_content'] : [];
      const content = structured.length ? structured : result?.['content'];
      const text = Array.isArray(content) ? content.map((part) => {
        const item = record(part);
        if (item?.['type'] === 'text' && typeof item['text'] === 'string') return item['text'];
        if (item?.['type'] === 'artifact' && typeof item['name'] === 'string') return item['name'];
        if (item?.['type'] === 'file' && typeof item['path'] === 'string') return item['path'];
        return '';
      }).filter(Boolean).join('\n') : '';
      if (text) messages.push({ id: event.id, role: 'tool', text });
    } else if (event.type === 'session.error') {
      const text = typeof data?.['message'] === 'string' ? data['message'] : 'KHA task failed';
      messages.push({ id: event.id, role: 'status', text });
    }
  }
  return messages;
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
