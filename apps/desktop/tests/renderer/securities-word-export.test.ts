import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createWorkbenchDocx, workbenchDocxFilename } from '../../src/renderer/securities/word-export';

describe('工作台 Word 导出', () => {
  it('保留当前正文、待补证数量和出处版本', () => {
    const bytes = createWorkbenchDocx({
      title: '晨会 <简报>',
      content: '第一行 待补证\n第二行 & 待补证',
      sources: [{ name: '示例公告', version: 'v2 · 2026-12-10', provenance: 'demo' }],
    });
    const files = unzipSync(bytes);
    expect(files['[Content_Types].xml']).toBeDefined();
    expect(files['_rels/.rels']).toBeDefined();
    const document = strFromU8(files['word/document.xml']!);
    expect(document).toContain('晨会 &lt;简报&gt;');
    expect(document).toContain('待补证：2 项');
    expect(document).toContain('第一行 待补证');
    expect(document).toContain('第二行 &amp; 待补证');
    expect(document).toContain('示例公告 · v2 · 2026-12-10 · 演示资料');
  });
  it('安全处理文档名称和空出处', () => {
    expect(workbenchDocxFilename('资料/研究:报告')).toBe('资料_研究_报告.docx');
    expect(workbenchDocxFilename('  ')).toBe('工作台稿件.docx');
    const document = strFromU8(unzipSync(createWorkbenchDocx({ title: '稿件', content: '正文', sources: [] }))['word/document.xml']!);
    expect(document).not.toContain('待补证：');
    expect(document).not.toContain('已记录出处');
  });
});
