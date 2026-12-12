// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { activeSession, bindKimiSession, createDesk, securities } from '../../src/renderer/securities/state';
import { createRealReplyDraft } from '../../src/renderer/securities/real-session';

beforeEach(() => {
  localStorage.clear();
  securities.desks = [];
  securities.expanded = [];
  createDesk('research', '测试工作台');
  bindKimiSession(activeSession()!, 'kimi-1');
});

describe('真实回复创建本会话草稿', () => {
  it('保留回复原文和消息标识，不推断未核实的资料引用', () => {
    const session = activeSession()!;
    const draft = createRealReplyDraft(session, { turnId: 'turn-1', sessionId: 'kimi-1', text: '真实回复正文' });
    expect(draft).toMatchObject({ content: '真实回复正文', originMessageId: 'turn-1', originSessionId: session.id, sourceKind: 'model', sources: [] });
    expect(session.drafts).toContain(draft);
  });
  it('重复导入不覆盖已修改草稿，其他真实会话不能导入', () => {
    const session = activeSession()!;
    const candidate = { turnId: 'turn-2', sessionId: 'kimi-1', text: '原文' };
    const draft = createRealReplyDraft(session, candidate)!;
    draft.content = '人工修改';
    expect(createRealReplyDraft(session, candidate)).toBe(draft);
    expect(draft.content).toBe('人工修改');
    expect(createRealReplyDraft(session, { ...candidate, sessionId: 'kimi-2' })).toBeNull();
    expect(session.drafts).toHaveLength(1);
  });
});
