// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';

const mainView = ref('chat');
const experimentalFlags = ref<Record<string, boolean>>({});
const openCapabilities = vi.fn();
vi.mock('@moonshot-ai/app-client/client', () => ({
  useKimiWebClient: () => ({ mainView, experimentalFlags, openCapabilities, sessions: ref([]), flatSessions: ref([]), doneSessions: ref([]), backend: ref('local'), hostedChatId: ref(undefined), hostedChatSection: ref(undefined) }),
  useWorkbenchClient: () => ({ openCapabilities, hostedChatId: ref(undefined), hostedChatSection: ref(undefined) }),
}));
vi.mock('@moonshot-ai/app-client/stores', () => ({
  sessionViewsStore: () => ({ sessionsForView: [], pinnedSessions: [], pendingBySession: {}, unreadBySession: {}, workspaceGroups: [] }),
  workspacesStore: () => ({ activeWorkspaceId: null }),
  sessionsStore: () => ({ activeSessionId: undefined }),
}));
vi.mock('@moonshot-ai/app-components', async importOriginal => {
  const actual = await importOriginal<typeof import('@moonshot-ai/app-components')>();
  return {
    ...actual,
    SessionListPanel: { render: () => h('section', { 'aria-label': '项目' }) },
    SearchSessionsDialog: { render: () => null },
    RcDeviceSwitcher: { render: () => null },
  };
});
vi.mock('../../src/renderer/components/UserMenu.vue', () => ({ default: { render: () => null } }));
vi.mock('../../src/renderer/components/DebugMenu.vue', () => ({ default: { render: () => null } }));
vi.mock('../../src/renderer/components/UpdateIndicator.vue', () => ({ default: { render: () => null } }));
vi.mock('../../src/renderer/composables/useShortcuts', () => ({
  resolvedBindingKeys: () => [],
  shortcutTooltip: (text: string) => ({ text, keys: [] }),
}));

import Sidebar from '../../src/renderer/components/Sidebar.vue';
import { securities as workbenchState } from '../../src/renderer/securities/state';

it('opens the securities workbench from desktop Work and hides it in Chat', async () => {
  vi.stubGlobal('kimiDesktop', {});
  mainView.value = 'meetings';
  experimentalFlags.value = {};
  workbenchState.active = false;
  workbenchState.selecting = false;
  const host = document.createElement('div');
  const app = createApp({ render: () => h(Sidebar, {
    onSwitchArea: (area: 'work' | 'chat') => { workbenchState.active = false; mainView.value = area === 'chat' ? 'hostedChat' : 'chat'; },
  }) }).use(createKimiI18n({ locale: 'en' }));
  document.body.append(host);
  app.mount(host);
  try {
    expect(host.querySelector('section[aria-label="项目"]')).toBeNull();
    const entry = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === '工作台');
    expect(entry).toBeDefined();
    const previous = host.querySelector('.sidebar-actions [aria-current="page"]');
    expect(previous).not.toBeNull();
    expect(previous).not.toBe(entry);
    entry!.click();
    await nextTick();
    expect(workbenchState.active).toBe(true);
    expect(workbenchState.selecting).toBe(true);
    expect([...host.querySelectorAll('.sidebar-actions [aria-current="page"]')]).toEqual([entry]);
    workbenchState.active = false;
    workbenchState.selecting = false;
    const workbench = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('我的工作台'));
    expect(workbench).toBeDefined();
    expect(getComputedStyle(workbench!.closest('section')!).display).not.toBe('none');
    workbench!.click();
    await nextTick();
    expect(workbenchState.active).toBe(true);
    expect(workbenchState.selecting).toBe(true);
    const chat = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Chat');
    expect(chat).toBeDefined();
    chat!.click();
    await nextTick();
    expect(host.querySelector('nav[aria-label="Chat"]')).not.toBeNull();
    expect(getComputedStyle(workbench!.closest('section')!).display).toBe('none');
    const work = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Work');
    expect(work).toBeDefined();
    work!.click();
    await nextTick();
    expect(getComputedStyle(workbench!.closest('section')!).display).not.toBe('none');
  } finally {
    app.unmount();
    host.remove();
    mainView.value = 'chat';
    experimentalFlags.value = {};
    workbenchState.active = false;
    workbenchState.selecting = false;
    vi.unstubAllGlobals();
  }
});

it.each([undefined, false])('opens Hosted Chat with retired flag %s', async (enabled) => {
  const host = document.createElement('div');
  const switchArea = vi.fn((area: 'work' | 'chat') => {
    mainView.value = area === 'chat' ? 'hostedChat' : 'chat';
  });
  const app = createApp({ render: () => h(Sidebar, { onSwitchArea: switchArea }) }).use(createKimiI18n({ locale: 'en' }));
  document.body.append(host);
  experimentalFlags.value = enabled === undefined ? {} : { hosted_chat: enabled };
  app.mount(host);
  try {
    const chat = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Chat');
    expect(chat).toBeDefined();
    chat!.click();
    await nextTick();
    expect(switchArea).toHaveBeenCalledWith('chat');
    expect(host.querySelector('nav[aria-label="Chat"]')).not.toBeNull();
    const work = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Work');
    expect(work).toBeDefined();
    work!.click();
    await nextTick();
    expect(switchArea).toHaveBeenLastCalledWith('work');
    expect(host.querySelector('nav[aria-label="Chat"]')).toBeNull();
  } finally {
    app.unmount();
    host.remove();
    mainView.value = 'chat';
    experimentalFlags.value = {};
  }
});

it('offers the task center without a project or conversation and marks the global page active', async () => {
  const host = document.createElement('div');
  const open = vi.fn();
  const app = createApp({ render: () => h(Sidebar, { onOpenTaskCenter: open }) }).use(createKimiI18n({ locale: 'en' }));
  document.body.append(host);
  app.mount(host);
  try {
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Task Center');
    expect(button).toBeDefined();
    button!.click();
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith();
    mainView.value = 'taskCenter';
    await nextTick();
    expect(button!.getAttribute('aria-current')).toBe('page');
  } finally {
    app.unmount();
    host.remove();
    mainView.value = 'chat';
  }
});

it.each([undefined, false, true])('offers plugins with retired flag %s with the Yanxu identity and existing actions', async (enabled) => {
  const host = document.createElement('div');
  const app = createApp({ render: () => h(Sidebar) }).use(createKimiI18n({ locale: 'en' }));
  document.body.append(host);
  experimentalFlags.value = enabled === undefined ? {} : { securities_workspace: enabled };
  app.mount(host);
  try {
    const actions = host.querySelector('.sidebar-actions')!;
    expect(host.querySelector('.ch-name')?.textContent).toBe('华泰研序');
    expect(host.querySelector('.securities-brand-name')).toBeNull();
    expect(host.querySelector('.securities-side')).toBeNull();
    expect(actions.textContent).toContain('New Session');
    expect(actions.textContent).toContain('Search');
    expect(actions.textContent).toContain('插件');
    const plugins = [...actions.querySelectorAll('button')].find(
      item => item.textContent?.trim() === '插件',
    );
    expect(plugins).toBeDefined();
    workbenchState.active = true;
    await nextTick();
    plugins!.click();
    expect(openCapabilities).toHaveBeenCalledOnce();
    expect(workbenchState.active).toBe(false);
  } finally {
    app.unmount();
    host.remove();
    experimentalFlags.value = {};
    workbenchState.active = false;
    openCapabilities.mockReset();
  }
});
