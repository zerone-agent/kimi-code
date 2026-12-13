import { strToU8, zipSync } from 'fflate';
import { materialProvenanceLabel } from './real-session';
import type { Material } from './state';

type ExportSource = Pick<Material, 'name' | 'version' | 'provenance'>;

function xmlText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function paragraph(value: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${xmlText(value)}</w:t></w:r></w:p>`;
}

export function workbenchDocxFilename(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/g, '').slice(0, 100);
  return `${safe || '工作台稿件'}.docx`;
}

export function createWorkbenchDocx(input: { title: string; content: string; sources: ExportSource[] }): Uint8Array {
  const pending = input.content.match(/待补证/g)?.length ?? 0;
  const lines = [input.title, ...(pending ? [`待补证：${pending} 项（按标记出现次数统计）`] : []), ...input.content.split(/\r\n|\n|\r/)];
  if (input.sources.length) {
    lines.push('', '已记录出处', ...input.sources.map((source, index) => `${index + 1}. ${source.name} · ${source.version} · ${materialProvenanceLabel(source)}`));
  }
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map(paragraph).join('')}<w:sectPr/></w:body></w:document>`;
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const relationships = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  return zipSync({ '[Content_Types].xml': strToU8(contentTypes), '_rels/.rels': strToU8(relationships), 'word/document.xml': strToU8(document) });
}
