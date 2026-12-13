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

  it('导出可编辑的标题、表格、列表、强调、链接和引用，不把 Markdown 分隔符写入正文', () => {
    const content = [
      '# 晨会简报', '', '## 核查', '', '**重点** 和 *备注*  ', '[原文](https://example.org/a?x=1&y=2)', '',
      '| 证券 | 变动 |', '| --- | ---: |', '| **甲** | +2% [300750] |', '',
      '3. 第三项', '4. 第四项', '   - 细项', '', '> 待补证', '', '正文中的 2 * 3 和 A | B 保留。',
    ].join('\n');
    const files = unzipSync(createWorkbenchDocx({
      title: '晨会简报 · 甲', content,
      sources: [{ id: 'range-300750-2026-01-01', name: '甲', version: '行情记录', provenance: 'market' }],
    }));
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc.match(/晨会简报/g)).toHaveLength(1);
    expect(doc).toContain('w:val="Heading2"');
    expect(doc).toContain('<w:b/>');
    expect(doc).toContain('<w:i/>');
    expect(doc).toContain('<w:br/>');
    expect(doc).toContain('w:val="Quote"');
    expect(doc).toContain('<w:hyperlink r:id="link1"');
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).toContain('https://example.org/a?x=1&amp;y=2');
    expect(doc.match(/<w:tr>/g)).toHaveLength(2);
    expect(doc.match(/<w:tc>/g)).toHaveLength(4);
    expect(doc).toContain('<w:tblHeader/>');
    expect(doc).toContain('<w:jc w:val="right"/>');
    expect(doc).toContain('[300750] 甲 · 行情记录 · 市场行情');
    expect(doc.match(/<w:numPr>/g)).toHaveLength(3);
    const nums = strFromU8(files['word/numbering.xml']!);
    expect(nums).toContain('w:val="decimal"');
    expect(nums).toContain('w:val="bullet"');
    expect(nums).toContain('<w:start w:val="3"/>');
    expect(strFromU8(files['word/styles.xml']!)).toContain('w:styleId="Heading2"');
    expect(doc).not.toMatch(/## 核查|\*\*重点\*\*|\| ---|\[原文\]\(/);
    expect(doc).toContain('2 * 3 和 A | B');
  });

  it('保留代码块和手写特殊字符，不生成本地文件或脚本链接', () => {
    const files = unzipSync(createWorkbenchDocx({
      title: 'A & B', content: '[资料](file:///private/file)\n\n[示例](javascript:noop)\n\n~~~txt\n**原样**\nA < B\n~~~',
      sources: [],
    }));
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc).toContain('**原样**');
    expect(doc).toContain('A &lt; B');
    expect(doc).toContain('资料');
    expect(doc).toContain('示例');
    expect(strFromU8(files['word/_rels/document.xml.rels']!)).not.toContain('TargetMode="External"');
  });
});
