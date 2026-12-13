import { dealSelection } from '../../src/renderer/securities/dealMaterials';
import { describe, expect, it } from 'vitest';
import type { ChatTurn } from '@moonshot-ai/app-core/client/types';
import { serializeQuote } from '@moonshot-ai/app-composer/model';
import { commonRange, compareMarket, marketEvidence, type MarketStock } from '../../src/renderer/securities/market';
import { accountSample, checkAmounts, followupMaterial, prompts, reconcile, reportSample, forecastSample, roleInstructions } from '../../src/renderer/securities/roleTasks';
import { completedTask, reportReviewReadiness, citedSources, replyDrafts, createRealReplyDraft, formatMaterialQuote, realReplyCandidate } from '../../src/renderer/securities/real-session';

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

describe('岗位任务与证据', () => {
  it('七项任务分别关联独立产物，缺主稿不执行核查', () => {
    const titles = { missing: '项目补件清单', crosscheck: '跨文件差异清单', roadshow: '路演资料清单', morning: '晨会简报', review: '研报核查清单', account: '账户沟通稿', followup: '今日客户跟进' };
    for (const [id, prompt] of Object.entries(prompts)) {
      const title = titles[id as keyof typeof titles];
      expect(roleInstructions(id, '')).toContain(title);
      expect(completedTask(prompt + ' 请简短', '# ' + title)).toBe(title);
      expect(completedTask(prompt, '请先提供资料')).toBeUndefined();
    }
    expect(roleInstructions('industry', '')).toBeUndefined();
    expect(reportReviewReadiness({ text: prompts.review })).toBe('missing');
    expect(reportReviewReadiness({ text: prompts.review, hasFile: true })).toBe('confirm-file');
  });

  it('无本地材料目录时按发送版本复原，正文只引用财报时不列预测', () => {
    const items = [reportSample, forecastSample, accountSample('王女士', 'missing')];
    const turn = assistant({ role: 'user', text: items.map(item => serializeQuote(formatMaterialQuote(item))).join(' ') });
    const sentSources = marketEvidence([turn], 'kimi-session-1', []).get(turn.id);
    expect(sentSources).toMatchObject(items.map(({ name, version, content, provenance }) => ({ name, version, content, provenance })));
    expect(marketEvidence([turn], 'other', []).size).toBe(0);
    expect(citedSources({ sessionId: 'kimi-session-1', turnId: 'reply', text: '增长 20% [财报]，无预测可比', sentSources })).toEqual([reportSample]);
  });

  it('跟进按逾期优先排序，单客筛掉其他客户和未来记录', () => {
    const people = ['李先生', '王女士', '陈女士'].map((name, i) => ({
      name, due: ['今日', '逾期', '明日'][i] ?? '未定', reason: '约定', last: '未记录', todo: '核账',
    }));
    const content = followupMaterial(people)?.content ?? '';
    expect(content).toMatch(/王女士[\s\S]*李先生/);
    expect(content).not.toContain('陈女士');
    expect(followupMaterial(people, '李先生')?.content).not.toContain('王女士');
    expect(followupMaterial(people, '陈女士')).toBeUndefined();
  });

  it('按分核算资金进出与损益，缺流水或差额未平不输出收益', () => {
    expect(reconcile(500000, 476500, [-20000], [-6000, 2500])).toEqual({
      change: -23500, net: -20000, residual: 0, investment: -3500, status: '已核对',
    });
    expect(reconcile(2.31, 2.33, [0.01], [0.01]).investment).toBe(0.01);
    expect(reconcile(500000, 476500, null, [-3500]).investment).toBeUndefined();
    const gap = reconcile(500000, 476500, [-20000], [-4000]);
    expect(gap.residual).toBe(500);
    expect(gap.investment).toBeUndefined();
    expect(accountSample('王女士', 'unbalanced').content).toContain('待核实 · 对账差额 500 元');
  });

  it('账户改稿复核方向、金额、缺依据，原始核算单保持不变', () => {
    const source = accountSample('王女士', 'complete');
    const text = '账户总额减少 23,500 元，净转出 2 万元，投资相关净减少 3,500 元。';
    expect(checkAmounts(text, source)).toEqual([]);
    expect(checkAmounts(text.replace('净减少', '净增加'), source)).toHaveLength(1);
    expect(checkAmounts(text.replace('3,500 元。', '3,800 元。'), source)).toHaveLength(1);
    expect(checkAmounts(text, accountSample('王女士', 'missing'))).toHaveLength(2);
    expect(source.content).toContain('投资相关净减少 3,500 元');
  });
});

describe('投行和路演选材', () => {
  it.each([
    ['missing', '应交目录', ['收件台账']],
    ['crosscheck', '口径说明', ['合同原文', '结算报表']],
    ['roadshow', '发布与分发记录', ['路演安排', '先进制造行业周报', '新能源产业链跟踪', '重点公司内部调研笔记']],
  ] as const)('%s 只带入选定版本，重新打开后按消息保留证据', (task, proof, core) => {
    const full = dealSelection(task, true);
    const partial = dealSelection(task, false);
    expect(full.map(item => item.name)).toEqual([...core, proof]);
    expect(partial.map(item => item.name)).toEqual(core);
    expect(partial.every(item => item.provenance === 'demo')).toBe(true);
    const turns = [full, partial].map((items, i) => assistant({
      id: String(i), role: 'user', text: prompts[task] + items.map(item => serializeQuote(formatMaterialQuote(item))).join(' '),
    }));
    const restored = marketEvidence(turns, 'kimi-session-1', []);
    expect(restored.get('0')).toEqual(full);
    expect(restored.get('1')).toEqual(partial);
    const first = partial[0]!;
    expect(citedSources({ sessionId: 'kimi-session-1', turnId: 'reply', text: '[' + first.name + ']', sentSources: restored.get('0') })).toEqual([first]);
  });

  it('未带依据的样本不暗含目录、税额口径或分发结论', () => {
    expect(dealSelection('missing', false)[0]?.content).not.toMatch(/应交|缺少|合同 09/);
    expect(dealSelection('crosscheck', false)[1]?.content).not.toContain('含税');
    for (const material of dealSelection('roadshow', false)) expect(material.content).not.toMatch(/允许使用|可分发|已发布/);
  });
});
