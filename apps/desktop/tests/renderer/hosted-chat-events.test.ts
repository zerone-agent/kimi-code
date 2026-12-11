import { describe, expect, it } from 'vitest';
import { messagesFromHostedEvents, parseSseFrame } from '../../src/renderer/hostedChat/events';

describe('Hosted Chat event projection', () => {
  it('shows confirmed messages and tool calls while leaving stream cursors separate from event IDs', () => {
    const frame = parseSseFrame('id: cursor_example\nevent: agent.message\ndata: {"id":"sevt_example","type":"agent.message","data":{"content":[{"type":"text","text":"Done"}]}}');
    expect(frame.cursor).toBe('cursor_example');
    expect(frame.event?.id).toBe('sevt_example');
    expect(messagesFromHostedEvents([
      { id: 'sevt_user', type: 'user.message', data: { content: [{ type: 'text', text: 'Analyze' }] } },
      { id: 'sevt_tool', type: 'agent.tool_use', data: { tool_use: { name: 'search' } } },
      { id: 'sevt_result', type: 'agent.tool_result', data: { tool_result: { structured_content: [{ type: 'artifact', name: 'report.md' }], content: [{ type: 'text', text: 'internal result' }], is_error: false } } },
      frame.event!,
    ])).toEqual([
      { id: 'sevt_user', role: 'user', text: 'Analyze' },
      { id: 'sevt_tool', role: 'tool', text: 'search' },
      { id: 'sevt_result', role: 'tool', text: 'report.md' },
      { id: 'sevt_example', role: 'assistant', text: 'Done' },
    ]);
  });
});
