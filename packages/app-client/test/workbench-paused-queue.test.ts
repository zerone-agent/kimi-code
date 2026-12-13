// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia } from 'pinia';
import { createComposerSnapshot, textToDoc } from '@moonshot-ai/app-composer/model';
import { usePromptStore } from '../src/stores/prompt';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('工作台暂停队列恢复', () => {
  it('失败请求与新草稿冲突时保留附件和技能，刷新后仍等待用户继续', () => {
    const first = usePromptStore(createPinia());
    const snapshot = createComposerSnapshot(textToDoc('失败的问题'), [], []);
    first.enqueueForSession('session-a', { text: '原等待项', attachments: [], skills: [] });
    first.retainFailedWorkbenchPrompt('session-a', {
      text: '失败的问题', snapshot,
      attachments: [{ fileId: 'file-a', sessionId: 'session-a', kind: 'file', name: '附件.txt' }],
      skills: [{ name: '检查', path: '/skill/check' }],
    });
    expect(first.workbenchPausedSessions.has('session-a')).toBe(true);
    expect(first.queuedBySession['session-a']?.map((item) => item.text)).toEqual(['失败的问题', '原等待项']);
    const restored = usePromptStore(createPinia());
    expect(restored.restoreWorkbenchQueue('session-a')).toBe('restored');
    expect(restored.workbenchPausedSessions.has('session-a')).toBe(true);
    expect(restored.queuedBySession['session-a']?.[0]).toMatchObject({ text: '失败的问题', snapshot, attachments: [{ fileId: 'file-a' }], skills: [{ name: '检查' }] });
  });

  it('恢复问题、附件引用、技能和输入快照，且保持暂停', () => {
    const first = usePromptStore(createPinia());
    const snapshot = createComposerSnapshot(textToDoc('公告 v1 与提问'), [], []);
    first.enqueueForSession('session-a', {
      text: '参考公告 v1', snapshot,
      attachments: [{ fileId: 'file-a', sessionId: 'session-a', kind: 'file', name: '测试.txt' }],
      skills: [{ name: '检查', path: '/skill/check' }],
    });
    expect(first.pauseWorkbenchQueue('session-a')).toBe(true);
    const restored = usePromptStore(createPinia());
    expect(restored.restoreWorkbenchQueue('session-a')).toBe('restored');
    expect(restored.workbenchPausedSessions.has('session-a')).toBe(true);
    expect(restored.queuedBySession['session-a']).toMatchObject([{ text: '参考公告 v1', snapshot, attachments: [{ fileId: 'file-a', name: '测试.txt' }], skills: [{ name: '检查' }] }]);
    expect(restored.queuedBySession['session-b']).toBeUndefined();
  });

  it('暂停期间移除队列项后，刷新不会恢复已移除内容', () => {
    const first = usePromptStore(createPinia());
    first.enqueueForSession('session-a', { text: '将移除', attachments: [], skills: [] });
    first.pauseWorkbenchQueue('session-a');
    first.removeQueuedAt('session-a', 0);
    const restored = usePromptStore(createPinia());
    expect(restored.restoreWorkbenchQueue('session-a')).toBe('missing');
    expect(restored.queuedBySession['session-a']).toBeUndefined();
  });

  it('保存失败时仍暂停并明确返回失败，用户仍可继续内存队列', () => {
    const first = usePromptStore(createPinia());
    first.enqueueForSession('session-a', { text: '仅在内存', attachments: [], skills: [] });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(first.pauseWorkbenchQueue('session-a')).toBe(false);
    expect(first.workbenchPausedSessions.has('session-a')).toBe(true);
    expect(first.workbenchQueueStorageFailures.has('session-a')).toBe(true);
    expect(first.resumeWorkbenchQueue('session-a')).toBe(true);
  });

  it('无法恢复旧记录后，不覆盖或删除损坏的记录', () => {
    const first = usePromptStore(createPinia());
    first.enqueueForSession('session-a', { text: '旧记录', attachments: [], skills: [] });
    first.pauseWorkbenchQueue('session-a');
    const key = [...Array(localStorage.length)].map((_, i) => localStorage.key(i)!).find((value) => value.includes('paused-queue'))!;
    localStorage.setItem(key, '{损坏');
    const restored = usePromptStore(createPinia());
    expect(restored.restoreWorkbenchQueue('session-a')).toBe('invalid');
    restored.enqueueForSession('session-a', { text: '新等待项', attachments: [], skills: [] });
    expect(restored.pauseWorkbenchQueue('session-a')).toBe(false);
    expect(localStorage.getItem(key)).toBe('{损坏');
    restored.resumeWorkbenchQueue('session-a');
    expect(localStorage.getItem(key)).toBe('{损坏');
  });

  it('拒绝损坏的存档，并保留原内容供排查', () => {
    const first = usePromptStore(createPinia());
    first.enqueueForSession('session-a', { text: '保留', attachments: [], skills: [] });
    first.pauseWorkbenchQueue('session-a');
    const key = [...Array(localStorage.length)].map((_, i) => localStorage.key(i)!).find((value) => value.includes('paused-queue'))!;
    localStorage.setItem(key, '{损坏');
    const restored = usePromptStore(createPinia());
    expect(restored.restoreWorkbenchQueue('session-a')).toBe('invalid');
    expect(localStorage.getItem(key)).toBe('{损坏');
  });
});
