import { strToU8, zipSync } from 'fflate';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export function xmlText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function style(id: string, name: string, size: number, color: string, before: number, after: number, level?: number): string {
  const heading = level !== undefined;
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
    <w:pPr>${heading ? '<w:keepNext/><w:keepLines/>' : ''}<w:spacing w:before="${before}" w:after="${after}"/>${heading && level > 0 ? `<w:outlineLvl w:val="${level - 1}"/>` : ''}</w:pPr>
    <w:rPr>${heading ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
}

const styles = `<w:styles xmlns:w="${w}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>
    <w:pPr><w:widowControl/><w:spacing w:after="90" w:line="285" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/><w:color w:val="243249"/><w:sz w:val="22"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr>
  </w:style>
  ${style('Title', 'Title', 38, '162F60', 0, 200, 0)}
  ${[30, 27, 25, 24, 23, 22].map((size, i) => style('Heading' + (i + 1), 'heading ' + (i + 1), size, '214C91', 180, 80, i + 1)).join('')}
  ${style('Quote', 'Quote', 21, '455875', 60, 110)}
  ${style('Source', 'Source', 19, '405571', 0, 50)}
  ${style('Cell', 'Table text', 20, '243249', 40, 40)}
  ${style('Pending', 'Review pending', 21, '98430B', 0, 140)}
</w:styles>`;

export interface ListFormat {
  ordered: boolean;
  start: number;
  depth: number;
}

function numbering(lists: ListFormat[]): string {
  const definitions = lists.map(({ ordered, start, depth }, i) => {
    const indent = 400 * (depth + 1);
    return `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="singleLevel"/>
      <w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/>
      <w:lvlText w:val="${ordered ? '%1.' : '•'}"/><w:lvlJc w:val="left"/>
      <w:pPr><w:tabs><w:tab w:val="num" w:pos="${indent}"/></w:tabs><w:ind w:left="${indent}" w:hanging="360"/></w:pPr>
      </w:lvl></w:abstractNum>`;
  });
  const instances = lists.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`);
  return `<w:numbering xmlns:w="${w}">${definitions.join('')}${instances.join('')}</w:numbering>`;
}

function relationships(entries: string[]): string {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries.join('')}</Relationships>`;
}

export function packWord(body: string, lists: ListFormat[], links: string[]): Uint8Array {
  const document = `<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}<w:sectPr>
    <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>
    </w:sectPr></w:body></w:document>`;
  const contentTypes = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    ${['document', 'styles', 'numbering'].map(part => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${part === 'document' ? 'document.main' : part}+xml"/>`).join('')}</Types>`;
  const parts = {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': relationships([`<Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/>`]),
    'word/_rels/document.xml.rels': relationships([
      ...['styles', 'numbering'].map(part => `<Relationship Id="${part}" Type="${r}/${part}" Target="${part}.xml"/>`),
      ...links.map((url, i) => `<Relationship Id="link${i + 1}" Type="${r}/hyperlink" Target="${xmlText(url)}" TargetMode="External"/>`),
    ]),
    'word/document.xml': document,
    'word/styles.xml': styles,
    'word/numbering.xml': numbering(lists),
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, xml]) => [path, strToU8(declaration + xml)])));
}
