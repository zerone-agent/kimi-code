import type { MeetingSegment } from './knowledgeTypes';

const supportedExtensions = ['txt', 'md', 'srt', 'vtt', 'json', 'docx'] as const;
export const meetingImportExtensions: readonly string[] = supportedExtensions;
export const meetingImportAccept = supportedExtensions.map((ext) => `.${ext}`).join(',');
export const meetingImportMaxSize = 10 * 1024 * 1024;

const maxTextLength = 100000;
const maxDocumentXmlSize = 4 * 1024 * 1024;

function cleanText(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
    : '';
}

function checkTextLimit(value: string): string {
  if (value.length > maxTextLength) throw new Error('文字内容超过 100000 字符，请拆分文件后导入。');
  return value;
}

function firstText(object: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const text = cleanText(object[key]);
    if (text) return text;
  }
  return '';
}

function baseTitle(name: string, extension: string): string {
  const raw = extension ? name.slice(0, -extension.length) : name;
  return raw.replace(/[_]+/g, ' ').trim().slice(0, 160) || '导入会议';
}

function normalizeSegments(raw: unknown): MeetingSegment[] {
  if (!Array.isArray(raw)) throw new Error('JSON 的 segments 必须是发言记录数组。');
  const mapped = raw.map((segment, index): MeetingSegment | null => {
    if (!segment || typeof segment !== 'object' || Array.isArray(segment) || typeof (segment as Record<string, unknown>).text !== 'string') {
      throw new Error(`JSON 第 ${index + 1} 条发言缺少文本 text。`);
    }
    const record = segment as Record<string, unknown>;
    const text = cleanText(record.text);
    if (!text) return null;
    return {
      text,
      speaker: cleanText(record.speaker) || '文字记录',
      time: cleanText(record.time) || `记录 ${index + 1}`,
    };
  });
  return mapped.filter((segment): segment is MeetingSegment => segment !== null);
}

interface ParsedMeeting {
  title: string;
  body: string;
  minutes: string;
  segments?: MeetingSegment[];
  sourceFileName: string;
  sourceFormat: string;
}

function readJson(text: string): { title: string; body: string; minutes: string; segments?: MeetingSegment[] } {
  let item: unknown;
  try {
    item = JSON.parse(text);
  } catch {
    throw new Error('JSON 格式不正确，请检查文件内容。');
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error('JSON 需要包含一场会议的标题、文字记录或纪要。');
  }
  const record = item as Record<string, unknown>;
  const segments = Object.prototype.hasOwnProperty.call(record, 'segments')
    ? normalizeSegments(record.segments)
    : undefined;
  const transcript = firstText(record, ['transcript', 'originalText', 'text', 'body']);
  const minutes = firstText(record, ['minutes', 'summary']);
  const body = transcript || (segments ?? []).map((segment) => `[${segment.time ?? ''}] ${segment.speaker ?? '发言人'}：${segment.text}`).join('\n');
  if (!body && !minutes) {
    throw new Error('JSON 中没有可读取的文字记录或纪要，请提供 transcript、text、body、minutes 或 segments。');
  }
  return { title: cleanText(record.title).slice(0, 160), body, minutes, ...(segments ? { segments } : {}) };
}

function readSubtitles(text: string, extension: string): { body: string; minutes: string; segments: MeetingSegment[] } {
  const segments: MeetingSegment[] = [];
  const cueTime = /^(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s+-->\s+(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})(?:\s+.*)?$/;
  let active: { time: string; lines: string[] } | null = null;
  let ignored = false;
  const finish = (): void => {
    if (!active) return;
    let content = active.lines.join('\n').trim();
    const voice = content.match(/<v(?:\.[^\s>]*)?\s+([^>]+)>/i);
    const speaker = voice?.[1]?.trim() || '发言人';
    content = content
      .replace(/<\/?(?:v|c|b|i|u|ruby|rt)(?:[.\s][^>]*)?>/gi, '')
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.]\d{3}>/g, '')
      .trim();
    if (content) segments.push({ time: active.time.replace(',', '.'), speaker, text: content });
    active = null;
  };
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      finish();
      ignored = false;
      continue;
    }
    if (/^(NOTE(?:\s|$)|STYLE$|REGION$)/.test(line)) {
      finish();
      ignored = true;
      continue;
    }
    if (ignored || /^WEBVTT(?:\s|$)/.test(line)) continue;
    const timing = line.match(cueTime);
    if (timing) {
      finish();
      active = { time: timing[1] ?? '', lines: [] };
      continue;
    }
    if (active) active.lines.push(rawLine);
  }
  finish();
  if (!segments.length) throw new Error(`${extension.toUpperCase().slice(1)} 文件中没有可读取的字幕，请检查时间码和字幕内容。`);
  return { body: text, minutes: '', segments };
}

async function unzipDocumentXml(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const uint16 = (offset: number): number => view.getUint16(offset, true);
  const uint32 = (offset: number): number => view.getUint32(offset, true);
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (uint32(offset) === 0x06054b50 && offset + 22 + uint16(offset + 20) === bytes.length) {
      end = offset;
      break;
    }
  }
  if (end < 0) throw new Error('DOCX 文件结构不完整，请重新导出后导入。');
  if (uint16(end + 4) || uint16(end + 6)) throw new Error('暂不支持分卷 DOCX 文件。');
  const total = uint16(end + 10);
  const directorySize = uint32(end + 12);
  const directoryOffset = uint32(end + 16);
  if (total === 65535 || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error('暂不支持 ZIP64 格式的 DOCX，请另存为普通 DOCX。');
  }
  if (total > 10000 || directoryOffset + directorySize > end) throw new Error('DOCX 文件目录无效或内容过多。');
  const decoder = new TextDecoder('utf-8');
  let cursor = directoryOffset;
  for (let index = 0; index < total; index++) {
    if (cursor + 46 > directoryOffset + directorySize || uint32(cursor) !== 0x02014b50) {
      throw new Error('DOCX 文件目录损坏。');
    }
    const flags = uint16(cursor + 8);
    const method = uint16(cursor + 10);
    const compressed = uint32(cursor + 20);
    const uncompressed = uint32(cursor + 24);
    const nameLength = uint16(cursor + 28);
    const extraLength = uint16(cursor + 30);
    const commentLength = uint16(cursor + 32);
    const local = uint32(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > directoryOffset + directorySize) throw new Error('DOCX 文件目录损坏。');
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor = next;
    if (name !== 'word/document.xml') continue;
    if (flags & 1) throw new Error('无法读取加密 DOCX，请先移除文件密码。');
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || uncompressed > maxDocumentXmlSize) {
      throw new Error('DOCX 正文过大，请拆分文件后导入。');
    }
    if (local + 30 > bytes.length || uint32(local) !== 0x04034b50) throw new Error('DOCX 正文位置无效。');
    const start = local + 30 + uint16(local + 26) + uint16(local + 28);
    if (start + compressed > directoryOffset) throw new Error('DOCX 正文数据不完整。');
    const packed = bytes.slice(start, start + compressed);
    let unpacked: Uint8Array;
    if (method === 0) unpacked = packed;
    else if (method === 8) {
      let decompressor: DecompressionStream;
      try {
        decompressor = new DecompressionStream('deflate-raw');
      } catch {
        throw new Error('当前环境暂不支持读取 DOCX，请另存为 TXT 或 Markdown 后导入。');
      }
      const reader = new Blob([packed]).stream().pipeThrough(decompressor).getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxDocumentXmlSize) {
            await reader.cancel();
            throw new Error('DOCX 正文过大，请拆分文件后导入。');
          }
          chunks.push(value);
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('DOCX')) throw error;
        throw new Error('DOCX 正文解压失败，请重新导出文件。', { cause: error });
      }
      unpacked = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        unpacked.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      throw new Error('暂不支持该 DOCX 压缩格式，请另存为 TXT 或 Markdown。');
    }
    if (unpacked.byteLength !== uncompressed || unpacked.byteLength > maxDocumentXmlSize) {
      throw new Error('DOCX 正文大小不匹配或文件损坏。');
    }
    return decoder.decode(unpacked);
  }
  throw new Error('文件中没有 Word 正文，请确认上传的是 DOCX 文档。');
}

async function readDocx(file: File): Promise<{ body: string; minutes: string }> {
  if (typeof DOMParser === 'undefined') throw new Error('当前环境不支持读取 DOCX，请在浏览器中导入或使用 TXT 文件。');
  const xml = await unzipDocumentXml(await file.arrayBuffer());
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DOCX 正文包含不支持的 XML 定义，请重新导出文件。');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.getElementsByTagName('parsererror').length) throw new Error('DOCX 正文格式无效。');
  const paragraphs = [...document.getElementsByTagNameNS('*', 'p')];
  const body = paragraphs.map((paragraph) => {
    let text = '';
    const walk = (element: Element): void => {
      for (const child of Array.from(element.children)) {
        if (child.localName === 't') text += child.textContent || '';
        else if (child.localName === 'tab') text += '\t';
        else if (child.localName === 'br' || child.localName === 'cr') text += '\n';
        else if (child.localName !== 'del' && child.localName !== 'p') walk(child);
      }
    };
    walk(paragraph);
    return text;
  }).filter((line) => line.trim()).join('\n\n');
  return { body: cleanText(body), minutes: '' };
}

export async function readMeetingFile(file: File): Promise<ParsedMeeting> {
  if (!file || typeof file.name !== 'string' || typeof file.text !== 'function') {
    throw new Error('请选择一个会议文字文件。');
  }
  const name = file.name.split(/[\\/]/).pop() ?? file.name;
  const extension = (name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase().slice(1);
  if (!supportedExtensions.includes(extension as (typeof supportedExtensions)[number])) {
    throw new Error('不支持此格式。请选择 TXT、MD、SRT、VTT、JSON 或 DOCX 文件；音视频请先完成转写。');
  }
  if (!Number.isFinite(file.size) || file.size < 1) throw new Error('文件为空，无法导入。');
  if (file.size > meetingImportMaxSize) throw new Error('文件超过 10 MB，请拆分文件后导入。');
  let result: { title?: string; body: string; minutes: string; segments?: MeetingSegment[] };
  if (extension === 'docx') result = await readDocx(file);
  else {
    let raw: string;
    try {
      raw = await file.text();
    } catch {
      throw new Error('文件读取失败，请重新选择文件。');
    }
    const text = checkTextLimit(cleanText(raw));
    if (!text) throw new Error('文件中没有可读取的文字内容。');
    if (extension === 'json') result = readJson(text);
    else if (extension === 'srt' || extension === 'vtt') result = readSubtitles(text, extension);
    else result = { body: text, minutes: '' };
  }
  result.body = checkTextLimit(cleanText(result.body));
  result.minutes = checkTextLimit(cleanText(result.minutes));
  if (!result.body && !result.minutes) {
    throw new Error('文件中没有可读取的文字内容，扫描图片或音视频需要先转写。');
  }
  checkTextLimit((result.segments ?? []).map((segment) => segment.text).join('\n'));
  checkTextLimit([result.body, result.minutes].filter(Boolean).join('\n'));
  return {
    title: result.title || baseTitle(name, extension ? `.${extension}` : ''),
    body: result.body,
    minutes: result.minutes,
    ...(result.segments ? { segments: result.segments } : {}),
    sourceFileName: name,
    sourceFormat: extension || 'text',
  };
}
