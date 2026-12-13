import { newId } from './knowledgeAsset';
import type { KnowledgeFileMeta } from './knowledgeTypes';

const supportedExtensions = ['txt', 'md', 'doc', 'docx', 'pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'] as const;
export const libraryUploadExtensions: readonly string[] = supportedExtensions;
export const libraryUploadAccept = supportedExtensions.map((ext) => `.${ext}`).join(',');
export const libraryUploadMaxSize = 20 * 1024 * 1024;

export interface ParsedLibraryUpload {
  title: string;
  body: string;
  file: KnowledgeFileMeta;
  tags: string[];
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLowerCase() : '';
}

function baseTitle(name: string, extension: string): string {
  const raw = extension ? name.slice(0, -(extension.length + 1)) : name;
  return raw.replace(/[_]+/g, ' ').trim().slice(0, 160) || '上传资料';
}

function mediaTypeOf(extension: string, fileType: string): string {
  if (fileType) return fileType;
  if (extension === 'md') return 'text/markdown';
  if (extension === 'txt') return 'text/plain';
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === 'doc') return 'application/msword';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'webp') return 'image/webp';
  return 'application/octet-stream';
}

async function readAsBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(index, index + chunk)));
  }
  return btoa(binary);
}

async function readTextFile(file: File): Promise<string> {
  const text = await file.text();
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
}

async function readDocxText(file: File): Promise<string> {
  const { readMeetingFile } = await import('./meetingImport');
  try {
    const parsed = await readMeetingFile(file);
    return [parsed.body, parsed.minutes].filter(Boolean).join('\n\n').trim();
  } catch {
    return '';
  }
}

export async function readLibraryUpload(file: File): Promise<ParsedLibraryUpload> {
  if (file.size > libraryUploadMaxSize) {
    throw new Error('文件超过 20 MB，请压缩或拆分后再上传。');
  }
  const extension = extensionOf(file.name);
  if (!supportedExtensions.includes(extension as typeof supportedExtensions[number])) {
    throw new Error(`不支持的文件类型：.${extension || 'unknown'}`);
  }
  const base64 = await readAsBase64(file);
  const mediaType = mediaTypeOf(extension, file.type);
  const fileMeta: KnowledgeFileMeta = {
    fileName: file.name,
    mediaType,
    base64,
    size: file.size,
  };
  const title = baseTitle(file.name, extension);
  if (extension === 'txt' || extension === 'md') {
    const body = await readTextFile(file);
    return { title, body, file: fileMeta, tags: ['上传文件', extension.toUpperCase()] };
  }
  if (extension === 'docx') {
    const body = await readDocxText(file);
    return {
      title,
      body: body || '已保存 DOCX 原件。可在预览区查看文档内容。',
      file: fileMeta,
      tags: ['上传文件', 'DOCX'],
    };
  }
  if (extension === 'doc') {
    return {
      title,
      body: '已保存 DOC 原件。浏览器无法完整排版预览，请下载后用 Word 打开；以下仅保留文件名供检索。',
      file: fileMeta,
      tags: ['上传文件', 'DOC'],
    };
  }
  if (extension === 'pdf') {
    return {
      title,
      body: '已保存 PDF 原件，可在预览区查看。',
      file: fileMeta,
      tags: ['上传文件', 'PDF'],
    };
  }
  return {
    title,
    body: '已保存图片原件，可在预览区查看。',
    file: fileMeta,
    tags: ['上传文件', '图片'],
  };
}

export function libraryFileObjectUrl(file: KnowledgeFileMeta): string {
  const binary = atob(file.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: file.mediaType || 'application/octet-stream' }));
}

export function newUploadSourceId(): string {
  return newId('upload');
}
