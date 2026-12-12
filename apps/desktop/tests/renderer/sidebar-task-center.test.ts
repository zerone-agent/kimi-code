// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue';
import { expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';

const mainView = ref('chat');
const experimentalFlags = ref<Record<string, boolean>>({});
const openCapabilities = vi.fn();
vi.mock('@moonshot-ai/app-client/client', () => ({
  useKimiWebClient: () => ({ mainView, experimentalFlags, openCapabilities, flatSessions: ref([]), doneSessions: ref([]), backend: ref('local') }),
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
    SessionListPanel: { render: () => null },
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

it.each([undefined, false, true])('offers plugins with retired flag %s while retaining the original sidebar identity and actions', async (enabled) => {
  const host = document.createElement('div');
  const app = createApp({ render: () => h(Sidebar) }).use(createKimiI18n({ locale: 'en' }));
  document.body.append(host);
  experimentalFlags.value = enabled === undefined ? {} : { securities_workspace: enabled };
  app.mount(host);
  try {
    const actions = host.querySelector('.sidebar-actions')!;
    expect(host.querySelector('.ch-name')?.textContent).toBe('Kimi Code');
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
