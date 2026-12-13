import { describe, expect, it } from 'vitest';
import type { ChatTurn } from '@moonshot-ai/app-core/client/types';
import { serializeQuote } from '@moonshot-ai/app-composer/model';
import { commonRange, compareMarket, marketEvidence, type MarketStock } from '../../src/renderer/securities/market';
import { citedSources, replyDrafts, createRealReplyDraft, formatMaterialQuote, realReplyCandidate } from '../../src/renderer/securities/real-session';

import { makeSession, type Desk } from '../../src/renderer/securities/state';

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

function stock(name: string, code: string, closes: number[]): MarketStock {
  return {
    name, code, source: 'Tencent Finance', fetched: '2026-12-11T08:00:00Z',
    price: '', change: '', demo: false, time: '',
    bars: closes.map((close, i) => ({
      date: '2026-12-' + (10 + i), close, open: close, high: close, low: close, volume: 100,
    })),
  };
}

describe('工作台多股区间行情', () => {
  const first = stock('贵州茅台', '600519', [100, 105]);
  const second = stock('宁德时代', '300750', [200, 192]);
  const range = commonRange([first, second]);
  const result = compareMarket([first, second], range.start, range.end);

  it('只对齐共同交易日，拒绝重复证券、逆序及缺价', () => {
    expect(result.rows.map(row => row.change)).toEqual(['+5.00%', '-4.00%']);
    expect(compareMarket([first, first], range.start, range.end).rows).toHaveLength(0);
    expect(compareMarket([first, second], range.end, range.start).rows).toHaveLength(0);
    expect(compareMarket([first, second], range.start, '2026-12-12').rows).toHaveLength(0);
  });

  it('按真实用户消息恢复两项证据，未发送、别的会话和未引用的股票不混入稿件', () => {
    const materials = result.rows.map(row => row.material);
    const text = materials.map(item => serializeQuote(formatMaterialQuote(item))).join(' ');
    const turn = assistant({ role: 'user', id: 'question', text });
    expect(marketEvidence([turn], 'other', materials).size).toBe(0);
    expect(marketEvidence([], 'kimi-session-1', materials).size).toBe(0);
    const restored = marketEvidence([turn], 'kimi-session-1', []).get('question')!;
    expect(restored).toEqual(materials);
    const desk: Desk = { id: 'desk', name: '研究', role: 'research', heatmap: true, sessions: [], shared: [] };
    const session = makeSession(desk);
    session.kimiSessionId = 'kimi-session-1';
    const reply = { turnId: 'answer', sessionId: 'kimi-session-1', text: '晨会简报 [600519]', briefSources: restored };
    const draft = createRealReplyDraft(session, reply)!;
    expect(draft.sources).toEqual([materials[0]]);
    draft.content = '人工修改';
    expect(createRealReplyDraft(session, reply)?.content).toBe('人工修改');
    expect(session.drafts).toHaveLength(1);
  });
  it('同一会话两次分析保留原日期，三份输入仅显示两份明确引用', () => {
    const stocks = [stock('贵州茅台', '600519', [100, 105, 110]), stock('宁德时代', '300750', [200, 192, 185]), stock('招商银行', '600036', [42, 45, 44])];
    const questions = ['2026-12-11', '2026-12-12'].map(end => {
      const materials = compareMarket(stocks, '2026-12-10', end).rows.map(row => row.material);
      return assistant({ role: 'user', id: end, text: materials.map(item => serializeQuote(formatMaterialQuote(item))).join(' ') });
    });
    const restored = marketEvidence(questions, 'kimi-session-1', []);
    const desk: Desk = { id: 'desk', name: '研究', role: 'research', heatmap: true, sessions: [], shared: [] };
    const session = makeSession(desk);
    session.kimiSessionId = 'kimi-session-1';
    for (const question of questions) {
      const sentSources = restored.get(question.id)!;
      expect(sentSources).toHaveLength(3);
      const reply = { turnId: 'answer-' + question.id, sessionId: 'kimi-session-1', text: '晨会 [600519] 【300750】', sentSources, briefSources: sentSources };
      expect(citedSources(reply).map(item => item.security)).toEqual(['贵州茅台', '宁德时代']);
      expect(citedSources({ ...reply, text: '未标注来源' })).toHaveLength(0);
      expect(createRealReplyDraft(session, reply)?.sources).toHaveLength(2);
    }
    expect(session.drafts).toHaveLength(2);
    for (const question of questions) {
      const [draft] = replyDrafts(session, 'answer-' + question.id);
      expect(draft?.sources?.every(item => item.version.includes(question.id))).toBe(true);
    }
  });
});
