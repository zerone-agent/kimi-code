import { describe, expect, it } from 'vitest';
import { messagesFromHostedEvents, parseSseFrame } from '../../src/renderer/hostedChat/events';

describe('Hosted Chat event projection', () => {
  it('shows confirmed messages and tool calls while leaving stream cursors separate from event IDs', () => {
    const frame = parseSseFrame('id: cursor_example\nevent: agent.message\ndata: {"id":"sevt_example","type":"agent.message","data":{"content":[{"type":"text","text":"Done"}]}}');
    expect(frame.cursor).toBe('cursor_example');
    expect(frame.event?.id).toBe('sevt_example');
    expect(messagesFromHostedEvents([
      { id: 'sevt_user', type: 'user.message', data: { content: [{ type: 'text', text: 'Analyze' }] } },
      { id: 'sevt_tool', type: 'agent.tool_use', data: { tool_use: { id: 'tool_search', name: 'search' } } },
      { id: 'sevt_result', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'tool_search', structured_content: [{ type: 'artifact', name: 'report.md' }], content: [{ type: 'text', text: 'internal result' }], is_error: false } } },
      frame.event!,
    ])).toEqual([
      { id: 'sevt_user', role: 'user', text: 'Analyze' },
      { id: 'thinking-sevt_tool', role: 'thinking', items: [
        { id: 'sevt_tool', role: 'call', name: 'search', result: { text: 'report.md', isError: false } },
      ] },
      { id: 'sevt_example', role: 'assistant', text: 'Done' },
    ]);
  });

  it('matches tool results by call ID while leaving errors and the next turn separate', () => {
    expect(messagesFromHostedEvents([
      { id: 'call_a', type: 'agent.tool_use', data: { tool_use: { id: 'tool_a', name: 'read' } } },
      { id: 'call_b', type: 'agent.tool_use', data: { tool_use: { id: 'tool_b', name: 'glob' } } },
      { id: 'result_b', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'tool_b', content: [{ type: 'text', text: 'No matching files' }] } } },
      { id: 'error', type: 'session.error', data: { message: 'The model is rate limited.' } },
      { id: 'result_a', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'tool_a', is_error: true, content: [{ type: 'text', text: 'File unavailable' }] } } },
      { id: 'next', type: 'user.message', data: { content: 'Try a different file' } },
      { id: 'legacy_result', type: 'agent.tool_result', data: { tool_result: { content: [{ type: 'text', text: 'Notes' }] } } },
    ])).toEqual([
      { id: 'thinking-call_a', role: 'thinking', items: [
        { id: 'call_a', role: 'call', name: 'read', result: { text: 'File unavailable', isError: true } },
        { id: 'call_b', role: 'call', name: 'glob', result: { text: 'No matching files', isError: false } },
      ] },
      { id: 'error', role: 'status', text: 'The model is rate limited.' },
      { id: 'next', role: 'user', text: 'Try a different file' },
      { id: 'thinking-legacy_result', role: 'thinking', items: [
        { id: 'legacy_result', role: 'call', result: { text: 'Notes', isError: false } },
      ] },
    ]);
  });

  it('keeps thinking across replies in the same turn and starts a group for the next turn', () => {
    const time = '2026-01-01T00:00:04Z';
    expect(messagesFromHostedEvents([
      { id: 'start_main', type: 'agent.thinking_started', session_thread_id: 'main', processed_at: '2026-01-01T00:00:01Z' },
      { id: 'start_sub', type: 'agent.thinking_started', session_thread_id: 'sub', processed_at: '2026-01-01T00:00:03Z' },
      { id: 'thought', type: 'agent.thinking', session_thread_id: 'main', processed_at: time, data: { content: [{ type: 'thinking', thinking: 'Check the source' }] } },
      { id: 'answer', type: 'agent.message', session_thread_id: 'main', processed_at: time, data: { content: [{ type: 'text', text: 'Done' }] } },
      { id: 'legacy_thought', type: 'agent.thinking', session_thread_id: 'legacy', processed_at: time, data: { content: [{ type: 'thinking', thinking: 'No start timestamp' }] } },
      { id: 'next', type: 'user.message', data: { content: 'Continue' } },
      { id: 'next_thought', type: 'agent.thinking', data: { content: [{ type: 'thinking', thinking: 'Check the rest' }] } },
    ])).toEqual([
      { id: 'thinking-start_main', role: 'thinking', items: [
        { id: 'thought', role: 'thinking', text: 'Check the source', durationMs: 3000 },
        { id: 'legacy_thought', role: 'thinking', text: 'No start timestamp' },
      ] },
      { id: 'answer', role: 'assistant', text: 'Done', createdAt: time },
      { id: 'next', role: 'user', text: 'Continue' },
      { id: 'thinking-next_thought', role: 'thinking', items: [
        { id: 'next_thought', role: 'thinking', text: 'Check the rest' },
      ] },
    ]);
  });
});
