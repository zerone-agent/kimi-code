import { describe, expect, it, vi } from 'vitest';
vi.mock('@moonshot-ai/app-components', () => ({ turnVisibleFinalText: () => '' }));
import * as realSession from '../../src/renderer/securities/real-session';
import type { ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';

const prompt = '请检查研究报告中的数字、日期和出处。';
const snapshot = (nodes: { type: string; text?: string; attrs?: Record<string, unknown> }[]): ComposerDocumentSnapshot => ({
  version: 1, doc: { type: 'doc', content: [{ type: 'paragraph', content: nodes }] }, attachments: [], attachmentOrder: [],
});
const evaluate = (input: { text: string; snapshot?: ComposerDocumentSnapshot; reportSources?: string[]; hasFile?: boolean }) => {
  const guard = (realSession as unknown as { reportReviewReadiness?: (value: typeof input) => string }).reportReviewReadiness;
  expect(guard, '报告检查应先验证报告是否已提供').toBeTypeOf('function');
  return guard!(input);
};

describe('真实会话发送前检查报告', () => {
  it('报告检查没有正文、文件或报告引用时阻止发送', () => {
    expect(evaluate({ text: prompt, snapshot: snapshot([{ type: 'text', text: prompt }]) })).toBe('missing');
  });
  it('仅有公告引用时仍要求报告', () => {
    expect(evaluate({ text: prompt, snapshot: snapshot([{ type: 'text', text: prompt }, { type: 'quote', attrs: { text: '公告', source: '公告 · v1' } }]), reportSources: ['报告 · v1'] })).toBe('missing');
  });
  it('明确提供附件、粘贴正文或选中的报告时允许继续', () => {
    expect(evaluate({ text: prompt, hasFile: true })).toBe('confirm-file');
    expect(evaluate({ text: prompt, snapshot: snapshot([{ type: 'pasted_text', attrs: { text: '报告正文' } }]) })).toBe('ready');
    expect(evaluate({ text: prompt, snapshot: snapshot([{ type: 'quote', attrs: { text: '报告正文', source: '报告 · v1' } }]), reportSources: ['报告 · v1'] })).toBe('ready');
  });
  it('附加普通文字无法判断是否正文时要求确认', () => {
    expect(evaluate({ text: `${prompt}\n补充说明` })).toBe('confirm');
  });
  it('报告检查的预设技能不能作为报告正文', () => {
    const nodes = [{ type: 'pasted_text', attrs: { text: '技能 · 研究报告检查\n核对报告中的数字。' } }, { type: 'text', text: prompt }];
    expect(evaluate({ text: prompt, snapshot: snapshot(nodes) })).toBe('missing');
    expect(evaluate({ text: prompt, snapshot: snapshot(nodes), hasFile: true })).toBe('confirm-file');
    expect(evaluate({ text: prompt, snapshot: snapshot([...nodes, { type: 'pasted_text', attrs: { text: '实际报告正文' } }]) })).toBe('ready');
  });
  it('普通对话不触发报告校验', () => {
    expect(evaluate({ text: '请总结这份公告。' })).toBe('not-review');
  });
});
