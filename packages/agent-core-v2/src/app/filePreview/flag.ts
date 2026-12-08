import { type FlagDefinitionInput, registerFlagDefinition } from '#/app/flag/flagRegistry';

export const DOCUMENT_PREVIEW_FLAG_ID = 'document_preview';
export const DOCUMENT_PREVIEW_FLAG_ENV = 'KIMI_CODE_EXPERIMENTAL_DOCUMENT_PREVIEW';

export const documentPreviewFlag: FlagDefinitionInput = {
  id: DOCUMENT_PREVIEW_FLAG_ID,
  title: 'Document preview',
  description: 'Preview DOCX, XLSX, PPTX, PDF, and CSV files in the file panel.',
  env: DOCUMENT_PREVIEW_FLAG_ENV,
  stages: {
    desktop: 'experimental',
    web: 'experimental',
  },
  effectTiming: 'immediate',
};

registerFlagDefinition(documentPreviewFlag);
