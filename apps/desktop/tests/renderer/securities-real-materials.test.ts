import { describe, expect, it } from 'vitest';
import type { ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';
import type { Material } from '../../src/renderer/securities/state';
import { formatMaterialQuote, materialsInComposer } from '../../src/renderer/securities/real-session';

const announcement: Material = { id: 'announcement', name: '公司公告', version: 'v1', kind: '公告', provenance: 'demo', content: '公告正文' };
const report: Material = { id: 'report', name: '用户报告', version: 'v2', kind: '文件', provenance: 'user', content: '报告正文' };
function snapshot(materials: Material[]): ComposerDocumentSnapshot {
  return { version: 1, doc: { type: 'doc', content: [{ type: 'paragraph', content: materials.map((item) => ({ type: 'quote', attrs: formatMaterialQuote(item) })) }] }, attachments: [], attachmentOrder: [] };
}

describe('输入框资料引用', () => {
  it('只显示当前快照仍存在的资料，并保留选择顺序', () => {
    expect(materialsInComposer(snapshot([report, announcement]), [announcement, report])).toEqual([report, announcement]);
    expect(materialsInComposer(snapshot([report]), [announcement, report])).toEqual([report]);
    expect(materialsInComposer(snapshot([]), [announcement, report])).toEqual([]);
  });
  it('同名同版本但正文不同的引用不会误认成已选材料', () => {
    const other = { ...announcement, content: '另一份正文' };
    expect(materialsInComposer(snapshot([other]), [announcement])).toEqual([]);
  });
});
