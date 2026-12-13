<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { serverEndpointLabel } from '../api/config';
import {
  fetchDevBackendState,
  initialDevBackendState,
  shortOrigin,
  switchDevBackend,
  type BackendName,
  type DevBackendState,
} from '../api/devBackend';
import { logWarn } from '@moonshot-ai/app-core/lib';
import type { HostedChatSection } from '@moonshot-ai/app-core/lib';
import {
  openTabAttention,
  sessionDisplayStatus,
  canDropWorkspaceFolders,
  extractDroppedFolderPaths,
  looksLikeFolderDrag,
} from '@moonshot-ai/app-core/lib';
import { SearchSessionsDialog } from '@moonshot-ai/app-components';
import UpdateIndicator from './UpdateIndicator.vue';
import SecuritiesIcon from './securities/SecuritiesIcon.vue';
import WorkbenchNav from '../securities/WorkbenchNav.vue';
import { securities as workbenchState } from '../securities/state';
import DebugMenu from './DebugMenu.vue';
import UserMenu from './UserMenu.vue';
import HistoryNavButtons from './window/HistoryNavButtons.vue';
import { RcDeviceSwitcher, SessionListPanel, useAnchoredMenu } from '@moonshot-ai/app-components';
import { hasCustomTitleBar, hasDesktopBridge, isLinuxDesktop, isMacosDesktop } from '@moonshot-ai/app-core/lib';
import type { WorkspaceView } from '../types';
import { useVibrancy } from '../composables/useVibrancy';
import { useSessionMentions, useSidebarTabs } from '@moonshot-ai/app-core/composables';
import { resolvedBindingKeys, shortcutTooltip } from '../composables/useShortcuts';
import { canOpenDirectoryInNative, openDirectoryInNative } from '../lib/nativeOpenIn';
import { useKimiWebClient, type SidebarArea } from '@moonshot-ai/app-client/client';
import { sessionViewsStore, sessionsStore, workspacesStore } from '@moonshot-ai/app-client/stores';
import { track } from '@moonshot-ai/app-client/contracts';
import type { SessionCreatedSource } from '../../shared/track-events';
import { Icon, IconButton, Kbd, Menu, MenuItem, Pill, SegmentedControl } from '@moonshot-ai/app-ui';
import HostedChatNavigation from '../hostedChat/HostedChatNavigation.vue';
import HostedChatSidebarTabs from '../hostedChat/HostedChatSidebarTabs.vue';

const { t } = useI18n();

const { vibrancy } = useVibrancy();

const desktopBridge = hasDesktopBridge();
const isDev = import.meta.env.DEV && desktopBridge;
const devBackend = ref<DevBackendState | null>(isDev ? initialDevBackendState() : null);
if (isDev) {
  onMounted(async () => {
    const live = await fetchDevBackendState();
    if (live) devBackend.value = live;
  });
}
const endpoint = computed(() => {
  if (!isDev) return '';
  const current = devBackend.value?.current;
  return current ? shortOrigin(current) : serverEndpointLabel();
});
const backendNames: BackendName[] = ['default', 'multi'];
function presetUrl(name: BackendName): string {
  const url = devBackend.value?.presets[name] ?? '';
  return url ? shortOrigin(url) : '';
}
function isCurrentBackend(name: BackendName): boolean {
  const state = devBackend.value;
  return state !== null && state.current === state.presets[name];
}

withDefaults(
  defineProps<{
    colWidth?: number;
    collapsed?: boolean;
    dragging?: boolean;
    moving?: boolean;
  }>(),
  {
    colWidth: 240,
    collapsed: false,
    dragging: false,
    moving: false,
  },
);

const emit = defineEmits<{
  select: [selection: { sessionId: string; source: SessionCreatedSource }];
  create: [];
  openHostedChat: [id?: string];
  openHostedChatSection: [section: HostedChatSection];
  switchArea: [area: SidebarArea];
  openDashboard: [];
  openTaskCenter: [];
  openMeetings: [];
  openLibrary: [];
  createInWorkspace: [workspaceId: string];
  addWorkspace: [];
  editWorkspace: [workspace: WorkspaceView];
  addWorkspacePaths: [paths: string[]];
  generateTitle: [id: string, done: (title: string | null) => void];
  deleteWorkspace: [id: string];
  openSettings: [];
  openFeedback: [];
  login: [];
  collapse: [];
  navigate: [direction: 'back' | 'forward'];
}>();

const client = useKimiWebClient();
const showHostedChat = computed(() => !workbenchState.active && client.mainView.value === 'hostedChat');
const sessionViews = sessionViewsStore();
const workspaces = workspacesStore();
const sessionStore = sessionsStore();

const sessions = computed(() => sessionViews.sessionsForView);
const pinnedSessions = computed(() => sessionViews.pinnedSessions);
const pendingBySession = computed(() => sessionViews.pendingBySession);
const unreadBySession = computed(() => sessionViews.unreadBySession);
const workbenchRealTitles = computed(() => Object.fromEntries(client.sessions.value.map((session) => [session.id, session.title])));
const workbenchRealStatuses = computed(() => {
  const rows = new Map(sessions.value.map((session) => [session.id, session]));
  const ids = new Set([...rows.keys(), ...Object.keys(pendingBySession.value), ...Object.keys(unreadBySession.value)]);
  return Object.fromEntries([...ids].map((id) => {
    const session = rows.get(id);
    const pending = pendingBySession.value[id];
    return [id, sessionDisplayStatus({
      busy: session?.busy ?? false,
      unread: unreadBySession.value[id] ?? false,
      questionCount: pending?.questions ?? 0,
      approvalCount: pending?.approvals ?? 0,
      pendingInteraction: session?.pendingInteraction,
      lastTurnReason: session?.lastTurnReason,
    })];
  }));
});
const activeWorkspaceId = computed(() => ['dashboard', 'taskCenter', 'capabilities', 'meetings', 'library'].includes(client.mainView.value) ? null : workspaces.activeWorkspaceId);
const activeId = computed(() => ['dashboard', 'taskCenter', 'capabilities', 'meetings', 'library'].includes(client.mainView.value) ? '' : sessionStore.activeSessionId ?? '');
const flatSessions = client.flatSessions;
const doneSessions = client.doneSessions;
const backend = client.backend;

const panelRef = ref<InstanceType<typeof SessionListPanel> | null>(null);

const showSearch = ref(false);
const sessionSearchKeys = computed(() => resolvedBindingKeys('searchSessions'));
const newChatKeys = computed(() => resolvedBindingKeys('newSession'));
const settingsTooltip = computed(() => shortcutTooltip(t('settings.title'), 'openSettings'));
const collapseTooltip = computed(() => shortcutTooltip(t('sidebar.collapseSidebar'), 'toggleSidebar'));

function openSearch(): void {
  void client.loadAllSessions();
  showSearch.value = true;
}

function toggleSearch(): void {
  if (showSearch.value) {
    showSearch.value = false;
  } else {
    openSearch();
  }
}

function onSearchButtonClick(): void {
  track('action_invoked', { action: 'searchSessions', source: 'button' });
  openSearch();
}

const searchWorkspaces = computed(() => sessionViews.workspaceGroups.map((g) => g.workspace));

function onSearchSelectSession(sessionId: string): void {
  emit('select', { sessionId, source: 'search' });
  panelRef.value?.locateSession(sessionId);
}

function onSearchSelectWorkspace(workspaceId: string): void {
  panelRef.value?.locateWorkspace(workspaceId);
}

const statusTab = ref<'open' | 'done' | 'workspaces'>('open');

const { sidebarTabs } = useSidebarTabs();
const { sessionMentions } = useSessionMentions();
watch(sidebarTabs, (on) => {
  if (!on && statusTab.value !== 'open') statusTab.value = 'open';
});

const openAttention = computed(() =>
  openTabAttention(
    [...pinnedSessions.value, ...flatSessions.value].map((s) => ({
      busy: s.busy,
      unread: unreadBySession.value[s.id] ?? false,
      questionCount: pendingBySession.value[s.id]?.questions ?? 0,
      approvalCount: pendingBySession.value[s.id]?.approvals ?? 0,
      pendingInteraction: s.pendingInteraction,
      lastTurnReason: s.lastTurnReason,
    })),
  ),
);

const doneAttention = computed(() =>
  openTabAttention(
    doneSessions.value.map((s) => ({
      busy: s.busy,
      unread: unreadBySession.value[s.id] ?? false,
      questionCount: pendingBySession.value[s.id]?.questions ?? 0,
      approvalCount: pendingBySession.value[s.id]?.approvals ?? 0,
      pendingInteraction: s.pendingInteraction,
      lastTurnReason: s.lastTurnReason,
    })),
  ),
);

const TAB_ATTENTION_SWATCH = 'var(--color-accent)';

const statusTabOptions = computed(() => [
  {
    value: 'open',
    label: t('sidebar.tabOpen'),
    swatch: openAttention.value === null ? undefined : TAB_ATTENTION_SWATCH,
  },
  {
    value: 'done',
    label: t('sidebar.tabDone'),
    swatch: doneAttention.value === null ? undefined : TAB_ATTENTION_SWATCH,
  },
  { value: 'workspaces', label: t('sidebar.tabWorkspaces') },
]);

function setStatusTab(tab: string): void {
  if (!sidebarTabs.value) return;
  statusTab.value = tab as 'open' | 'done' | 'workspaces';
  if (tab === 'done') void client.ensureDoneSessions();
}

function selectSibling(delta: 1 | -1): void {
  const panel = panelRef.value;
  if (!panel) return;
  const ids = panel.getSiblingOrder();
  if (ids.length === 0) return;
  const currentId = statusTab.value === 'workspaces' ? (activeWorkspaceId.value ?? '') : activeId.value;
  const idx = ids.findIndex((id) => id === currentId);
  const nextIdx =
    idx === -1 ? (delta > 0 ? 0 : ids.length - 1) : (idx + delta + ids.length) % ids.length;
  const id = ids[nextIdx];
  if (id === undefined) return;
  if (statusTab.value === 'workspaces') {
    panel.expandGroupIfCollapsed(null);
    emit('createInWorkspace', id);
    return;
  }
  const wsId = panel.groupOfSession(id);
  panel.expandGroupIfCollapsed(wsId, id);
  emit('select', { sessionId: id, source: 'sidebar' });
}

function onSelectSession(sessionId: string): void {
  emit('select', { sessionId, source: 'sidebar' });
}

const canOpenWorkspaceDirectory = computed(() => canOpenDirectoryInNative());

async function onOpenWorkspaceDirectory(path: string): Promise<void> {
  const opened = await openDirectoryInNative(path);
  if (!opened) client.notify({ severity: 'warning', title: t('sidebar.openDirectoryFailed') });
}

function revealPinnedSection(): void {
  panelRef.value?.revealPinnedSection();
}

defineExpose({ openSearch, toggleSearch, isSearchOpen: () => showSearch.value, setStatusTab, selectSibling, revealPinnedSection });

const folderDropDepth = ref(0);
const folderDropActive = ref(false);

function folderDropReset(): void {
  folderDropDepth.value = 0;
  folderDropActive.value = false;
}

function onFolderDragEnter(event: DragEvent): void {
  if (!canDropWorkspaceFolders() || !looksLikeFolderDrag(event)) return;
  event.preventDefault();
  event.stopPropagation();
  folderDropDepth.value += 1;
  folderDropActive.value = true;
}

function onFolderDragOver(event: DragEvent): void {
  if (!canDropWorkspaceFolders() || !looksLikeFolderDrag(event)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
}

function onFolderDragLeave(event: DragEvent): void {
  if (!canDropWorkspaceFolders() || !looksLikeFolderDrag(event)) return;
  folderDropDepth.value = Math.max(0, folderDropDepth.value - 1);
  if (folderDropDepth.value === 0) folderDropActive.value = false;
}

function onFolderDrop(event: DragEvent): void {
  folderDropReset();
  if (!canDropWorkspaceFolders()) return;
  const paths = extractDroppedFolderPaths(event);
  if (paths.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  emit('addWorkspacePaths', paths);
}

const backendMenuRef = ref<InstanceType<typeof Menu> | null>(null);
const {
  open: backendMenuOpen,
  menuStyle: backendMenuStyle,
  toggleAnchored: toggleBackendMenuAnchored,
  close: closeBackendMenu,
} = useAnchoredMenu(backendMenuRef);

function toggleBackendMenu(e: MouseEvent): void {
  if (devBackend.value === null) return;
  void toggleBackendMenuAnchored(e, 'left');
}

async function chooseBackend(name: BackendName): Promise<void> {
  if (isCurrentBackend(name)) {
    closeBackendMenu();
    return;
  }
  const next = await switchDevBackend(name);
  if (next === null) {
    logWarn('[kimi-code] dev backend switch failed:', name);
    closeBackendMenu();
    return;
  }
  window.location.reload();
}
</script>

<template>
  <aside
    class="side yanxu-theme"
    :class="{
      'macos-desktop': isMacosDesktop,
      'custom-titlebar': hasCustomTitleBar,
      'history-nav': sessionMentions,
      vibrancy,
      collapsed,
      moving: moving && !dragging,
    }"
    :style="{ width: collapsed ? '0px' : colWidth + 'px' }"
  >
    <div
      class="col"
      :style="{ width: colWidth + 'px' }"
      @dragenter="onFolderDragEnter"
      @dragover="onFolderDragOver"
      @dragleave="onFolderDragLeave"
      @drop="onFolderDrop"
    >
      <div v-if="!hasCustomTitleBar" class="ch">
        <div class="ch-brand">
          <template v-if="!isMacosDesktop">
            <span class="ch-brand-mark" aria-hidden="true">研</span>
            <span class="ch-wordmark">
              <span class="ch-name">华泰研序</span>
              <span class="ch-subtitle">{{ t('onboarding.welcome.subtitle') }}</span>
            </span>
            <Pill
              v-if="isDev"
              class="ch-backend"
              :clickable="devBackend !== null"
              :title="t('sidebar.backendTitle', { backend, endpoint })"
              @click="toggleBackendMenu"
            >
              <span class="ch-backend-kind" :class="`is-${backend}`">{{ backend }}</span>
              <span class="ch-backend-ep"> · {{ endpoint }}</span>
              <Icon v-if="devBackend !== null" name="chevron-down" size="sm" />
            </Pill>
          </template>
        </div>
        <div class="ch-tail">
          <!-- Desktop-only 分叉块（与 UpdateIndicator 同块，docs/native-divergence.md）：
               统一的 debug 入口（原 Canary 徽章），
               dev / canary 构建才渲染。 -->
          <DebugMenu />
          <HistoryNavButtons v-if="isLinuxDesktop && sessionMentions" @navigate="emit('navigate', $event)" />
          <IconButton
            v-if="!isMacosDesktop"
            class="ch-collapse"
            size="sm"
            :label="t('sidebar.collapseSidebar')"
            :tooltip="collapseTooltip.text"
            :keys="collapseTooltip.keys"
            @click.stop="emit('collapse')"
          >
            <Icon name="panel-collapse" />
          </IconButton>
          <UpdateIndicator />
        </div>
      </div>

      <RcDeviceSwitcher />

      <HostedChatSidebarTabs
        :area="showHostedChat ? 'chat' : 'work'"
        @change="emit('switchArea', $event)"
      />
      <div class="sidebar-content">
        <HostedChatNavigation
          v-if="showHostedChat"
          :session-id="client.hostedChatId.value"
          :section="client.hostedChatSection.value"
          @open-session="emit('openHostedChat', $event)"
          @open-section="emit('openHostedChatSection', $event)"
        />

        <!-- Sidebar actions share one container so New chat and Search are true
             sibling controls. The optional workspace action occupies column 2. -->
        <div v-show="!showHostedChat" class="sidebar-actions">
          <button class="btn-new-chat" type="button" @click.stop="emit('create')">
            <Icon name="plus" />
            <span>{{ t('sidebar.newChat') }}</span>
            <Kbd :keys="newChatKeys" />
          </button>
          <button class="search" type="button" @click="onSearchButtonClick">
            <Icon class="search-icon" name="search" />
            <span class="search-input">{{ t('sidebar.search') }}</span>
            <Kbd :keys="sessionSearchKeys" />
          </button>
          <button class="dashboard-entry" type="button" :aria-current="client.mainView.value === 'taskCenter' ? 'page' : undefined" @click="emit('openTaskCenter')">
            <SecuritiesIcon name="checklist" /><span>{{ t('workspace.taskCenter.title') }}</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="client.mainView.value === 'dashboard' ? 'page' : undefined" @click="emit('openDashboard')">
            <SecuritiesIcon name="layout-dashboard" />
            <span>{{ t('workspace.market.dashboard') }}</span>
          </button>
          <button v-if="!desktopBridge" class="dashboard-entry" type="button" :aria-current="workbenchState.active ? 'page' : undefined" @click="workbenchState.active = true; workbenchState.selecting = true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
              <path d="M3 9a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9" />
              <path d="M8 7v-2a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2" />
            </svg>
            <span>工作台</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="client.mainView.value === 'meetings' ? 'page' : undefined" @click="emit('openMeetings')">
            <SecuritiesIcon name="meetings" />
            <span>{{ t('meeting.title') }}</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="client.mainView.value === 'library' ? 'page' : undefined" @click="emit('openLibrary')">
            <SecuritiesIcon name="knowledge" />
            <span>{{ t('library.title') }}</span>
          </button>
          <button class="dashboard-entry plugin-entry" type="button" :aria-current="client.mainView.value === 'capabilities' ? 'page' : undefined" @click="workbenchState.active = false; client.openCapabilities()">
            <SecuritiesIcon name="apps" /><span>插件</span>
          </button>
        </div>

        <!-- The 进行中 / 已完成 / 工作空间 tabs are the sidebar's top level when
             the 实验室 multi-tab toggle is on; the single-list form (toggle off)
             skips them and pins statusTab to 'open'. Flat/grouped is a display
             switch inside the two session tabs (the section label's switcher
             below). -->
        <div v-if="sidebarTabs && desktopBridge" v-show="!showHostedChat" class="status-tabs">
          <SegmentedControl
            class="status-seg"
            size="sm"
            :model-value="statusTab"
            :options="statusTabOptions"
            @update:model-value="setStatusTab"
          />
        </div>

        <WorkbenchNav v-if="!desktopBridge" v-show="!showHostedChat" :real-statuses="workbenchRealStatuses" :real-titles="workbenchRealTitles" />

        <SessionListPanel
          v-show="Boolean(desktopBridge) && !showHostedChat"
          ref="panelRef"
          :status-tab="statusTab"
          :can-edit-workspace="true"
          :workspace-hover-enabled="desktopBridge"
          :can-open-workspace-directory="canOpenWorkspaceDirectory"
          @open-workspace-directory="onOpenWorkspaceDirectory"
          @update:status-tab="setStatusTab"
          @select="onSelectSession"
          @create-in-workspace="(id) => emit('createInWorkspace', id)"
          @add-workspace="emit('addWorkspace')"
          @edit-workspace="emit('editWorkspace', $event)"
          @generate-title="(id, done) => emit('generateTitle', id, done)"
          @delete-workspace="(id) => emit('deleteWorkspace', id)"
        />

      </div>

      <!-- Footer: account area (user menu) pinned under the session list, with
           the settings entry pinned at its right edge. -->
      <div class="side-footer" :class="{ 'side-footer--shadowed': !showHostedChat && panelRef?.sessionsCanScrollDown }">
        <div class="side-footer-account">
          <UserMenu
            @login="emit('login')"
            @open-settings="emit('openSettings')"
            @open-feedback="emit('openFeedback')"
          />
        </div>
        <IconButton
          class="side-footer-settings"
          size="sm"
          :label="t('settings.title')"
          :tooltip="settingsTooltip.text"
          :keys="settingsTooltip.keys"
          @click.stop="emit('openSettings')"
        >
          <Icon name="settings" />
        </IconButton>
      </div>

      <!-- Folder-drop affordance (desktop only): shown while a folder drag
           hovers the sidebar. Purely visual (pointer-events none) — the
           handlers on .col receive the drop. Pure CSS show/hide like the
           composer's drop overlay (a <Transition> can strand an invisible
           node when the drag ends before the enter transition starts). -->
      <div class="folder-drop-overlay" :class="{ show: folderDropActive }" aria-hidden="true">
        <div class="folder-drop-card">
          <Icon name="folder" size="lg" />
          <span>{{ t('sidebar.dropToAddWorkspace') }}</span>
        </div>
      </div>
    </div>

    <!-- Dev backend switcher menu (position:fixed, anchored to the brand pill) -->
    <Transition name="ui-menu-pop">
      <Menu
        v-if="backendMenuOpen"
        ref="backendMenuRef"
        class="ui-menu-floating backend-menu"
        :style="backendMenuStyle"
        @click.stop
      >
        <MenuItem v-for="name in backendNames" :key="name" @click="chooseBackend(name)">
          <span class="section-menu-check">
            <Icon v-if="isCurrentBackend(name)" name="check" size="sm" />
          </span>
          <span class="backend-menu-name">{{ name }}</span>
          <span class="backend-menu-url">{{ presetUrl(name) }}</span>
        </MenuItem>
      </Menu>
    </Transition>
    <!-- Session search dialog (Cmd/Ctrl+K) -->
    <SearchSessionsDialog
      v-if="showSearch"
      :sessions="sessions"
      :workspaces="searchWorkspaces"
      :active-id="activeId"
      @select="onSearchSelectSession"
      @select-workspace="onSearchSelectWorkspace"
      @close="showSearch = false"
    />
  </aside>
</template>

<style scoped src="@moonshot-ai/app-components/sidebar-row-button.css"></style>
<style scoped src="@moonshot-ai/app-components/drop-card.css"></style>

<style scoped>


.side {
  --color-sidebar-bg: var(--color-surface);
  --color-selected: var(--color-accent-soft);
  --color-text-quaternary: var(--color-text-faint);
  background: var(--color-sidebar-bg);
  display: flex;
  flex-direction: row;
  justify-content: flex-end;
  overflow: hidden;
  min-width: 0;
  height: 100%;
  --sb-inset: 16px;
  --sb-pad-x: 28px;
  --sb-gutter: 16px;
  --sb-gap: 11px;
  --sb-action-inset: calc((max(var(--text-sm) * var(--leading-tight), var(--p-ic-md)) + 2 * var(--space-2) - var(--icon-button-sm)) / 2);
  --sb-hover: var(--color-hover);
  --sb-selected: var(--color-accent-soft);
  user-select: none;
}
.side :deep(:is(input, textarea, [contenteditable='true'])) {
  user-select: text;
}
.side.macos-desktop.vibrancy { background: var(--color-sidebar-tint, transparent); }
.side.macos-desktop.vibrancy .ch,
.side.macos-desktop.vibrancy .sidebar-actions,
.side.macos-desktop.vibrancy .side-footer {
  background: transparent;
}
.side.moving {
  transition: width var(--motion-layout), visibility var(--motion-layout);
}
.sidebar-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}
.sidebar-content :deep(.sessions) { min-height: 100px; }
.sidebar-content :deep(.sessions--collapsed) { min-height: 0; }
.sidebar-content :deep(.hosted-chat-nav) { flex: 1 0 auto; }
.sidebar-content :deep(.hosted-chat-nav-sessions) { overflow: visible; }

.side.moving .col {
  transition: width var(--motion-layout);
}
.side.collapsed {
  visibility: hidden;
}

.col {
  flex: none;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  border-right: var(--p-hairline) solid var(--color-line);
  container-type: inline-size;
  container-name: sidebar-col;
  position: relative;
}

.ch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 28px 16px 28px 24px;
  flex: none;
  width: 100%;
  box-sizing: border-box;
  container-type: inline-size;
  container-name: sidebar-header;
}
.side.macos-desktop .ch {
  padding-top: 12px;
  padding-bottom: 12px;
  padding-left: 80px;
  -webkit-app-region: drag;
}
.side.macos-desktop.history-nav .ch {
  padding-left: 168px;
}
.side.macos-desktop .ch-brand {
  display: none;
}
.side.macos-desktop .ch-tail {
  flex: 0 1 auto;
  max-width: calc(100% - 36px);
}
.ch-brand-mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 36px;
  border-radius: 7px;
  background: #ab392a;
  color: #fff;
  font-size: 19px;
  font-weight: 600;
}
.ch-wordmark {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.ch-subtitle {
  margin-top: 5px;
  color: var(--color-text-muted);
  font-size: 11px;
  line-height: 1.6;
  letter-spacing: .3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ch-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  flex: 1;
  user-select: none;
  touch-action: none;
}
.ch-tail {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  min-width: 0;
  margin-left: auto;
}
.ch-name {
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: .2px;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ch-backend {
  flex: none;
  min-width: 0;
  font-family: var(--font-ui);
}
.ch-backend-kind {
  font-family: inherit;
  font-weight: 500;
  color: var(--color-text-muted);
}
.ch-backend-kind.is-v2 {
  color: var(--color-accent);
}
.ch-backend-ep {
  font-family: inherit;
  color: var(--color-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
}

@container sidebar-col (max-width: 320px) {
  .ch-backend-ep { display: none; }
}
@container sidebar-col (max-width: 250px) {
  .ch { padding-right: 8px; gap: 4px; }
  .ch-tail { gap: 0; }
}

.sidebar-actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 3px var(--space-2);
  padding: 0 var(--sb-inset) 20px;
  flex: none;
  position: relative;
  z-index: 1;
  background: var(--color-sidebar-bg);
}
.side.custom-titlebar .sidebar-actions {
  padding-top: var(--space-2);
}

.btn-new-chat,
.dashboard-entry {
  grid-column: 1 / -1;
  min-height: 42px;
  padding: 10px 12px;
  border: none;
  border-radius: 7px;
  font-size: 14px;
  font-weight: 400;
  color: var(--color-text-muted);
}
.btn-new-chat {
  margin-bottom: 9px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.btn-new-chat:hover { background: var(--color-accent-hover); }
.dashboard-entry:hover { background: var(--sb-hover); color: var(--color-text); }
.btn-new-chat :deep(.ui-kbd) {
  color: inherit;
  background: rgb(255 255 255 / 12%);
  border: 1px solid rgb(255 255 255 / 20%);
  border-radius: 3px;
  font-size: 11px;
}
.btn-new-chat :deep(svg),
.dashboard-entry :deep(svg),
.search :deep(svg) { width: 20px; height: 20px; flex: none; }
.btn-new-chat svg,
.dashboard-entry svg { flex: none; }
.btn-new-chat span,
.dashboard-entry span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.btn-new-chat :deep(.ui-kbd) { margin-left: auto; }

.search :deep(.ui-kbd) {
  opacity: 0;
  transition: opacity var(--duration-base) var(--ease-out);
}
.search:hover :deep(.ui-kbd),
.search:focus-visible :deep(.ui-kbd) {
  opacity: 1;
}

.search {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: var(--sb-gap);
  width: 100%;
  margin: 0;
  min-height: 42px;
  padding: 10px 12px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.search:hover { background: var(--sb-hover); }
.search:focus-visible {
  background: var(--sb-hover);
  color: var(--color-text);
  outline: 2px solid var(--color-accent-bd);
  outline-offset: -2px;
}
.search-icon {
  flex: none;
  transform: translateY(-0.5px);
}
.search-input {
  flex: 1;
  min-width: 0;
  color: var(--color-text-muted);
  font-family: var(--font-ui);
  font-size: 14px;
  font-weight: 400;
  line-height: var(--leading-tight);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-tabs {
  padding: var(--space-2) var(--sb-inset) 0;
}
.status-seg {
  width: 100%;
  display: flex;
}
.status-seg :deep(.ui-seg__item) {
  flex: 1;
  min-width: 0;
  justify-content: center;
  padding: 0 var(--space-1);
  overflow: hidden;
}
.side.macos-desktop.vibrancy .status-seg {
  background: var(--color-selected);
}
.side.macos-desktop.vibrancy .status-seg :deep(.ui-seg__item.is-on) {
  background: color-mix(in srgb, var(--color-surface-raised) 72%, transparent);
}

.side-footer {
  flex: none;
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  margin: 0 16px;
  padding: 16px 6px;
  gap: 10px;
  border-top: var(--p-hairline) solid var(--color-line);
  background: var(--color-sidebar-bg);
}
.side-footer-account {
  flex: 1 1 auto;
  min-width: 0;
}
.side-footer-settings {
  flex: none;
}
.side-footer::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: var(--p-sidebar-seam-h);
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--duration-base) var(--ease-out);
  bottom: 100%;
  background:
    linear-gradient(to top, color-mix(in srgb, var(--color-text) 1.5%, transparent), transparent 35%),
    linear-gradient(to top, color-mix(in srgb, var(--color-text) 1%, transparent), transparent 65%),
    linear-gradient(to top, color-mix(in srgb, var(--color-text) 0.75%, transparent), transparent);
  transition-duration: var(--duration-slow);
}
.side-footer--shadowed::before { opacity: 1; }

.folder-drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-3);
  box-sizing: border-box;
  background: color-mix(in srgb, var(--color-sidebar-bg) 72%, transparent);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition:
    opacity var(--duration-base) ease,
    visibility var(--duration-base);
}
.folder-drop-overlay.show {
  opacity: 1;
  visibility: visible;
}
.folder-drop-card {
  max-width: 100%;
  box-sizing: border-box;
  padding: var(--space-4);
}
.folder-drop-card svg {
  flex: none;
}
.folder-drop-card span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.section-menu-check {
  display: inline-flex;
  flex: none;
  width: 14px;
}
.backend-menu-name {
  font-family: var(--font-mono);
  font-weight: 500;
}
.backend-menu-url {
  margin-left: 8px;
  font-family: var(--font-mono);
  color: var(--color-text-muted);
}
.sidebar-actions .dashboard-entry[aria-current='page'] {
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-weight: 600;
  border-radius: 7px;
}
.sidebar-actions .plugin-entry svg { width: 20px; height: 20px; flex: none; }

.side-footer :deep(.user-menu-trigger) { gap: 10px; padding: 0; font-size: 13px; font-weight: 400; }
.side-footer :deep(.ui-avatar) { width: 32px; height: 32px; border-radius: 9px; background: var(--color-accent-soft); color: var(--color-accent); }
.side-footer :deep(.user-menu-trigger > svg) { width: 32px; height: 32px; padding: 7px; border-radius: 9px; background: var(--color-accent-soft); color: var(--color-accent); }
.side :deep(.sb-sec-label) { padding: 0 8px 8px; font-size: 12px; font-weight: 400; color: var(--color-text-muted); text-transform: none; }
.side :deep(.sb-sec-fold) { opacity: 1; }
.side :deep(.sessions .se) { border-radius: 5px; font-size: 13px; }
.side :deep(.se.on) { color: var(--color-accent); }
.side :deep(.sessions .empty) { padding: 14px 8px; text-align: left; color: var(--color-text-faint); font-size: 12px; }
</style>
