<script setup lang="ts">
import { useSessionViews } from '@moonshot-ai/app-client/composables';
import { computed, onMounted, ref } from 'vue';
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
  sessionDisplayStatus,
  canDropWorkspaceFolders,
  extractDroppedFolderPaths,
  looksLikeFolderDrag,
} from '@moonshot-ai/app-core/lib';
import { SearchSessionsDialog } from '@moonshot-ai/app-components';
import UpdateIndicator from './UpdateIndicator.vue';
import SecuritiesIcon from './securities/SecuritiesIcon.vue';
import WorkbenchNav from '../securities/WorkbenchNav.vue';
import { activeSession as activeWorkbenchSession, securities as workbenchState } from '../securities/state';
import DebugMenu from './DebugMenu.vue';
import UserMenu from './UserMenu.vue';
import HistoryNavButtons from './window/HistoryNavButtons.vue';
import { RcDeviceSwitcher, SessionListPanel, useAnchoredMenu } from '@moonshot-ai/app-components';
import type { WorkspaceView } from '../types';
import { hasCustomTitleBar, hasDesktopBridge, isLinuxDesktop, isMacosDesktop } from '@moonshot-ai/app-core/lib';
import { useSessionMentions } from '@moonshot-ai/app-core/composables';
import { resolvedBindingKeys, shortcutTooltip } from '../composables/useShortcuts';
import { useKimiWebClient, useWorkbenchClient, type SidebarArea } from '@moonshot-ai/app-client/client';
import { sessionViewsStore, sessionsStore, workspacesStore } from '@moonshot-ai/app-client/stores';
import { track } from '@moonshot-ai/app-client/contracts';
import type { SessionCreatedSource } from '../../shared/track-events';
import { Icon, IconButton, Kbd, Menu, MenuItem, Pill } from '@moonshot-ai/app-ui';
import HostedChatNavigation from '../hostedChat/HostedChatNavigation.vue';
import HostedChatSidebarTabs from '../hostedChat/HostedChatSidebarTabs.vue';

const { t } = useI18n();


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

const props = withDefaults(
  defineProps<{
    workbenchWorkspaceIds?: ReadonlySet<string>;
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
  generateTitle: [id: string, done: (title: string | null) => void];
  deleteWorkspace: [id: string];
  addWorkspacePaths: [paths: string[]];
  openSettings: [];
  openFeedback: [];
  login: [];
  collapse: [];
  navigate: [direction: 'back' | 'forward'];
}>();

const client = useKimiWebClient();
const workbenchClient = useWorkbenchClient();
const visibleMainView = computed(() => workbenchState.active ? 'workbench' : client.mainView.value);
const workbenchEntryCurrent = computed(() => visibleMainView.value === 'workbench' && (workbenchState.selecting || !activeWorkbenchSession()));
const showHostedChat = computed(() => visibleMainView.value === 'hostedChat');
const sessionViews = sessionViewsStore();
const workspaces = workspacesStore();
const sessionStore = sessionsStore();

const { sessionsForView: sessions, pendingBySession, workspaceGroups } = useSessionViews();

const unreadBySession = computed(() => sessionViews.unreadBySession);
const workbenchRealTimes = computed(() => Object.fromEntries(sessions.value.map((session) => [session.id, session.time])));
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
const activeId = computed(() => ['dashboard', 'taskCenter', 'capabilities', 'meetings', 'library'].includes(client.mainView.value) ? '' : sessionStore.activeSessionId ?? '');
const backend = client.backend;


const showSearch = ref(false);
const { sessionMentions } = useSessionMentions();
const sessionSearchKeys = computed(() => resolvedBindingKeys('searchSessions'));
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

const searchWorkspaces = computed(() => workspaceGroups.value.map((g) => g.workspace));
const hasProjects = computed(() => searchWorkspaces.value.some(ws => !props.workbenchWorkspaceIds?.has(ws.id)));

function onSearchSelectSession(sessionId: string): void {
  emit('select', { sessionId, source: 'search' });
}

function onSearchSelectWorkspace(workspaceId: string): void {
  client.openWorkspace(workspaceId);
}

defineExpose({ openSearch, toggleSearch, isSearchOpen: () => showSearch.value });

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
          :session-id="workbenchClient.hostedChatId.value"
          :section="workbenchClient.hostedChatSection.value"
          @open-session="emit('openHostedChat', $event)"
          @open-section="emit('openHostedChatSection', $event)"
        />

        <div v-show="!showHostedChat" class="sidebar-actions">
          <button class="btn-new-chat" type="button" @click.stop="emit('create')">
            <Icon name="plus" />
            <span>{{ t('sidebar.newChat') }}</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="workbenchEntryCurrent ? 'page' : undefined" @click="workbenchState.active = true; workbenchState.selecting = true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
              <path d="M3 9a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9" />
              <path d="M8 7v-2a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2" />
            </svg>
            <span>工作台</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="visibleMainView === 'taskCenter' ? 'page' : undefined" @click="emit('openTaskCenter')">
            <SecuritiesIcon name="checklist" /><span>{{ t('workspace.taskCenter.title') }}</span>
          </button>
          <button class="dashboard-entry plugin-entry" type="button" :aria-current="visibleMainView === 'capabilities' ? 'page' : undefined" @click="workbenchState.active = false; workbenchClient.openCapabilities()">
            <SecuritiesIcon name="apps" /><span>插件</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="visibleMainView === 'dashboard' ? 'page' : undefined" @click="emit('openDashboard')">
            <SecuritiesIcon name="layout-dashboard" />
            <span>{{ t('workspace.market.dashboard') }}</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="visibleMainView === 'meetings' ? 'page' : undefined" @click="emit('openMeetings')">
            <SecuritiesIcon name="meetings" />
            <span>{{ t('meeting.title') }}</span>
          </button>
          <button class="dashboard-entry" type="button" :aria-current="visibleMainView === 'library' ? 'page' : undefined" @click="emit('openLibrary')">
            <SecuritiesIcon name="knowledge" />
            <span>{{ t('library.title') }}</span>
          </button>
          <button class="search" type="button" @click="onSearchButtonClick">
            <Icon class="search-icon" name="search" />
            <span class="search-input">{{ t('sidebar.search') }}</span>
            <Kbd :keys="sessionSearchKeys" />
          </button>
        </div>

        <WorkbenchNav v-show="!showHostedChat" :desktop="desktopBridge" :real-times="workbenchRealTimes" :real-statuses="workbenchRealStatuses" :real-titles="workbenchRealTitles" />
        <SessionListPanel
          v-if="hasProjects && !showHostedChat"
          status-tab="open"
          :excluded-workspace-ids="workbenchWorkspaceIds"
          :can-edit-workspace="true"
          :workspace-hover-enabled="desktopBridge"
          @select="emit('select', { sessionId: $event, source: 'sidebar' })"
          @create-in-workspace="emit('createInWorkspace', $event)"
          @add-workspace="emit('addWorkspace')"
          @edit-workspace="emit('editWorkspace', $event)"
          @generate-title="(id, done) => emit('generateTitle', id, done)"
          @delete-workspace="emit('deleteWorkspace', $event)"
        />
      </div>

      <!-- Footer: account area (user menu) pinned under the session list, with
           the settings entry pinned at its right edge. -->
      <div class="side-footer">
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
  --sb-button-height: 36px;
  --sb-button-radius: 10px;
  --sb-button-row-gap: 1px;
  --sb-action-inset: calc((max(var(--text-sm) * var(--leading-tight), var(--p-ic-md)) + 2 * var(--space-2) - var(--icon-button-sm)) / 2);
  --sb-hover: var(--color-hover);
  --sb-selected: var(--color-accent-soft);
  user-select: none;
}
.side :deep(:is(input, textarea, [contenteditable='true'])) {
  user-select: text;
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
  min-height: var(--panel-head-h, 48px);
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
  gap: var(--sb-button-row-gap) var(--space-2);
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
.dashboard-entry,
.search {
  grid-column: 1 / -1;
  min-height: var(--sb-button-height);
  box-sizing: border-box;
  padding: 6px 12px;
  border: none;
  border-radius: var(--sb-button-radius);
  font-size: 14px;
  font-weight: 400;
  color: var(--color-text-muted);
}
.btn-new-chat {
  margin-bottom: 7px;
  background: var(--color-accent);
  color: var(--color-text-on-accent);
}
.btn-new-chat:hover { background: var(--color-accent-hover); }
.dashboard-entry:hover { background: var(--sb-hover); color: var(--color-text); }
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

.search :deep(.ui-kbd) {
  opacity: 0;
  transition: opacity var(--duration-base) var(--ease-out);
}
.search:hover :deep(.ui-kbd),
.search:focus-visible :deep(.ui-kbd) {
  opacity: 1;
}

.search {
  display: flex;
  align-items: center;
  gap: var(--sb-gap);
  width: 100%;
  margin: 0;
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
}
.sidebar-actions .plugin-entry svg { width: 20px; height: 20px; flex: none; }

.side-footer :deep(.user-menu-trigger) { gap: 10px; padding: 0; font-size: 13px; font-weight: 400; }
.side-footer :deep(.ui-avatar) { width: 32px; height: 32px; border-radius: 9px; background: var(--color-accent-soft); color: var(--color-accent); }
.side-footer :deep(.user-menu-trigger > svg) { width: 32px; height: 32px; padding: 7px; border-radius: 9px; background: var(--color-accent-soft); color: var(--color-accent); }
.side :deep(.sb-sec-label) { padding: 0 8px 8px; font-size: 12px; font-weight: 400; color: var(--color-text-muted); text-transform: none; }
.side :deep(.sb-sec-fold) { opacity: 1; }
.side :deep(.se) {
  display: flex;
  flex-direction: column;
  justify-content: center;
  box-sizing: border-box;
  min-height: var(--sb-button-height);
  border-radius: var(--sb-button-radius);
  font-size: 13px;
}
.side :deep(.sessions .se + .se),
.side :deep(.sessions .se.flat + .se.flat) { margin-top: var(--sb-button-row-gap); }
.side :deep(.pinned--workspace .pin-row + .pin-row) { padding-top: var(--sb-button-row-gap); }
.side :deep(.se.on) { color: var(--color-accent); }
.side :deep(.sessions .empty) { padding: 14px 8px; text-align: left; color: var(--color-text-faint); font-size: 12px; }
</style>
