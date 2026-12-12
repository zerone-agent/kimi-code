import { describe, expect, it } from 'vitest';
import { knowledgeAtPrompt, sanitizeReferenceFilename } from '../src/lib/knowledgeReference';

describe('knowledgeAtPrompt', () => {
  it('keeps task text without a duplicate @title prefix', () => {
    expect(knowledgeAtPrompt('周会', 'meeting')).toBe('基于会议《周会》，整理要点和待办，并注明出处。');
    expect(knowledgeAtPrompt('研报摘要', 'library')).toBe('基于共享资料《研报摘要》，整理要点和待办，并注明出处。');
  });

  it('sanitizes filenames for attachment chips', () => {
    expect(sanitizeReferenceFilename('a/b:c')).toBe('a_b_c');
  });
});
