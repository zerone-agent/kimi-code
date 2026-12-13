// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createComposerEditor } from '../../src/runtime/createEditor';
import type { ComposerEditorApi, ComposerEditorOptions } from '../../src/runtime/contracts';
import { PASTED_TEXT_MIN_CHARS, parseClipboardText, serializeAttachment, serializePastedText } from '../../src/model';
import { buildComposerClipboardCopy, COMPOSER_CLIPBOARD_MIME } from '../../src/features/attachment/clipboard';
import type { AttachmentEntry } from '../../src/features/attachment/entry';

const editors: ComposerEditorApi[] = [];

function mountEditor(options: Partial<ComposerEditorOptions> = {}): ComposerEditorApi {
  const host = document.createElement('div');
  document.body.append(host);
  const editor = createComposerEditor(host, {
    initialText: '',
    onChange: () => {},
    handleKeyDown: () => false,
    ...options,
  });
  editors.push(editor);
  return editor;
}

function paste(editor: ComposerEditorApi, text: string, flavor?: string): void {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => type === 'text/plain' ? text : type === COMPOSER_CLIPBOARD_MIME ? flavor ?? '' : '',
      types: flavor === undefined ? ['text/plain'] : ['text/plain', COMPOSER_CLIPBOARD_MIME],
      items: [],
      files: [],
    },
  });
  editor.dom.dispatchEvent(event);
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('pasting attachments', () => {
  it('closes the mid-upload cut+paste loop: the late success backfill clears the interrupted marker', () => {
    const attachment: AttachmentEntry = {
      attId: 'abc12345', key: 'blob:abc12345', kind: 'file', name: 'abc12345.ts', refCount: 0, uploading: true,
    };
    const text = serializeAttachment({ attId: attachment.attId, name: 'a.ts', kind: 'file' });
    const copy = buildComposerClipboardCopy(parseClipboardText(text, { reviveMentions: true }), () => attachment)!;
    const editor = mountEditor();
    paste(editor, copy.plain, copy.flavor);
    expect(editor.getAttachmentEntries().find((entry) => entry.attId === attachment.attId)).toMatchObject({
      uploading: false,
      error: 'upload-interrupted',
    });

    editor.updateAttachmentEntry(attachment.attId, { fileId: 'f-late', mediaType: 'text/plain', uploading: false, error: undefined });
    expect(editor.getAttachmentEntries().find((entry) => entry.attId === attachment.attId)).toMatchObject({
      uploading: false,
      fileId: 'f-late',
      mediaType: 'text/plain',
      error: undefined,
    });
  });
});

describe('pasting long text', () => {
  it('folds a long paste into a pasted-text pill', () => {
    const editor = mountEditor({ pastedTextMeta: (n) => `${n} lines` });
    const body = `head\r\n${'x'.repeat(PASTED_TEXT_MIN_CHARS)}`;
    paste(editor, body);
    const normalized = body.replace(/\r\n/g, '\n');
    expect(editor.getText()).toBe(serializePastedText({ text: normalized }));
    const pill = editor.dom.querySelector<HTMLElement>('.pasted-text-pill');
    expect(pill?.dataset.pastedText).toBe(normalized);
    expect(pill?.querySelector('.quote-pill-name')?.textContent).toBe('head');
    expect(pill?.querySelector('.quote-pill-comment')?.textContent).toBe('2 lines');
  });

  it('keeps a short paste as text', () => {
    const editor = mountEditor();
    paste(editor, 'short body');
    expect(editor.getText()).toBe('short body');
    expect(editor.dom.querySelector('.pasted-text-pill')).toBeNull();
  });
});

describe('editing a pasted-text pill', () => {
  it('rewrites the pill text in place', async () => {
    const { updateComposerPastedText } = await import('../../src/runtime/editorRegistry');
    const editor = mountEditor();
    paste(editor, `alpha\n${'y'.repeat(PASTED_TEXT_MIN_CHARS)}`);
    const pill = editor.dom.querySelector<HTMLElement>('.pasted-text-pill');
    expect(updateComposerPastedText(pill!, 'edited\r\nbody')).toBe(true);
    expect(editor.getText()).toBe(serializePastedText({ text: 'edited\nbody' }));
    expect(editor.dom.querySelector<HTMLElement>('.pasted-text-pill')?.dataset.pastedText).toBe('edited\nbody');
  });
});

it('replaces a draft including attachment inventory and quoted materials with a single method', ({ onTestFinished }) => {
  const rects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
  const bounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
  onTestFinished(() => {
    if (rects) Object.defineProperty(Range.prototype, 'getClientRects', rects);
    else Reflect.deleteProperty(Range.prototype, 'getClientRects');
    if (bounds) Object.defineProperty(Range.prototype, 'getBoundingClientRect', bounds);
    else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
  });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  const editor = mountEditor();
  const file: AttachmentEntry = { attId: 'testfile', key: 'blob:testfile', kind: 'file', name: 'report.txt', refCount: 0, fileId: 'f-test' };
  const text = serializeAttachment({ attId: file.attId, name: file.name, kind: 'file' });
  const copy = buildComposerClipboardCopy(parseClipboardText(text, { reviveMentions: true }), () => file)!;
  paste(editor, copy.plain, copy.flavor);
  editor.insertQuote({ text: '旧材料', source: '公告' });
  expect(editor.getSnapshot().attachmentOrder).toEqual(['testfile']);
  const method = serializePastedText({ text: '技能 · 行业情报\n整理' });
  editor.replaceDraft(method + '\n新任务');
  expect(editor.getSnapshot().attachmentOrder).toEqual([]);
  expect(editor.getText()).toBe(method + '\n新任务');
  expect(editor.dom.querySelector('.attachment-pill')).toBeNull();
  expect(editor.dom.querySelector('.pasted-text-pill')).not.toBeNull();
});
