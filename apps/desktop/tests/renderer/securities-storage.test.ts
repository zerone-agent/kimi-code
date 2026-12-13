// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

const storageKey = 'kimi-securities-workbench-demo-v1';

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('证券工作台存储失败', () => {
  it('可用存储恢复原有会话和草稿，并暂停上次未结束的演示', async () => {
    const initial = await import('../../src/renderer/securities/state');
    initial.createDesk('advisor', '示例投顾工作台');
    await nextTick();
    const saved = JSON.parse(localStorage.getItem(storageKey)!);
    const session = saved.desks[0].sessions[0];
    session.input = '尚未发送的草稿';
    session.status = 'loading';
    delete session.isGeneralHome;
    localStorage.setItem(storageKey, JSON.stringify(saved));
    sessionStorage.clear();
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.securities).toMatchObject({
      active: false,
      selecting: false,
      desks: [{
        name: '示例投顾工作台',
        sessions: [{
          id: session.id,
          input: '尚未发送的草稿',
          status: 'idle',
          queuePaused: true,
          isGeneralHome: true,
        }],
      }],
    });
    expect(restored.storageError.value).toBe('');
  });

  it('读取和清理被拒绝时仍能加载工作台，并明确提示未保存', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });
    const state = await import('../../src/renderer/securities/state');
    expect(state.securities.desks).toEqual([]);
    expect(state.storageError.value).toContain('无法读取');
  });

  it('损坏记录无法清理时仍能加载工作台并提示读取失败', async () => {
    localStorage.setItem(storageKey, '{');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });
    const state = await import('../../src/renderer/securities/state');
    expect(state.securities.desks).toEqual([]);
    expect(state.storageError.value).toContain('无法读取');
    expect(localStorage.getItem(storageKey)).toBe('{');
  });

  it('保存失败保留当前工作台并提示刷新风险，恢复后保存完整状态', async () => {
    const state = await import('../../src/renderer/securities/state');
    const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    });
    state.createDesk('research', '示例工作台');
    await nextTick();
    expect(state.securities.desks[0]?.name).toBe('示例工作台');
    expect(state.storageError.value).toContain('刷新后会丢失');
    expect(localStorage.getItem(storageKey)).toBeNull();
    writes.mockRestore();
    state.newSession(state.securities.desks[0]!);
    await nextTick();
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toMatchObject({
      desks: [{ name: '示例工作台', sessions: [{}, {}] }],
    });
    expect(state.storageError.value).toBe('');
  });
});
