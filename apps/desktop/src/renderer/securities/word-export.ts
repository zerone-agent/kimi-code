import { parseMarkdownDocument } from '@moonshot-ai/app-markdown';
import { materialProvenanceLabel } from './real-session';
import type { Material } from './state';
import { packWord, xmlText, type ListFormat } from './word-parts';

type ExportSource = Pick<Material, 'name' | 'version' | 'provenance'> & Partial<Pick<Material, 'id'>>;
type MarkdownNode = ReturnType<typeof parseMarkdownDocument>[number];
type WordContext = { lists: ListFormat[]; links: string[] };

function isNode<K extends string>(node: MarkdownNode, kind: K): node is Extract<MarkdownNode, { type: K }> {
  return node.type === kind;
}

function run(value: string, properties = ''): string {
  if (!value) return '';
  const text = xmlText(value).split(/\r\n?|\n/).map(line => `<w:t xml:space="preserve">${line}</w:t>`).join('<w:br/>');
  return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}${text}</w:r>`;
}

function paragraph(content: string, style = 'Normal', properties = ''): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${properties}</w:pPr>${content}</w:p>`;
}

function inline(nodes: MarkdownNode[], context: WordContext, properties = ''): string {
  return nodes.map(node => {
    if (isNode(node, 'text')) return run(node.content, properties);
    if (isNode(node, 'hardbreak')) return '<w:r><w:br/></w:r>';
    if (isNode(node, 'strong')) return inline(node.children, context, properties + '<w:b/>');
    if (isNode(node, 'emphasis')) return inline(node.children, context, properties + '<w:i/>');
    if (isNode(node, 'strikethrough')) return inline(node.children, context, properties + '<w:strike/>');
    if (isNode(node, 'inline_code')) return run(node.code, properties + '<w:shd w:val="clear" w:fill="EFF3F9"/>');
    if (isNode(node, 'checkbox_input')) return run(node.checked ? '☑ ' : '☐ ');
    if (isNode(node, 'link') || isNode(node, 'image')) {
      const href = node.type === 'link' ? node.href : node.src;
      const label = node.type === 'link' ? node.text : node.alt || '图片';
      const children = node.type === 'link' ? node.children : [];
      const safe = /^https?:\/\//i.test(href) && URL.canParse(href);
      const format = properties + (safe ? '<w:color w:val="215ABE"/><w:u w:val="single"/>' : '');
      const text = children.length ? inline(children, context, format) : run(label || href, format);
      return safe ? `<w:hyperlink r:id="link${context.links.push(href)}">${text}</w:hyperlink>` : text;
    }
    if (isNode(node, 'math_inline')) return run(node.content, properties);
    return run(node.raw ?? '', properties);
  }).join('');
}

function table(node: Extract<MarkdownNode, { type: 'table' }>, context: WordContext): string {
  const count = node.header.cells.length;
  const width = Math.floor(9638 / count);
  const grid = `<w:gridCol w:w="${width}"/>`.repeat(count);
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(edge => `<w:${edge} w:val="single" w:sz="4" w:color="CBDAEC"/>`).join('');
  const rows = [node.header, ...node.rows].map((row, index) => {
    const cells = row.cells.map(cell => {
      const fill = index === 0 ? 'E2EDFD' : index % 2 ? 'FFFFFF' : 'F4F7FC';
      const value = inline(cell.children, context, index === 0 ? '<w:b/>' : '');
      const align = cell.align === 'right' || cell.align === 'center' ? cell.align : 'left';
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:fill="${fill}"/><w:vAlign w:val="center"/></w:tcPr>
        ${paragraph(value, 'Cell', `<w:jc w:val="${align}"/>`)}</w:tc>`;
    });
    return `<w:tr><w:trPr><w:cantSplit/>${index === 0 ? '<w:tblHeader/>' : ''}</w:trPr>${cells.join('')}</w:tr>`;
  });
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>
    <w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>`;
}

function blocks(nodes: MarkdownNode[], context: WordContext, depth = 0, listId?: number, quote = false): string {
  return nodes.map((node, index) => {
    if (isNode(node, 'list')) {
      const id = context.lists.push({ ordered: node.ordered, start: node.start ?? 1, depth });
      return node.items.map(item => blocks(item.children, context, depth + 1, id, quote)).join('');
    }
    if (isNode(node, 'table')) return table(node, context);
    if (isNode(node, 'blockquote')) return blocks(node.children, context, depth, listId, true);
    if (isNode(node, 'thematic_break')) return paragraph('', 'Normal', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:color="BDCCE3"/></w:pBdr>');
    const numbering = listId && index === 0 ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${listId}"/></w:numPr>` : '';
    if (isNode(node, 'heading')) return paragraph(inline(node.children, context), 'Heading' + node.level, numbering);
    if (isNode(node, 'code_block')) return paragraph(run(node.code.replace(/\n$/, '')), 'Normal', numbering + '<w:shd w:val="clear" w:fill="EFF3F9"/>');
    const content = isNode(node, 'paragraph') ? inline(node.children, context) : run(node.raw);
    const border = quote ? '<w:pBdr><w:left w:val="single" w:sz="14" w:space="7" w:color="759CCA"/></w:pBdr>' : '';
    const indent = !numbering && (depth || quote) ? `<w:ind w:left="${depth * 400 + (quote ? 240 : 0)}"/>` : '';
    return paragraph(content, quote ? 'Quote' : 'Normal', numbering + border + indent);
  }).join('');
}

export function workbenchDocxFilename(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/g, '').slice(0, 100);
  return `${safe || '工作台稿件'}.docx`;
}

export function createWorkbenchDocx(input: { title: string; content: string; sources: ExportSource[] }): Uint8Array {
  const context: WordContext = { lists: [], links: [] };
  const nodes = parseMarkdownDocument(input.content);
  const first = nodes[0];
  if (first && isNode(first, 'heading') && first.level === 1 &&
      (first.text === input.title || input.title.startsWith(first.text + ' · '))) nodes.shift();
  const pending = input.content.match(/待补证/g)?.length ?? 0;
  const body = [paragraph(run(input.title), 'Title')];
  if (pending) body.push(paragraph(run(`待补证：${pending} 项（按标记出现次数统计）`, '<w:b/>'), 'Pending'));
  body.push(blocks(nodes, context));
  if (input.sources.length) {
    body.push(paragraph(run('已记录出处'), 'Heading1'));
    input.sources.forEach((source, index) => {
      const code = source.id?.match(/^range-(\d+)-/)?.[1];
      const label = code ? `[${code}]` : `${index + 1}.`;
      body.push(paragraph(run(`${label} ${source.name} · ${source.version} · ${materialProvenanceLabel(source)}`), 'Source', index === 0 && input.sources.length > 1 ? '<w:keepNext/>' : ''));
    });
  }
  return packWord(body.join(''), context.lists, context.links);
}
