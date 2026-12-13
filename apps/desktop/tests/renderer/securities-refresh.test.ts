// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.resetModules();
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe('刷新后恢复工作台', () => {
  it('恢复带真实项目和首个真实会话的新工作台', async () => {
    const state = await import('../../src/renderer/securities/state');
    state.createDesk('research', '项目工作台', { workspaceId: 'project-a', workspaceRoot: '/test/a', sessionId: 'session-a' });
    window.history.replaceState({}, '', '/sessions/session-a');
    await nextTick();
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.activeDesk()).toMatchObject({ workspaceId: 'project-a', workspaceRoot: '/test/a' });
    expect(restored.activeSession()?.kimiSessionId).toBe('session-a');
  });

  it('刷新已绑定的工作台会话时保留工作台及右栏上下文', async () => {
    const state = await import('../../src/renderer/securities/state');
    state.createDesk('research', '测试工作台');
    const session = state.activeSession()!;
    state.bindKimiSession(session, 'session-a');
    session.tab = 'market';
    window.history.replaceState({}, '', '/sessions/session-a');
    await nextTick();
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.securities.active).toBe(true);
    expect(restored.activeSession()?.kimiSessionId).toBe('session-a');
    expect(restored.activeSession()?.tab).toBe('market');
  });

  it('新标签页自动打开默认工作台后，刷新仍绑定同一工作台和会话', async () => {
    const state = await import('../../src/renderer/securities/state');
    const desk = state.createDesk('research', '默认工作台', { workspaceId: 'project-a', workspaceRoot: '/test/a', sessionId: 'session-a' });
    state.securities.defaultDeskId = desk.id;
    state.createDesk('advisor', '其他工作台', { workspaceId: 'project-b', workspaceRoot: '/test/b', sessionId: 'session-b' });
    await nextTick();

    sessionStorage.clear();
    vi.resetModules();
    const tab = await import('../../src/renderer/securities/state');
    expect(tab.securities.active).toBe(true);
    expect(tab.activeDesk()?.id).toBe(desk.id);
    expect(tab.activeSession()?.kimiSessionId).toBe('session-a');

    window.history.replaceState({}, '', '/sessions/session-a');
    vi.resetModules();
    const refreshed = await import('../../src/renderer/securities/state');
    expect(refreshed.securities.active).toBe(true);
    expect(refreshed.activeDesk()?.id).toBe(desk.id);
    expect(refreshed.activeSession()?.kimiSessionId).toBe('session-a');
  });

  it('普通 Kimi 会话视图刷新后保持普通会话视图', async () => {
    const state = await import('../../src/renderer/securities/state');
    state.createDesk('research', '测试工作台');
    state.bindKimiSession(state.activeSession()!, 'session-a');
    state.securities.active = false;
    window.history.replaceState({}, '', '/sessions/session-a');
    await nextTick();
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.securities.active).toBe(false);
  });

  it('直接打开另一条普通会话时不恢复此前工作台', async () => {
    const state = await import('../../src/renderer/securities/state');
    state.createDesk('research', '测试工作台');
    state.bindKimiSession(state.activeSession()!, 'session-a');
    await nextTick();
    window.history.replaceState({}, '', '/sessions/session-b');
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.securities.active).toBe(false);
  });
  it('新标签页不会因为其他标签页打开工作台而自动切换', async () => {
    const state = await import('../../src/renderer/securities/state');
    state.createDesk('research', '测试工作台');
    state.bindKimiSession(state.activeSession()!, 'session-a');
    window.history.replaceState({}, '', '/sessions/session-a');
    await nextTick();
    sessionStorage.clear();
    vi.resetModules();
    const restored = await import('../../src/renderer/securities/state');
    expect(restored.securities.active).toBe(false);
    expect(restored.activeSession()?.kimiSessionId).toBe('session-a');
  });

});
