const DOCUMENT_PREVIEW_MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
  csv: 'text/csv',
} as const;

export type DocumentPreviewKind = keyof typeof DOCUMENT_PREVIEW_MIME;

export function getDocumentPreviewKind(path: string, mime?: string): DocumentPreviewKind | undefined {
  const extension = /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase();
  if (extension !== undefined && Object.hasOwn(DOCUMENT_PREVIEW_MIME, extension)) {
    return extension as DocumentPreviewKind;
  }
  const mimeType = mime?.split(';', 1)[0]?.trim().toLowerCase();
  return Object.entries(DOCUMENT_PREVIEW_MIME).find(([, supportedMime]) => supportedMime === mimeType)?.[0] as DocumentPreviewKind | undefined;
}

export function isPurePreviewFile(path: string, mime: string): boolean {
  if (mime.startsWith('image/') || mime === 'application/pdf') return true;
  return path.toLowerCase().endsWith('.pdf');
}

export function isOfficeDocumentPath(path: string): boolean {
  return /\.(?:docx?|xlsx?|pptx?)$/i.test(path);
}
