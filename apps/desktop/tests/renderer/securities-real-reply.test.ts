import { describe, expect, it } from 'vitest';
import type { ChatTurn } from '@moonshot-ai/app-core/client/types';
import { realReplyCandidate } from '../../src/renderer/securities/real-session';

const assistant = (changes: Partial<ChatTurn> = {}): ChatTurn => ({
  id: 'assistant-1', sessionId: 'kimi-session-1', role: 'assistant', no: 1,
  text: '中间说明\n最终回复',
  blocks: [
    { kind: 'text', text: '中间说明' },
    { kind: 'thinking', thinking: '内部过程' },
    { kind: 'text', text: '最终回复', final: true },
  ],
  daemonTurnState: 'completed',
  ...changes,
});

describe('真实回复作为稿件的候选', () => {
  it('保留最终可见正文和真实会话及消息标识，不把中间过程当正文', () => {
    expect(realReplyCandidate(assistant(), 'kimi-session-1', false)).toEqual({
      turnId: 'assistant-1', sessionId: 'kimi-session-1', text: '最终回复',
    });
  });

  it('排除尚在生成、失败、空回复、用户消息和其他会话的消息', () => {
    expect(realReplyCandidate(assistant({ daemonTurnState: 'running' }), 'kimi-session-1', false)).toBeNull();
    expect(realReplyCandidate(assistant({ daemonTurnState: 'failed' }), 'kimi-session-1', false)).toBeNull();
    expect(realReplyCandidate(assistant({ blocks: [{ kind: 'text', text: '半段', streaming: true }] }), 'kimi-session-1', false)).toBeNull();
    expect(realReplyCandidate(assistant(), 'kimi-session-1', true)).toBeNull();
    expect(realReplyCandidate(assistant({ text: '', blocks: [] }), 'kimi-session-1', false)).toBeNull();
    expect(realReplyCandidate(assistant({ role: 'user' }), 'kimi-session-1', false)).toBeNull();
    expect(realReplyCandidate(assistant(), 'other-session', false)).toBeNull();
  });
});
