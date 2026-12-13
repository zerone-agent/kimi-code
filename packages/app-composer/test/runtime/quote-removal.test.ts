// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { createComposerEditor } from '../../src/runtime/createEditor';
import { runComposerMenuEdit } from '../../src/runtime/editorRegistry';
import type { ComposerEditorApi } from '../../src/runtime/contracts';

let editor: ComposerEditorApi | undefined;
const originalRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
const originalBounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
afterEach(() => { editor?.destroy(); editor = undefined; document.body.replaceChildren(); if (originalRects) Object.defineProperty(Range.prototype, 'getClientRects', originalRects); else Reflect.deleteProperty(Range.prototype, 'getClientRects'); if (originalBounds) Object.defineProperty(Range.prototype, 'getBoundingClientRect', originalBounds); else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect'); });

it('removes only the matching quote and restores it on undo', () => {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  const host = document.createElement('div');
  document.body.append(host);
  editor = createComposerEditor(host, { initialText: '原问题', onChange: () => {}, handleKeyDown: () => false });
  editor.insertQuote({ text: '资料一正文', source: '资料一 v1' });
  editor.insertQuote({ text: '资料二正文', source: '资料二 v1' });
  expect(editor.removeQuote('资料一 v1', '不匹配正文')).toBe(false);
  expect(editor.removeQuote('资料一 v1', '资料一正文')).toBe(true);
  expect(editor.getText()).toContain('原问题');
  expect(editor.getText()).not.toContain('资料一正文');
  expect(editor.getText()).toContain('资料二正文');
  expect(runComposerMenuEdit(editor.dom, 'undo')).toBe(true);
  expect(editor.getText()).toContain('资料一正文');
  expect(editor.getText()).toContain('资料二正文');
});
