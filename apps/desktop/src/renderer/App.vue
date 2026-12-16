<script setup lang="ts">
import { browserCommandTakesControl, createBrowserCommandGate, prepareBrowserExecution } from './lib/browserExecutionReadiness';
import { createBrowserUiCommandQueue, createBrowserUiRequestTracker } from './lib/browserUiCommandQueue';
import { observeBrowserPermissions } from './lib/browserPermissions';
import { browserApprovalBrowserIds, observeBrowserPageDialogs } from './lib/browserPageDialogs';
import { watchBrowserControlPresentation } from './lib/browserControlPresentation';
import { showBrowserTab, openBrowserLinkTab } from './lib/browserTabVisibility';
import { browserControlOutOfView, createBrowserLiveView } from './lib/browserLiveView';
import { browserFaviconSignature, createBrowserFaviconSource } from './lib/browserFavicons';
import {
  assetReferenceFile,
  captureQuoteSource,
  commandArgumentText,
  commandPromptContent,
  composerSnapshotFromMetadata,
  createAppViewportVarsWriter,
  hasMeetingContent,
  knowledgeAtPrompt,
  meetingReferenceFile,
  openFileAttachment,
  PANEL_QUOTE_CONTAINER,
  restoreSendDraftAtOrigin,
  skillActivationArgs,
  sweepPendingQuotes,
  type MeetingItem,
  type SelectionActionPayload,
} from '@moonshot-ai/app-client/lib';
import type { AppAdvisorTaskBinding, AppAdvisorTaskTarget, TaskSessionSource } from '@moonshot-ai/app-core/api';
import { setBrowserSeeThroughCovered } from './lib/browserSeeThrough';
import type { ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';
import { BrowserFaviconSourceKey, BrowserLiveViewKey, BrowserReceiptReaderKey, ComposerBrowserReferenceHostKey, ComposerNativeMenuHostKey } from '@moonshot-ai/app-components';
import { registerBrowserOverlayMenu } from './lib/browserOverlayMenu';
import { createBrowserAnnotationHost } from './lib/browserAnnotationHost';
import type { BrowserAnnotationContextRequest } from '../shared/browser-annotation';
import { useMenuDragRegions } from './composables/useMenuDragRegions';
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch, watchEffect } from 'vue';
import { useTerminalActivity } from './composables/useTerminalActivity';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { OpenMarketCardKey, OpenScheduledTaskKey } from '@moonshot-ai/app-client/contracts';
import WorkspaceTaskCenterView from './components/WorkspaceTaskCenterView.vue';
import WorkspaceTaskProject from './components/WorkspaceTaskProject.vue';
import WorkspaceDashboardView from './components/WorkspaceDashboardView.vue';
import MeetingView from './components/MeetingView.vue';
import LibraryView from './components/LibraryView.vue';
import SecuritiesCapabilities from './components/securities/SecuritiesCapabilities.vue';
import { refreshSecurities, useSecurities } from './components/securities/useSecurities';
import type { SecuritiesSkill } from './components/securities/catalog';
import Sidebar from './components/Sidebar.vue';
import HostedChatView from './hostedChat/HostedChatView.vue';
import HostedChatCredentialsSettings from './hostedChat/HostedChatCredentialsSettings.vue';
import HostedChatPluginsView from './hostedChat/HostedChatPluginsView.vue';
import HostedChatInspirationView from './hostedChat/HostedChatInspirationView.vue';
import type { HostedInspirationCard } from './hostedChat/defaults';
import { hostedSessions, refreshHostedSessions } from './hostedChat/api';
import { createHostedChatSetup } from './hostedChat/setup';
import ReplyResults from './securities/ReplyResults.vue';
import SecuritiesWorkbench from './securities/Workbench.vue';
import { activeDesk as activeSecuritiesDesk, activeSession as activeSecuritiesSession, bindKimiSession, newSession as newSecuritiesSession, openSession as openSecuritiesSession, openWorkbenchBuilder, createDesk as createSecuritiesDesk, nextWorkbenchName, preferredWorkbench, restoreWorkbenchConversation, makeId as makeSecuritiesId, securities as workbenchState, WorkbenchModeKey, type Desk as SecuritiesDesk, type Material as SecuritiesMaterial, type Role as SecuritiesRole, type Session as SecuritiesSession } from './securities/state';
import { marketEvidence } from './securities/market';
import { prompts } from './securities/roleTasks';
import { marketBriefPrompt } from './securities/recommendations';
import { copyWorkbenchDraft, provisionKey, readPendingProvision } from './securities/provisioning';
import { useWorkbenchProjects } from './securities/useWorkbenchProjects';
import { activateRealSession, completedTask, citedSources, replyDrafts, formatMaterialQuote, materialsInComposer, realReplyCandidate, reportReviewReadiness, workbenchDraftScope } from './securities/real-session';
import { ResizeHandle } from '@moonshot-ai/app-components';
import ConversationPane from './components/chat/ConversationPane.vue';
import PanelTabs from './components/panel/PanelTabs.vue';
import { focusAfterTabClose, focusClosedPanelToggle } from './components/panel/tabCloseFocus';
import { SessionAdminView, useSessionAdminBatch } from '@moonshot-ai/app-components';
import { SelectionActionBubble } from '@moonshot-ai/app-components';
import { MediaLightbox } from '@moonshot-ai/app-components';
import { FileContextMenuHost } from '@moonshot-ai/app-components';
import { ModelSwitchConfirmDialog } from '@moonshot-ai/app-components';
import LoginDialog from './components/dialogs/LoginDialog.vue';
import GlobalFeedbackDialog from './components/feedback/GlobalFeedbackDialog.vue';
import { DesktopFeedbackKey, useDesktopFeedback, type GlobalFeedbackTarget } from './composables/useDesktopFeedback';
import ScreenshotGuidanceDialog from './components/dialogs/ScreenshotGuidanceDialog.vue';
import ForcedUpgradeDialog from './components/ForcedUpgradeDialog.vue';
import BusinessMembershipRevokedDialog from './components/BusinessMembershipRevokedDialog.vue';
import { ErrorBoundary } from '@moonshot-ai/app-components';
import SettingsDialog from './components/settings/SettingsDialog.vue';
import UpdateDialog from './components/UpdateDialog.vue';
import PrPreviewModal from './components/PrPreviewModal.vue';
import { usePrPreview } from './composables/usePrPreview';
import { AddWorkspaceDialog, WorkspaceEditDialog } from '@moonshot-ai/app-components';
import { CliSessionImportDialog, ConfirmDialogHost, LinkCardHost, PastedTextDialog, WorktreeManageDialogHost, mountLinkCard, openPastedTextDialog, usePastedTextStats, type CliSessionImportDialogTrack } from '@moonshot-ai/app-components';
import BrowserOverlayConfirmHost from './components/browser-overlay/BrowserOverlayConfirmHost.vue';
import BrowserOverlayHostConfirm from './components/browser-overlay/BrowserOverlayHostConfirm.vue';
import { StatusPanel } from '@moonshot-ai/app-components';
import { MobileTopBar } from '@moonshot-ai/app-components';
import MobileSwitcherSheet from './components/mobile/MobileSwitcherSheet.vue';
import MobileSettingsSheet from './components/mobile/MobileSettingsSheet.vue';
import OnboardingWizard from './components/onboarding/OnboardingWizard.vue';
import { GlobalLoading } from '@moonshot-ai/app-components';
import { getDeviceApi, useKimiWebClient, promptAttachmentToTurnAttachment, turnFileContentFetcher } from '@moonshot-ai/app-client/client';
import { sessionViewsStore, workspacesStore, modelsStore, notificationsStore, authStore, agentRunsSsoStore, sessionsStore, warningsStore, filesStore, permissionsStore, enableSessionRating, modelSwitchConfirmStore, effortSwitchStore, hostsStore, uiPreferencesStore, promptStore, libraryStore, meetingsStore } from '@moonshot-ai/app-client/stores';
import { FetchTurnFileContentKey, InsertPathMentionKey, ModelDisplayKey, OpenWithDefaultAppKey, ResolveSwarmMembersKey, RevealInFolderKey, SelectionContextMenuKey, SessionRatingKey, SubagentEffortKey } from '@moonshot-ai/app-client/contracts';
import { OpenFileLinkKey, OpenHtmlFileInPanelKey, OpenLocalHtmlFileKey, OpenMarkdownImageKey, OpenSessionLinkKey, OpenSidebarBrowserUrlKey, ResolveImageKey } from '@moonshot-ai/app-core/contracts';
import { getKimiWebApi } from './api';
import { useConfirmDialog, useSelectionQuoteBubble, useUpdateStatus } from '@moonshot-ai/app-client/composables';
import { runComposerMenuEdit } from '@moonshot-ai/app-composer/runtime';
import { startMentionTooltip } from '@moonshot-ai/app-composer/transcript';
import type { AttachmentEntry } from '@moonshot-ai/app-composer/features/attachment';
import type { ColorScheme, FontScale, PromptAttachment, PromptEnvelope, ChatGateVerdict } from '@moonshot-ai/app-client/client';
import type { OpenMediaRequest, ToolMedia, TurnAttachment, WorkspaceView } from './types';
import { usePageTitle } from '@moonshot-ai/app-client/composables';
import { useSidebarLayout, useViewportWidth } from '@moonshot-ai/app-client/composables';
import { usePanelTabs } from '@moonshot-ai/app-client/composables';
import { panelApiKey, type PanelApi, type BrowserTabPayload, type BtwTabPayload, type CompactionTabPayload, type FileTabPayload, type TermTabPayload, type TurnDiffTabPayload, DRAFT_CONTEXT_KEY_PREFIX } from '@moonshot-ai/app-client/panel';
import { useIsMobile } from '@moonshot-ai/app-client/composables';
import type { FilePreviewRequest, SwarmMember } from '@moonshot-ai/app-core/client';
import { collectTurnAttachmentImages } from '@moonshot-ai/app-core/client';
import ServerAuthDialog from './components/ServerAuthDialog.vue';
import { getCredential, initServerAuth, isAbsoluteLocalPath, onAuthRequired, pathRelativeTo, resolveLocalPath } from '@moonshot-ai/app-core/lib';
import { clearEmbeddedServerCredential } from './lib/embeddedServerAuth';
import { pickWorkspaceDirectoryWithFallback } from './lib/nativeWorkspacePicker';
import type { AppConfig, OAuthRegion, ThinkingLevel } from './api/types';
import { effectiveThinkingLevel } from '@moonshot-ai/app-core/lib';
import { isPurePreviewFile, modelDisplayName, subagentEffortSuffix } from '@moonshot-ai/app-core/lib';
import { stripSkillPrefix, skillCommandArgs } from '@moonshot-ai/app-core/lib';
import { TOWER_STATUS_PROMPT, TOWER_TEARDOWN_PROMPT } from '@moonshot-ai/app-core/lib';
import { useContextInspector, useSessionMentions } from '@moonshot-ai/app-core/composables';
import { sessionDisplayStatus, type SessionDisplayStatus, type TaskCenterTarget } from '@moonshot-ai/app-core/lib';
import { Icon, IconButton, installImeCompositionLatch, StatusDot } from '@moonshot-ai/app-ui';
import { hasCustomTitleBar, hasDesktopBridge, isMacosDesktop, isWindowsDesktop } from '@moonshot-ai/app-core/lib';
import CustomTitleBar from './components/window/CustomTitleBar.vue';
import HistoryNavButtons from './components/window/HistoryNavButtons.vue';
import TerminalDropZone from './components/terminal/TerminalDropZone.vue';
import TerminalPanel from './components/terminal/TerminalPanel.vue';
import TerminalResizeHandle from './components/terminal/TerminalResizeHandle.vue';
import { selectContentsOf } from '@moonshot-ai/app-core/lib';
import { useFullscreen } from './composables/useFullscreen';
import { usePanelExpandedEscape } from './composables/usePanelExpandedEscape';
import { useLayoutMotion } from './composables/useLayoutMotion';
import { useNativeTerminal, nativeTerminalDraftKey } from './composables/useNativeTerminal';
import { selectAllTerminalIn } from './composables/terminalInstances';
import { runWhenInitialized, useTrayAttention } from './composables/useTrayAttention';
import { useJumpList } from './composables/useJumpList';
import { useVibrancy } from './composables/useVibrancy';
import { useQuitConfirm } from './composables/useQuitConfirm';
import {
  canUseNativeBrowser,
  getLocalFileBrowserBridge,
  getNativeBrowserAutomationBridge,
  getNativeBrowserBridge,
} from './lib/nativeBrowser';
import { createLocalHtmlOpener, createLocalPagesCapability, localHtmlLinkHandler, openFileOrLocalHtml, reportLocalHtmlOpenFailure } from './lib/localHtmlFiles';
import { observeDesktopFailureToasts } from './lib/desktopFailureToasts';
import { getBrowserReceiptBridge } from './lib/browserReceipts';
import { canUseBrowserOverlayDialog } from './lib/browserOverlayDialog';
import { matchShortcutAction, shortcutTooltip, terminalPassesChordToPty } from './composables/useShortcuts';
import { OpenShortcutSettingsKey } from './lib/shortcutSettings';
import type { ShortcutActionId } from '../shared/action-ids';
import { useAppDialogs, useCliSessionImportNotice, useDebugContextOverlay, useWorkspaceFolderPicker } from '@moonshot-ai/app-client/composables';
import { useWorkspaceTrust } from '@moonshot-ai/app-client/composables';
import { useDeviceFs, useSessionViews, useWorkspaceViews } from '@moonshot-ai/app-client/composables';
import { isHistoryNavigationAction, shortcutActionById } from './lib/keymap';
import {
  canOpenInNative,
  listNativeOpenInApps,
  openInAppIcon,
  openInNativeApp,
} from './lib/nativeOpenIn';
import { OpenInServiceKey, type OpenInService } from '@moonshot-ai/app-client/contracts';
import { resolveOpenInTarget, useDefaultOpenInTarget } from '@moonshot-ai/app-components';
import { track } from './lib/track';
import { watchStartupMilestones } from './lib/startupMilestones';
import { openUpgrade, resolveUpgradeRegion, setUpgradeRegionProbe } from '@moonshot-ai/app-core/lib';
import { setSessionIntent } from './lib/session-intent';
import type { SessionCreatedSource } from '../shared/track-events';
import { isAppActionId, type AppActionId } from '../shared/action-ids';
import { createBrowserId } from '../shared/browser';
import type { BrowserUiCommandRequest, BrowserUiState } from '../shared/browser-automation';
import type { BrowserSettingsSection } from '../shared/browser-data';

clearEmbeddedServerCredential(window.location.search);
initServerAuth();
{
  const startupCredential = getCredential();
  if (startupCredential !== undefined) {
    const bridge = (
      window as { kimiDesktop?: { updateServerCredential?: (token: string) => Promise<void> } }
    ).kimiDesktop;
    void bridge?.updateServerCredential?.(startupCredential);
  }
}
let offAuthRequired: (() => void) | null = null;

useMenuDragRegions();
const client = useKimiWebClient();
const updateTracker = useUpdateStatus();
const prPreview = usePrPreview();
const desktopBridge = hasDesktopBridge();
const { sessionMentions } = useSessionMentions();
const sessionViews = sessionViewsStore();
provide(ComposerNativeMenuHostKey, { register: registerBrowserOverlayMenu });
const browserAnnotationHost = createBrowserAnnotationHost({
  context: () => JSON.stringify([client.activeSessionId.value, client.activeWorkspaceId.value]),
  t: (key, values) => t(key, values ?? {}),
  notify: (message) => client.notify({ severity: 'warning', title: message }),
  revealBrowser: (browserId) => {
    const target = panel.panelTabs.value.find((tab) => tab.type === 'browser' && (tab.payload as BrowserTabPayload).browserId === browserId);
    if (target === undefined) return false;
    panel.activateTab(target.id);
    return true;
  },
});
if (browserAnnotationHost !== null) provide(ComposerBrowserReferenceHostKey, browserAnnotationHost);
const browserReceiptBridge = getBrowserReceiptBridge();
if (browserReceiptBridge !== null) provide(BrowserReceiptReaderKey, (sessionId, receiptId) => browserReceiptBridge.browserReadReceipt(sessionId, receiptId));
const browserFaviconBridge = getNativeBrowserBridge();
const browserFavicons = browserFaviconBridge === null ? null : createBrowserFaviconSource(() => browserFaviconBridge.browserGetData());
if (browserFavicons !== null) provide(BrowserFaviconSourceKey, browserFavicons);
const releaseBrowserAnnotationRequest = (window as { kimiDesktop?: { onBrowserAnnotationRequested?: (cb: (request: BrowserAnnotationContextRequest) => void) => () => void } }).kimiDesktop?.onBrowserAnnotationRequested?.((request) => {
  if (!panel.panelTabs.value.some((tab) => tab.type === 'browser' && (tab.payload as BrowserTabPayload).browserId === request.browserId)) return;
  void browserAnnotationHost?.beginPick(request.browserId, request.targetId);
});
const releaseBrowserOpenLinkRequest = (window as { kimiDesktop?: { onBrowserOpenLinkRequested?: (cb: (request: { browserId: string; url: string; background?: boolean }) => void) => () => void } }).kimiDesktop?.onBrowserOpenLinkRequested?.((request) => {
  const bridge = getNativeBrowserBridge();
  if (bridge) void openBrowserLinkTab(panel, request.browserId, request.url, (id, url) => bridge.browserNavigate(id, url), request.background === true).catch(error => console.error('Could not open browser link', error));
});
onUnmounted(() => releaseBrowserOpenLinkRequest?.());
const releaseBrowserCloseRequest = (window as { kimiDesktop?: { onBrowserCloseRequested?: (cb: (browserId: string) => void) => () => void } }).kimiDesktop?.onBrowserCloseRequested?.((browserId) => {
  const owner = panel.browserTabOwner(browserId);
  if (owner) panel.closeSessionBrowserTab(owner.sessionId, owner.tabId);
});
onUnmounted(() => releaseBrowserCloseRequest?.());
watch(() => [client.activeSessionId.value, client.activeWorkspaceId.value], () => browserAnnotationHost?.cancelAll());
onUnmounted(() => { releaseBrowserAnnotationRequest?.(); browserAnnotationHost?.dispose(); });
provide(ResolveImageKey, client.resolveImageUrl);
provide(RevealInFolderKey, (path: string) => {
  if (canOpenInNative() && (isMacosDesktop || isWindowsDesktop)) {
    return openInNativeApp(isMacosDesktop ? 'finder' : 'explorer', path);
  }
  const cwd = client.status.value.cwd;
  const rel = cwd ? pathRelativeTo(path, cwd) : null;
  if (rel !== null) return client.revealWorkspaceFile(rel);
  const absolute = path.startsWith('/') || path.startsWith('\\\\') || /^[a-zA-Z]:[\\/]/.test(path);
  return absolute ? Promise.resolve(false) : client.revealWorkspaceFile(path);
});
provide(OpenWithDefaultAppKey, canOpenInNative() ? (path: string) => openInNativeApp('system', path) : undefined);
provide(InsertPathMentionKey, (path: string, kind: 'file' | 'folder') => {
  conversationPaneRef.value?.insertComposerPathMention(path, kind);
});
provide(
  ResolveSwarmMembersKey,
  (toolCallId: string): SwarmMember[] => client.swarmMembersByToolCallId.value.get(toolCallId) ?? [],
);
provide(ModelDisplayKey, (alias: string | undefined): string | undefined =>
  modelDisplayName(alias, client.models.value),
);
const { t, locale } = useI18n();
onUnmounted(observeDesktopFailureToasts(client.notify, t));
provide(FetchTurnFileContentKey, turnFileContentFetcher(() => client.activeSessionId.value || undefined));
provide(SubagentEffortKey, (effort: string | undefined): string | undefined =>
  subagentEffortSuffix(effort),
);
const { confirm, confirmWithCheckbox, isConfirmOpen, settle: settleConfirm, busy: confirmBusy } = useConfirmDialog();

const workspaces = workspacesStore();
const scheduledTaskTarget = ref<Extract<TaskCenterTarget, { taskId: string }>>();
provide(OpenScheduledTaskKey, (sessionId, taskId) => {
  const source = client.taskSourceForSession(sessionId);
  if (!source || client.mainView.value !== 'chat' || client.activeSessionId.value !== sessionId) {
    client.notify({ severity: 'warning', title: t('workspace.taskCenter.sourceChanged') });
    return;
  }
  scheduledTaskTarget.value = { ...source, taskId };
});
watch([client.activeSessionId, client.mainView], () => { scheduledTaskTarget.value = undefined; });
function openScheduledTaskDetail(target: TaskCenterTarget) {
  if (target.taskId) scheduledTaskTarget.value = target;
}
async function openTaskConversation(source: TaskSessionSource, anchor?: { turnNumber?: number; toolId?: string; compose?: boolean }) {
  scheduledTaskTarget.value = undefined;
  const { sessionId } = source;
  const generation = await client.openTaskConversation(source, anchor?.compose === true);
  if (!anchor || generation === undefined || client.mainView.value !== 'chat' || client.activeSessionId.value !== sessionId) return;
  const current = () => generation === client.sessionNavigationGeneration() && client.mainView.value === 'chat' && client.activeSessionId.value === sessionId;
  await client.whenMainConversationLoaded(sessionId);
  await nextTick();
  if (!current()) return;
  if (anchor.compose) conversationPaneRef.value?.focusComposer();
  else if (!(await conversationPaneRef.value?.locateTaskRecord(sessionId, anchor, current)) && current()) {
    client.notify({ severity: 'warning', title: t('workspace.taskCenter.notFound') });
  }
}
const nonChatViews = new Set(['dashboard', 'taskCenter', 'capabilities', 'meetings', 'library', 'hostedChat']);
const showChatPanels = computed(() => workbenchState.active ? workbenchPanelReady.value : !nonChatViews.has(client.mainView.value));
const workbenchSharedRequest = ref(0);
const workbenchRef = ref<InstanceType<typeof SecuritiesWorkbench> | null>(null);
const hostedChatSection = client.hostedChatSection;
const hostedChatNeedsTopDrag = computed(() => isMacosDesktop && !isMobile.value && (
  !client.hostedChatId.value || hostedChatSection.value === 'plugins' || hostedChatSection.value === 'inspiration'
));
const hostedChatSetup = createHostedChatSetup(t);
const hostedChatSettingsRequested = ref(false);
function useHostedInspiration(prompt: string, card: HostedInspirationCard): void {
  hostedChatSetup.useInspiration(prompt, card);
  client.openHostedChat();
}
const mobileViewLabel = computed(() => {
  if (workbenchState.active) return workbenchState.selecting ? '工作台' : workbenchState.builder ? '工作台构建者' : activeSecuritiesDesk()?.name ?? '工作台';
  if (showChatPanels.value) return '';
  if (client.mainView.value === 'taskCenter') return t('workspace.taskCenter.title');
  if (client.mainView.value === 'capabilities') return '插件';
  if (client.mainView.value === 'hostedChat') {
    return hostedChatSection.value ? t(`hostedChat.sections.${hostedChatSection.value}`) : t('hostedChat.chatTab');
  }
  return t('workspace.market.dashboard');
});
watch(client.initialized, (ready) => { if (ready) void refreshHostedSessions().catch(() => undefined); }, { immediate: true });
const showNativeWorkbench = computed(() => workbenchState.active && !workbenchState.selecting && Boolean(activeSecuritiesSession()));
const workbenchOptions = computed(() => workbenchState.desks.filter(desk => !desk.archived).map((desk) => ({ id: desk.id, name: desk.name })));
const securitiesDraftScope = computed(() => {
  const session = activeSecuritiesSession();
  return session ? workbenchDraftScope(session) : undefined;
});
const workbenchSnapshot = ref<{ scope: string | undefined; snapshot: ComposerDocumentSnapshot } | null>(null);
const currentWorkbenchMaterials = computed(() => {
  const session = activeSecuritiesSession();
  const expectedScope = securitiesDraftScope.value ?? session?.kimiSessionId;
  if (!session || !workbenchSnapshot.value || workbenchSnapshot.value.scope !== expectedScope) return [];
  return materialsInComposer(workbenchSnapshot.value.snapshot, session.materialCatalog ?? []);
});
watch(() => activeSecuritiesSession()?.id, () => { workbenchSnapshot.value = null; }, { flush: 'sync' });
function handleWorkbenchSnapshot(payload: { scope: string | undefined; snapshot: ComposerDocumentSnapshot }): void {
  const session = activeSecuritiesSession();
  if (!showNativeWorkbench.value || !session || payload.scope !== (securitiesDraftScope.value ?? session.kimiSessionId)) return;
  workbenchSnapshot.value = payload;
  if (session.advisorDraftTask && conversationPaneRef.value?.isComposerEmpty()) delete session.advisorDraftTask;
}
function removeWorkbenchMaterial(material: SecuritiesMaterial): void {
  const quote = formatMaterialQuote(material);
  if (!conversationPaneRef.value?.removeComposerQuote(quote.source, quote.text)) {
    client.notify({ severity: 'warning', title: '无法移除资料，请在输入框中重试。' });
  }
}
const workbenchProjects = useWorkbenchProjects(
  computed(() => client.initialized.value && client.connection.value === 'connected'),
  title => client.notify({ severity: 'warning', title }),
  () => client.mainView.value === 'chat' && !client.activeSessionId.value && client.draftEntry.value !== 'workspace',
);
if (desktopBridge) {
  watch([client.activeSessionId, client.mainView, workbenchProjects.ready], ([sessionId, view]) => {
    if (sessionId && view === 'chat') restoreWorkbenchConversation(sessionId);
  }, { immediate: true });
}
const creatingWorkbench = ref(false);
const createWorkbenchError = ref('');
const workbenchWorkspaceIds = computed(() => {
  if (!desktopBridge) return new Set<string>();
  const ids = new Set(workspaces.workspaces.filter(ws => ws.securitiesWorkbenchRole).map(ws => ws.id));
  for (const desk of workbenchState.desks) {
    if (desk.workspaceId) ids.add(desk.workspaceId);
  }
  return ids;
});
const projectConversation = computed(() => {
  const id = client.activeWorkspaceId.value;
  return desktopBridge && client.mainView.value === 'chat' && !workbenchState.active && id !== null && !workbenchWorkspaceIds.value.has(id) &&
    (client.draftEntry.value === 'workspace' || Boolean(client.activeSessionId.value));
});
const workbenchDraftHome = computed(() => desktopBridge && client.mainView.value === 'chat' &&
  !client.activeSessionId.value && !workbenchState.active && !projectConversation.value);
const defaultWorkbench = computed(() => preferredWorkbench(workbenchState.desks, workbenchState.defaultDeskId));
const draftWorkbench = computed(() => workbenchDraftHome.value ? defaultWorkbench.value : undefined);
const createWorkbenchOnSubmit = computed(() =>
  workbenchDraftHome.value && workbenchProjects.ready.value && workbenchOptions.value.length === 0,
);
const workbenchSubmitBlockedReason = computed(() => {
  if (!desktopBridge || projectConversation.value || (showNativeWorkbench.value && activeSecuritiesDesk()?.workspaceId)) return;
  if (creatingWorkbench.value) return '正在创建工作台…';
  if (draftWorkbench.value || createWorkbenchOnSubmit.value) return;
  return '请先选择工作台';
});

async function createWorkbench(role: SecuritiesRole, name: string, legacy?: { deskId: string; sessionId: string }, blank = false, automatic = false): Promise<SecuritiesDesk | undefined> {
  if (creatingWorkbench.value) return;
  creatingWorkbench.value = true;
  createWorkbenchError.value = '';
  try {
    if (!navigator.locks) throw new Error('浏览器不支持工作台创建锁，请使用支持 Web Locks 的浏览器。');
    return await navigator.locks.request('kimi-securities-workbench-provision', { ifAvailable: !automatic }, async (lock) => {
      if (!lock) throw new Error('另一个页面正在创建工作台，请等待完成后再试。');
      if (automatic && !workbenchDraftHome.value) return;
      const existing = readPendingProvision(localStorage);
      if (automatic && !existing) {
        await workbenchProjects.restore(() => workbenchDraftHome.value);
        if (!workbenchDraftHome.value) return;
        if (workbenchOptions.value.length) {
          return workbenchState.desks.find(desk => desk.blank && !desk.archived);
        }
      }
      const requestedName = legacy ? name : nextWorkbenchName(name);
      if (existing && (Boolean(existing.blank) !== blank || existing.role !== role || (existing.name !== name && existing.name !== requestedName) || existing.legacyDeskId !== legacy?.deskId || existing.legacySessionId !== legacy?.sessionId)) {
        throw new Error(`请先选择「${existing.name}」对应岗位并使用原名称，恢复上次未完成的创建。`);
      }
      const input = existing ?? { id: makeSecuritiesId(), role, name: requestedName, ...(blank ? { blank: true } : {}), ...(legacy ? { legacyDeskId: legacy.deskId, legacySessionId: legacy.sessionId } : {}) };
      const record = await workbenchProjects.provision({
        storage: localStorage,
        onWorkspace: (workspace) => workspaces.upsertWorkspacePreserveOrder(workspace),
        onSession: (session) => sessionsStore().upsertSessionSorted(session),
      }, input);
      if (!record.workspaceId || !record.root || !record.sessionId) throw new Error('工作台创建未完成，已保留恢复记录。');
      let existingDesk = workbenchState.desks.find((desk) => desk.workspaceId === record.workspaceId);
      if (record.legacyDeskId) {
        const legacyDesk = workbenchState.desks.find((desk) => desk.id === record.legacyDeskId);
        const legacySession = legacyDesk?.sessions.find((item) => item.id === record.legacySessionId);
        if (!legacyDesk || !legacySession || (legacyDesk.workspaceId && legacyDesk.workspaceId !== record.workspaceId) || (legacySession.kimiSessionId && legacySession.kimiSessionId !== record.sessionId)) {
          throw new Error('原工作台或草稿已变化，创建记录已保留，请先核对。');
        }
        copyWorkbenchDraft(localStorage, legacySession.id, record.sessionId, legacySession.input);
        legacyDesk.binding = { workspaceId: record.workspaceId, creationId: record.id, anchorId: record.sessionId };
        legacyDesk.workspaceId = record.workspaceId;
        legacyDesk.workspaceRoot = record.root;
        if (record.advisorProjectReady) legacyDesk.advisorProjectReady = true;
        legacySession.kimiSessionId = record.sessionId;
      } else if (!existingDesk) {
        const prior = { active: workbenchState.active, selecting: workbenchState.selecting, deskId: workbenchState.deskId, sessionId: workbenchState.sessionId };
        existingDesk = createSecuritiesDesk(record.role, record.name, { workspaceId: record.workspaceId, workspaceRoot: record.root, sessionId: record.sessionId, creationId: record.id, ...(record.advisorProjectReady ? { advisorProjectReady: true } : {}) });
        if (record.blank) existingDesk.blank = true;
        if (automatic || !prior.active || !prior.selecting) Object.assign(workbenchState, prior);
      }
      localStorage.setItem('kimi-securities-workbench-demo-v1', JSON.stringify(workbenchState));
      localStorage.removeItem(provisionKey);
      return existingDesk;
    });
  } catch (error) {
    createWorkbenchError.value = error instanceof Error ? error.message : '工作台创建失败，请重试。';
    return undefined;
  } finally {
    creatingWorkbench.value = false;
  }
}
async function createWorkbenchFromPreset(role: SecuritiesRole, name: string, blank?: boolean, customize?: boolean, source?: NonNullable<SecuritiesDesk['customWorkbenchSource']>): Promise<void> {
  const desk = await createWorkbench(role, name, undefined, blank);
  if (!customize || !desk || activeSecuritiesDesk()?.id !== desk.id) return;
  if (source) desk.customWorkbenchSource = source;
  const session = activeSecuritiesSession();
  if (session) openWorkbenchBuilder(desk, session);
}

function bindLegacyWorkbench(): void {
  const desk = activeSecuritiesDesk();
  const session = activeSecuritiesSession();
  if (!desk || !session || desk.workspaceId || desk.sessions.some((item) => item.kimiSessionId)) return;
  void createWorkbench(desk.role, desk.name, { deskId: desk.id, sessionId: session.id });
}
const workbenchChatReady = ref(false);
const readyWorkbenchSessionId = ref('');
const pendingWorkbenchTasks = ref<Array<{ sessionId: string; prompt: string; advisorTask?: AppAdvisorTaskBinding }>>([]);
const pendingWorkbenchOrigin = ref<{ sessionId: string; turnId: string } | null>(null);
function handleWorkbenchOrigin(payload: { sessionId: string; turnId: string }): void {
  pendingWorkbenchOrigin.value = payload;
}
watch([pendingWorkbenchOrigin, workbenchChatReady, () => activeSecuritiesSession()?.kimiSessionId], async ([target, ready, sessionId]) => {
  if (!target || !ready) return;
  if (sessionId !== target.sessionId) { pendingWorkbenchOrigin.value = null; return; }
  try {
    await client.whenMainConversationLoaded(target.sessionId);
    await nextTick();
    if (pendingWorkbenchOrigin.value !== target || activeSecuritiesSession()?.kimiSessionId !== target.sessionId) return;
    const found = await conversationPaneRef.value?.revealWorkbenchTurn(target.turnId);
    if (pendingWorkbenchOrigin.value !== target) return;
    pendingWorkbenchOrigin.value = null;
    if (!found) client.notify({ severity: 'warning', title: '未找到生成回复，请检查原会话是否仍然可用。' });
  } catch {
    if (pendingWorkbenchOrigin.value !== target) return;
    pendingWorkbenchOrigin.value = null;
    client.notify({ severity: 'warning', title: '无法打开生成回复，请检查原会话是否仍然可用。' });
  }
}, { flush: 'post' });

const workbenchReportError = ref('');
const selectedReportSources = new Map<string, Set<string>>();
watch(() => [workbenchState.deskId, workbenchState.sessionId], () => { workbenchReportError.value = ''; });
let workbenchActivation = 0;
let workbenchActivationResult: Promise<void> | undefined;
let pendingWorkbenchSession: SecuritiesSession | undefined;
watch(
  () => [showNativeWorkbench.value, workbenchState.deskId, workbenchState.sessionId, client.connection.value, client.initialized.value, activeSecuritiesDesk()?.workspaceId, activeSecuritiesSession()?.kimiSessionId] as const,
  ([visible, deskId, sessionId]) => {
    workbenchActivationResult = activateWorkbenchConversation(visible, deskId, sessionId);
  },
  { immediate: true },
);

async function activateWorkbenchConversation(visible: boolean, deskId: string, sessionId: string): Promise<void> {
  const activation = ++workbenchActivation;
  workbenchChatReady.value = false;
  readyWorkbenchSessionId.value = '';
  const session = activeSecuritiesSession();
  if (!visible || !session || !client.initialized.value || client.connection.value !== 'connected') return;
  if (session.kimiSessionId) {
    const restored = promptStore().restoreWorkbenchQueue(session.kimiSessionId);
    if (restored === 'invalid' || restored === 'conflict' || restored === 'unavailable') {
      client.notify({ severity: 'warning', title: '暂停队列未能恢复，请检查浏览器存储；原有记录未覆盖。' });
    }
  }
  const current = () => activation === workbenchActivation && showNativeWorkbench.value && workbenchState.deskId === deskId && workbenchState.sessionId === sessionId;
  try {
    const desk = activeSecuritiesDesk();
    if (desk && !desk.workspaceId && !session.kimiSessionId) {
      const ids = desk.sessions.flatMap((item) => item.kimiSessionId ? [item.kimiSessionId] : []);
      const workspace = await workbenchProjects.resolveLegacy(ids);
      if (!current()) return;
      desk.workspaceId = workspace.id;
      desk.workspaceRoot = workspace.root;
      try {
        localStorage.setItem('kimi-securities-workbench-demo-v1', JSON.stringify(workbenchState));
      } catch {
        delete desk.workspaceId;
        delete desk.workspaceRoot;
        throw new Error('无法保存旧工作台的项目关联，原会话和草稿已保留。');
      }
      workspaces.upsertWorkspacePreserveOrder(workspace);
    }
    if (desk?.workspaceId && !visibleWorkspaceIds.value.has(desk.workspaceId)) {
      const available = await workbenchProjects.getWorkspaces();
      if (!current()) return;
      const workspace = available.find((item) => item.id === desk.workspaceId);
      if (!workspace) throw new Error('工作台项目不可用。');
      workspaces.upsertWorkspacePreserveOrder(workspace);
    }
    if (desk?.workspaceId && session.kimiSessionId) {
      const actual = await workbenchProjects.getSession(session.kimiSessionId);
      if (actual.workspaceId !== desk.workspaceId) throw new Error('工作台会话的项目归属不一致。');
      if (!current()) return;
    }
    if (desktopBridge && desk?.binding && desk.binding.workspaceId === desk.workspaceId) {
      const project = workspaces.workspaces.find(item => item.id === desk.binding?.workspaceId);
      if (project?.kind === 'managed' && !project.hostId && project.root === desk.workspaceRoot && project.additionalDirs.length === 0) {
        const trust = await client.ensureWorkspaceTrust(project.id);
        if (!current()) return;
        if (trust.status !== 'success' || !trust.trusted) {
          const anchor = await workbenchProjects.getSession(desk.binding.anchorId);
          if (!current()) return;
          if (anchor.workspaceId !== project.id || anchor.workbenchCreationId !== desk.binding.creationId) {
            throw new Error('工作台绑定无法验证，请检查项目关联。');
          }
          const granted = await client.trustWorkspace(project.id);
          if (!current()) return;
          if (granted.status !== 'success' || !granted.trusted) throw new Error('无法信任工作台项目，请重试。');
        }
      }
    }
    const ready = await activateRealSession(session, {
      select: async (id) => { await client.selectSession(id, { source: 'sidebar' }); },
      openDraft: () => desk?.workspaceId ? client.openWorkspaceDraft(desk.workspaceId, { entry: 'newChat' }) : client.openNewSessionDraft(),
      activeId: () => client.activeSessionId.value,
      current,
    });
    if (current()) {
      readyWorkbenchSessionId.value = ready ? session.id : '';
      workbenchChatReady.value = ready;
    }
  } catch (error) {
    if (current()) client.notify({ severity: 'warning', title: error instanceof Error ? error.message : '工作台会话或所属项目无法打开，请检查项目与会话关联。' });
  }
}

provide(OpenMarketCardKey, (workspaceId, cardId) => {
  if (!visibleWorkspaceIds.value.has(workspaceId) || client.activeWorkspaceId.value !== workspaceId) {
    client.notify({ severity: 'warning', title: t('workspace.market.unavailable') });
    return;
  }
  panel.openTab('dashboard', { workspaceId, cardId });
});
const {
  activeWorkspaceId,
  visibleWorkspace,
  visibleWorkspaceIds,
  activePanelRoot,
  isLocalWorkspace,
  defaultCreateHostId,
  removeWorkspaceMessage,
} = useWorkspaceViews();
const { browseFs, searchFs, getFsHome, mkdirFs, fetchWorkspaceProjectConfigDirs } = useDeviceFs();
const {
  mobileWorkspaceGroups,
  pinnedSessions,
  attentionBySession,
  attentionByWorkspace,
  activeLastTurnReason,
  activeSessionTitle,
} = useSessionViews();
const { models, activeModels } = storeToRefs(modelsStore());
const { pending: modelSwitchConfirmPending } = storeToRefs(modelSwitchConfirmStore());
const { pending: effortSwitchConfirmPending } = storeToRefs(effortSwitchStore());
const { notifyEnabled, notifySound, notifyPermission } = storeToRefs(notificationsStore());
const { setNotifyEnabled, setNotifySound } = notificationsStore();
const { signedIn, managedProviderStatus, managedUserInfo } = storeToRefs(authStore());
const { signedIn: agentRunsSignedIn } = storeToRefs(agentRunsSsoStore());
const agentRunsSsoEnabled = computed(() => client.experimentalFlags.value['agentruns_sso'] === true);
const { synced: uiPreferencesSynced } = storeToRefs(uiPreferencesStore());
const {
  activeSessionId,
  status,
  mainView,
  initialized,
  connectIssue,
  bootStage,
  bootRetries,
  planMode,
  planArmed,
  swarmMode,
  goalMode,
  thinking,
  working,
  queued,
  pendingQuestionActions,
  pendingApprovalActions,
  loadMoreMessagesError,
  sessionCost,
  config,
  serverVersion,
  colorScheme,
  fontScale,
  flatSessions,
  flatSessionsHasMore,
  flatSessionsLoadingMore,
  setThinking,
  togglePlanMode,
  toggleGoalMode,
  toggleSwarmMode,
  setPermission,
  renameSession,
  regenerateSessionTitle,
  archiveSessionWithToast,
  deleteSessionWithToast,
  loadMoreSessions,
  ensureFlatSessions,
  loadMoreFlatSessions,
  createWorkspace,
  saveWorkspace,
  openNewSessionDraft,
  openMostRecentWorkspaceByRoot,
  getUsage,
} = client;
watchStartupMilestones(initialized, bootStage);

const isMobile = useIsMobile();
provide(WorkbenchModeKey, computed(() => isMobile.value ? null : workbenchRef.value?.switchWorkbenchMode ?? null));

const isFullscreen = useFullscreen();

const { vibrancy } = useVibrancy();

const terminalStore = useNativeTerminal();
const terminalOpen = terminalStore.open;
const terminalEverOpened = ref(terminalOpen.value);
watch(terminalOpen, (isOpen) => {
  if (isOpen) terminalEverOpened.value = true;
});
const terminalCwd = computed(() => activePanelRoot.value);
function terminalBucketKey(sessionId: string, workspaceId: string | null): string {
  return sessionId === '' ? nativeTerminalDraftKey(workspaceId) : sessionId;
}

watch(
  () => [client.activeSessionId.value, client.activeWorkspaceId.value] as const,
  ([sessionId, workspaceId]) => {
    const promotion = client.getDraftPromotion();
    if (sessionId !== '' && promotion?.sessionId === sessionId) {
      terminalStore.migrateDraftTo(nativeTerminalDraftKey(promotion.workspaceId), sessionId);
    }
    terminalStore.switchSession(terminalBucketKey(sessionId, workspaceId));
  },
  { immediate: true },
);

useTrayAttention(client);

useJumpList(client, (payload) => {
  if (payload.action === 'pr-preview') {
    prPreview.openModal(String(payload.pr));
    return;
  }
  runWhenInitialized(client.initialized, () => {
    if (payload.action === 'new-chat') {
      setSessionIntent('jump_list');
      handleCreateSession();
    } else if (payload.action === 'open-session') {
      void client.openSessionLink(payload.sessionId, 'deep_link');
    } else {
      void openWorkspaceByRoot(payload.root, payload.newChat);
    }
  });
});

  const activeDisplayStatus = computed<SessionDisplayStatus>(() => {
  const id = client.activeSessionId.value;
  const session = client.sessions.value.find((s) => s.id === id);
  return sessionDisplayStatus({
    busy: session?.busy ?? false,
    unread: client.unreadBySession.value[id ?? ''] ?? false,
    questionCount: client.questions.value.length,
    approvalCount: client.pendingApprovals.value.length,
    pendingInteraction: session?.pendingInteraction,
    lastTurnReason: activeLastTurnReason.value ?? undefined,
  });
});

usePageTitle({
  title: () => desktopBridge || client.documentBaseTitle.value === 'Kimi Code' ? '华泰研序' : client.documentBaseTitle.value,
  animateFavicon: false,
});

const statusPanelModel = computed(() =>
  client.models.value.find((m) => m.id === client.status.value.modelId),
);
const statusPanelThinking = computed<ThinkingLevel>(() =>
  effectiveThinkingLevel(statusPanelModel.value, client.thinking.value),
);

let appHeightRaf = 0;
const writeAppViewportVars = createAppViewportVarsWriter(document.documentElement.style);
function setAppHeight(): void {
  const vv = window.visualViewport;
  writeAppViewportVars({ height: vv?.height ?? window.innerHeight, top: vv?.offsetTop ?? 0 });
}
function syncAppHeight(): void {
  if (appHeightRaf) return;
  appHeightRaf = requestAnimationFrame(() => {
    appHeightRaf = 0;
    setAppHeight();
  });
}

setUpgradeRegionProbe(() => client.getOAuthRegion());
function refreshUpgradeRegion(): void {
  void resolveUpgradeRegion(() => client.getOAuthRegion());
}

onMounted(() => {
  offAuthRequired = onAuthRequired(() => {
    authRequired.value = true;
    client.clearDangerousBypassAuth();
  });
  void client.load();
  refreshUpgradeRegion();
  setAppHeight();
  window.visualViewport?.addEventListener('resize', syncAppHeight);
  window.visualViewport?.addEventListener('scroll', syncAppHeight);
  window.addEventListener('storage', refreshSecurities);
  window.addEventListener('resize', syncAppHeight);
  window.addEventListener('resize', onTerminalWindowResize);
  window.addEventListener('keydown', onShortcutKeydown);
  window.addEventListener('mouseup', onHistoryMouseButton);
  offMenuAction =
    (window as { kimiDesktop?: { onMenuAction?: (cb: (id: string) => void) => () => void } })
      .kimiDesktop?.onMenuAction?.((menuId) => {
      if (menuId === 'open-update-dialog') {
        updateTracker.openDialog();
        return;
      }
      if (menuId === 'close-panel-tab') {
        if (!showChatPanels.value) return runShortcutAction('closeSessionView', 'menu');
        if (anyOverlayOpen.value) return;
        if (panel.panelVisible.value && panel.activeTabId.value) {
          if (panelTabsRef.value?.requestClose) void panelTabsRef.value.requestClose('close', panel.activeTabId.value);
          else panel.closeTab(panel.activeTabId.value);
        }
        else window.close();
        return;
      }
      if (menuId === 'browser-reload' || menuId === 'browser-new-tab' || menuId === 'browser-focus-address') {
        if (!showChatPanels.value || anyOverlayOpen.value) return;
        const action = menuId === 'browser-reload' ? 'reload' : menuId === 'browser-new-tab' ? 'new-tab' : 'focus-address';
        void (async () => {
          const handled = await panelTabsRef.value?.browserShortcut(action);
          if (!handled && action === 'reload') window.location.reload();
        })().catch((error: unknown) => client.notify({ severity: 'warning', title: error instanceof Error ? error.message : String(error) }));
        return;
      }
      if (menuId === 'select-all') {
        track('action_invoked', { action: 'select-all', source: 'menu' });
        selectAllFromMenu();
        return;
      }
      if (menuId === 'undo' || menuId === 'redo') {
        undoRedoFromMenu(menuId);
        return;
      }
      if (menuId === 'retry-connection') {
        track('action_invoked', { action: 'retry-connection', source: 'menu' });
        return;
      }
      if (menuId === 'open-feedback') {
        if (cancelPendingFeedbackMenu !== null) return;
        const openFromMenu = (): void => {
          cancelPendingFeedbackMenu = null;
          if (anyOverlayOpen.value) return;
          track('action_invoked', { action: 'open-feedback', source: 'menu' });
          openGlobalFeedback('menu');
        };
        if (initialized.value) {
          openFromMenu();
        } else {
          cancelPendingFeedbackMenu = runWhenInitialized(initialized, openFromMenu);
        }
        return;
      }
      const actionId = MENU_ACTION_TO_SHORTCUT[menuId];
      if (actionId === undefined) return;
      if (
        anyOverlayOpen.value &&
        !(actionId === 'openSettings' && (showSettings.value || showMobileSettings.value)) &&
        actionId !== 'closeSessionView'
      ) {
        return;
      }
      runShortcutAction(actionId, 'menu');
    }) ?? null;
  const browserAutomationBridge = getNativeBrowserAutomationBridge();
  offBrowserAutomationUiRequest =
    browserAutomationBridge?.onBrowserAutomationUiRequest((request) => {
      if ('cancel' in request) {
        browserUiRequests.cancel(request.requestId);
        return;
      }
      browserUiRequests.accept(request.requestId);
      const receivedAt = Date.now();
      void enqueueBrowserUiCommand(request.sessionId ?? '', () => handleBrowserAutomationUiRequest(request, receivedAt));
    }) ?? null;
  offScreenshotHotkey =
    (window as { kimiDesktop?: { onScreenshotHotkey?: (cb: () => void) => () => void } })
      .kimiDesktop?.onScreenshotHotkey?.(() => {
      armHotkeyScreenshot();
    }) ?? null;
  offScreenshotHotkeyResult =
    (window as {
      kimiDesktop?: {
        onScreenshotHotkeyResult?: (cb: (result: ScreenshotCaptureBridgeResult) => void) => () => void;
      };
    })
      .kimiDesktop?.onScreenshotHotkeyResult?.((result) => {
      consumeHotkeyScreenshotResult(result);
    }) ?? null;
});

onUnmounted(() => {
  window.removeEventListener('keydown', onShortcutKeydown);
  window.removeEventListener('mouseup', onHistoryMouseButton);
  if (cancelPendingFeedbackMenu !== null) {
    cancelPendingFeedbackMenu();
    cancelPendingFeedbackMenu = null;
  }
  if (offMenuAction !== null) {
    offMenuAction();
    offMenuAction = null;
  }
  if (offBrowserAutomationUiRequest !== null) {
    offBrowserAutomationUiRequest();
    offBrowserAutomationUiRequest = null;
  }
  if (offScreenshotHotkey !== null) {
    offScreenshotHotkey();
    offScreenshotHotkey = null;
  }
  if (offScreenshotHotkeyResult !== null) {
    offScreenshotHotkeyResult();
    offScreenshotHotkeyResult = null;
  }
  window.visualViewport?.removeEventListener('resize', syncAppHeight);
  window.visualViewport?.removeEventListener('scroll', syncAppHeight);
  window.removeEventListener('storage', refreshSecurities);
  window.removeEventListener('resize', syncAppHeight);
  window.removeEventListener('resize', onTerminalWindowResize);
  if (appHeightRaf) {
    cancelAnimationFrame(appHeightRaf);
    appHeightRaf = 0;
  }
  document.documentElement.style.removeProperty('--app-height');
  document.documentElement.style.removeProperty('--app-top');
  if (offAuthRequired !== null) {
    offAuthRequired();
    offAuthRequired = null;
  }
});

let offMenuAction: (() => void) | null = null;
let cancelPendingFeedbackMenu: (() => void) | null = null;
let offBrowserAutomationUiRequest: (() => void) | null = null;
let offScreenshotHotkey: (() => void) | null = null;
let offScreenshotHotkeyResult: (() => void) | null = null;

const MENU_ACTION_TO_SHORTCUT: Record<string, AppActionId> = {
  'open-settings': 'openSettings',
  'new-chat': 'newSession',
  'close-session-view': 'closeSessionView',
  'open-folder': 'openFolder',
  'toggle-terminal': 'toggleTerminal',
  'new-terminal-tab': 'newTerminalTab',
};

const sidebarRef = ref<InstanceType<typeof Sidebar> | null>(null);
const settingsDialogRef = ref<InstanceType<typeof SettingsDialog> | null>(null);

const OPEN_IN_FILE_EXCLUDED_IDS: ReadonlySet<string> = new Set([
  'terminal',
  'iterm',
  'ghostty',
  'warp',
  'kitty',
  'windows-terminal',
  'git-bash',
]);

const openInService: OpenInService = {
  catalog: async (kind, filePath) => {
    if (!canOpenInNative()) return [];
    const apps = await listNativeOpenInApps(kind === 'file' ? filePath : undefined);
    return kind === 'file' ? apps.filter((app) => !OPEN_IN_FILE_EXCLUDED_IDS.has(app.id)) : apps;
  },
  open: (appId, target) => openInNativeApp(appId, target.path),
  icon: (appId) => openInAppIcon(appId),
};
provide(OpenInServiceKey, openInService);

async function openWorkspaceInDefaultApp(): Promise<void> {
  const root = activePanelRoot.value;
  if (!root) return;
  const apps = await openInService.catalog();
  const target = resolveOpenInTarget(
    apps.map((app) => app.id),
    useDefaultOpenInTarget().value,
  );
  if (target === null) return;
  await openInService.open(target, { path: root });
}

const SESSION_INTENT_BY_ACTION_SOURCE: Record<'shortcut' | 'menu' | 'button', SessionCreatedSource> = {
  shortcut: 'shortcut',
  menu: 'menu',
  button: 'sidebar',
};

function runShortcutAction(id: AppActionId, source: 'shortcut' | 'menu' | 'button'): void {
  if (!showChatPanels.value && ['archiveSession', 'toggleRightPanel', 'toggleSideChat', 'openInDefaultApp', 'newTerminalTab', 'toggleTerminal', 'nextPanelTab', 'previousPanelTab', 'toggleFilesPanel', 'captureScreenshot'].includes(id)) return;
  track('action_invoked', { action: id, source });
  switch (id) {
    case 'openSettings':
      if (isMobile.value) {
        showMobileSettings.value = !showMobileSettings.value;
      } else if (showSettings.value) {
        void Promise.resolve(settingsDialogRef.value?.confirmDiscard()).then((discard) => {
          if (discard) showSettings.value = false;
        });
      } else {
        showSettings.value = true;
      }
      break;
    case 'toggleSidebar':
      toggleSidebarCollapse();
      break;
    case 'toggleRightPanel': {
      const panelRoot = panelTabsRef.value?.rootEl ?? null;
      const focusInside = panelRoot !== null && panelRoot.contains(document.activeElement);
      toggleRightPanel();
      if (focusInside) void nextTick(focusClosedPanelToggle);
      break;
    }
    case 'searchSessions':
      sidebarRef.value?.toggleSearch();
      break;
    case 'newSession':
      setSessionIntent(SESSION_INTENT_BY_ACTION_SOURCE[source]);
      handleCreateSession();
      break;
    case 'closeSessionView':
      if (!showChatPanels.value) {
        if (mainView.value === 'taskCenter') {
          const target = client.taskCenterTarget.value;
          if (!target || !('kind' in target)) client.openTaskCenter();
          else if (client.activeSessionId.value) void client.selectSession(client.activeSessionId.value);
          else handleCreateSession();
          break;
        }
        const target = client.dashboardTarget.value;
        if (target?.kind === 'detail') client.openDashboard();
        else if (client.activeSessionId.value) void client.selectSession(client.activeSessionId.value);
        else handleCreateSession();
        break;
      }
      if (!anyOverlayOpen.value && panel.panelVisible.value && panel.activeTabId.value) {
        if (panelTabsRef.value?.requestClose) void panelTabsRef.value.requestClose('close', panel.activeTabId.value);
        else panel.closeTab(panel.activeTabId.value);
        break;
      }
      if (
        !anyOverlayOpen.value &&
        (mainView.value !== 'chat' || client.activeSessionId.value)
      ) {
        handleCreateSession();
      } else {
        hideWindowFromShortcut();
      }
      break;
    case 'archiveSession': {
      const sid = client.activeSessionId.value;
      if (sid && !client.activeSessionArchived.value) void client.archiveSessionWithToast(sid);
      break;
    }
    case 'toggleSideChat':
      toggleBtwPanel();
      break;
    case 'openFolder':
      requestWorkspaceDialog();
      break;
    case 'openInDefaultApp':
      void openWorkspaceInDefaultApp();
      break;
    case 'newTerminalTab':
      void openTermTab();
      break;
    case 'toggleTerminal':
      if (!isMobile.value && terminalStore.available) {
        terminalStore.toggle(terminalCwd.value ?? undefined);
      }
      break;
    case 'nextPanelTab':
    case 'previousPanelTab': {
      const direction = id === 'nextPanelTab' ? 1 : -1;
      if (document.activeElement instanceof HTMLElement && terminalStore.open.value && document.activeElement.closest('.terminal-panel') && terminalStore.tabs.value.length > 1) {
        const tabs = terminalStore.tabs.value;
        const index = tabs.findIndex(tab => tab.id === terminalStore.activeTabId.value);
        terminalStore.activateTab(tabs[(index + direction + tabs.length) % tabs.length]!.id);
        void nextTick(() => document.querySelector<HTMLElement>('.tp-tab.active .tp-tab-main')?.focus());
      } else if (panel.cycleTab(direction)) {
        focusAfterTabClose();
      }
      break;
    }
    case 'toggleFilesPanel':
      if (panel.panelVisible.value && panel.activeTab.value?.type === 'files') panel.hidePanel();
      else panel.openFilesPanel();
      break;
    case 'navigateBack':
      window.history.back();
      break;
    case 'navigateForward':
      window.history.forward();
      break;
    case 'captureScreenshot':
      void handleScreenshot();
      break;
    case 'toggleDebugContext':
      useDebugContextOverlay().toggleDebugContext();
      break;
  }
}

function hideWindowFromShortcut(): void {
  const bridge = (window as { kimiDesktop?: { hideWindow?: () => void } }).kimiDesktop;
  if (typeof bridge?.hideWindow === 'function') {
    bridge.hideWindow();
  } else {
    window.close();
  }
}

function selectAllFromMenu(): void {
  const active = document.activeElement;
  if (active instanceof Element && active.closest('.terminal-host') !== null && selectAllTerminalIn(active)) {
    return;
  }
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    active.select();
    return;
  }
  if (active instanceof HTMLElement && active.isContentEditable) {
    selectContentsOf(active);
    return;
  }
  if (anyOverlayOpen.value) {
    const evidence = document.querySelector('.market-card-evidence-dialog');
    const region = evidence?.querySelector('[data-panel-content]') ?? evidence ?? document.body;
    if (region instanceof HTMLElement) selectContentsOf(region);
    return;
  }
  if (!showChatPanels.value) {
    const region = document.querySelector(mainView.value === 'taskCenter' ? '.task-center-main' : '.dashboard-main');
    if (region instanceof HTMLElement) selectContentsOf(region);
    return;
  }
  conversationPaneRef.value?.selectAllRegion(active);
}

function undoRedoFromMenu(command: 'undo' | 'redo'): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (runComposerMenuEdit(active, command)) return;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active.isContentEditable) {
    document.execCommand(command);
  }
}

function onShortcutKeydown(e: KeyboardEvent): void {
  if (e.defaultPrevented) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (e.repeat) return;
  const id = matchShortcutAction(e, 'global');
  if (id === null || !isAppActionId(id)) return;
  if (
    e.target instanceof HTMLElement &&
    e.target.closest('.terminal-host') !== null &&
    terminalPassesChordToPty(e, id)
  ) {
    return;
  }
  const action = shortcutActionById(id);
  if (action?.requiresSession === true && !client.activeSessionId.value) return;
  if (isHistoryNavigationAction(id) && !desktopBridge) return;
  if (anyOverlayOpen.value) {
    const closesOpenDialog =
      (id === 'openSettings' && (showSettings.value || showMobileSettings.value)) ||
      (id === 'searchSessions' && sidebarRef.value?.isSearchOpen() === true);
    if (!closesOpenDialog && id !== 'closeSessionView') {
      if (isHistoryNavigationAction(id)) e.preventDefault();
      return;
    }
  }
  if (id === 'toggleDebugContext' && !useDebugContextOverlay().debugModeEnabled.value) return;
  if (id === 'captureScreenshot') {
    const bridge = (window as { kimiDesktop?: { captureScreenshot?: unknown } }).kimiDesktop;
    if (typeof bridge?.captureScreenshot !== 'function') return;
  }
  e.preventDefault();
  runShortcutAction(id, 'shortcut');
}

function navigateHistory(direction: 'back' | 'forward'): void {
  if (anyOverlayOpen.value) return;
  runShortcutAction(direction === 'back' ? 'navigateBack' : 'navigateForward', 'button');
}

function onHistoryMouseButton(e: MouseEvent): void {
  if (!desktopBridge || (e.button !== 3 && e.button !== 4)) return;
  e.preventDefault();
  navigateHistory(e.button === 3 ? 'back' : 'forward');
}

const {
  SIDEBAR_WIDTH_KEY,
  SIDEBAR_DEFAULT,
  SIDEBAR_MIN,
  sidebarMax,
  sessionColWidth,
  sidebarCollapsed,
  sidebarDragging,
  sideWidth,
  sidebarOccupiedWidth,
  toggleSidebarCollapse,
} = useSidebarLayout({ previewOpen: () => panel.panelVisible.value });

const { viewportWidth } = useViewportWidth();

const browserPersistenceBridge = getNativeBrowserBridge();
const panel = usePanelTabs({
  client,
  fileRoot: computed(() => activePanelRoot.value),
  sideWidth: sidebarOccupiedWidth,
  browserPersistence: browserPersistenceBridge === null ? undefined : {
    load: () => browserPersistenceBridge.browserGetSessions(),
    save: (sessions) => browserPersistenceBridge.browserSaveSessions(sessions),
    onError: (error) => console.error('Failed to persist browser tabs', error),
  },
  onBrowserSuspended: browserPersistenceBridge === null ? undefined : (tab) => {
    browserPersistenceBridge.browserSuspend((tab.payload as BrowserTabPayload).browserId);
  },
  t: (key, params) => (params === undefined ? t(key) : t(key, params)),
  locale,
  onTabRemoved: (tab) => {
    if (tab.payload === undefined) return;
    if (tab.type === 'term') {
      const ptyId = (tab.payload as TermTabPayload).ptyId;
      if (ptyId !== undefined) terminalStore.closePanelTab(ptyId);
    } else if (tab.type === 'browser') {
      getNativeBrowserBridge()?.browserClose((tab.payload as BrowserTabPayload).browserId);
    }
  },
});

const workbenchPanelReady = computed(() => showNativeWorkbench.value && workbenchChatReady.value &&
  (activeSecuritiesSession()?.kimiSessionId ?? null) === (client.activeSessionId.value || null));
const standardWorkbenchConversation = computed(() => desktopBridge && showNativeWorkbench.value && workbenchChatReady.value);
const activeAdvisorProject = computed(() => {
  const desk = activeSecuritiesDesk();
  return desk?.role === 'advisor' && (desk.advisorProjectReady === true ||
    workspaces.workspaces.some(item => item.id === desk.workspaceId && item.securitiesWorkbenchRole === 'advisor'));
});
const workbenchPanelActive = computed(() => panel.panelVisible.value && panel.activeTab.value?.type === 'workbench');
const advisorWorkbenchExpanded = computed(() =>
  activeAdvisorProject.value && standardWorkbenchConversation.value && workbenchPanelActive.value &&
  panel.panelExpanded.value && !isMobile.value,
);
const showRightPanelToggle = computed(() =>
  !isMobile.value && showChatPanels.value && (!workbenchState.active || standardWorkbenchConversation.value) &&
  !(workbenchPanelReady.value && panel.panelVisible.value && (panel.panelExpanded.value || viewportWidth.value <= 980)),
);

watch(() => viewportWidth.value <= 980, (narrow) => {
  if (workbenchPanelReady.value && narrow && !workbenchState.builder) panel.hidePanel();
});

function showWorkbenchPanel(open: boolean): void {
  if (!workbenchPanelReady.value) return;
  if (open) panel.openTab('workbench');
  else if (workbenchPanelActive.value) panel.hidePanel();
}

watch(
  () => workbenchPanelReady.value ? workbenchState.sessionId : null,
  (sessionId) => {
    const tab = panel.panelTabs.value.find((item) => item.type === 'workbench');
    if (!sessionId) {
      if (tab) panel.closeTab(tab.id);
      return;
    }
    const hidden = activeSecuritiesSession()?.view?.panelHidden;
    const narrow = viewportWidth.value <= 980;
    const restoreWorkbench = !desktopBridge && !hidden && !panel.activeTab.value;
    if (!tab) {
      if (!narrow && restoreWorkbench) panel.openTab('workbench');
      else panel.addTabInBackground('workbench');
    }
    if (narrow && !workbenchState.builder) panel.hidePanel();
  },
  { flush: 'post', immediate: true },
);

let stopBrowserPermissions: (() => void) | undefined;
onMounted(() => { stopBrowserPermissions = observeBrowserPermissions(); });
onUnmounted(() => { stopBrowserPermissions?.(); sessionViews.localApprovalCounts = {}; });
let stopBrowserPageDialogs: (() => void) | undefined;
onMounted(() => { stopBrowserPageDialogs = observeBrowserPageDialogs(); });
onUnmounted(() => { stopBrowserPageDialogs?.(); });
watchEffect(() => {
  const counts: Record<string, number> = {};
  for (const browserId of browserApprovalBrowserIds.value) {
    const owner = panel.browserTabOwner(browserId);
    if (owner) counts[owner.sessionId] = (counts[owner.sessionId] ?? 0) + 1;
  }
  sessionViews.localApprovalCounts = counts;
});
watch([activeSessionId, mainView], async ([sessionId, view]) => {
  if (!sessionId || view !== 'chat') return;
  await nextTick();
  const owner = browserApprovalBrowserIds.value.map(browserId => panel.browserTabOwner(browserId)).find(owner => owner?.sessionId === sessionId);
  if (owner && (panel.activeTab.value?.id !== owner.tabId || !panel.panelVisible.value)) panel.withoutMotion(() => showBrowserTab(panel, sessionId, sessionId, owner.tabId));
});

function browserAutomationUiState(sessionId: string): BrowserUiState {
  panel.syncBrowserControls(client.getSessionExecutionState);
  const tabs = panel.sessionBrowserTabs(sessionId);
  const controlled = tabs.find(tab => (tab.payload as BrowserTabPayload).controlled?.status === 'running');
  const controller = controlled === undefined ? undefined : (controlled.payload as BrowserTabPayload).controlled?.controller;
  const viewing = showChatPanels.value && sessionId === client.activeSessionId.value;
  const active = panel.activeTab.value;
  return {
    panelVisible: viewing && panel.panelVisible.value,
    activeTabId: viewing && active?.type === 'browser' ? active.id : null,
    ...(controlled === undefined
      ? { controlledTabId: null, controlledLeaseId: null }
      : { controlledTabId: controlled.id, controlledLeaseId: (controlled.payload as BrowserTabPayload).controlled!.leaseId }),
    ...(controller === undefined ? {} : { controlledController: controller }),
    turnId: client.getSessionExecutionState(sessionId).turnId,
    tabs: tabs.map(tab => ({ tabId: tab.id, browserId: (tab.payload as BrowserTabPayload).browserId })),
    workspaceRoot: client.sessions.value.find(session => session.id === sessionId)?.cwd ?? null,
    permissionMode: permissionsStore().forSession(sessionId) ?? 'manual',
  };
}

const enqueueBrowserUiCommand = createBrowserUiCommandQueue();
const browserUiRequests = createBrowserUiRequestTracker();
const sessionResolving = (sessionId: string): boolean => client.getSessionExecutionState(sessionId).resolving === true;
const browserCommandGate = createBrowserCommandGate({
  watchResolving: (sessionId, ended) => watch(() => sessionResolving(sessionId), resolving => { if (!resolving) ended(); }, { flush: 'sync' }),
});

async function handleBrowserAutomationUiRequest(request: BrowserUiCommandRequest, receivedAt: number): Promise<void> {
  const bridge = getNativeBrowserAutomationBridge();
  if (bridge === null || !browserUiRequests.isLive(request.requestId)) return;
  let releaseExecution: (() => void) | undefined;
  try {
    await panel.browserPersistenceReady;
    const { command, sessionId, controller } = request;
    if (sessionId === undefined) throw new Error('Browser request has no session identity.');
    releaseExecution = await browserCommandGate.enter(command.action, sessionId, {
      receivedAt,
      controlled: panel.isBrowserSessionControlled(sessionId),
      resolving: () => sessionResolving(sessionId),
      prepare: timeoutMs => prepareBrowserExecution(
        () => client.retainSessionExecution(sessionId),
        timeoutMs,
        remainingMs => client.awaitSessionExecutionState(sessionId, remainingMs),
      ),
    }, controller !== undefined);
    if (!browserUiRequests.isLive(request.requestId)) return;
    panel.syncBrowserControls(client.getSessionExecutionState);
    const execution = client.getSessionExecutionState(sessionId);
    if (controller === undefined && browserCommandTakesControl(command.action)) {
      if (execution.status !== 'running' || execution.turnId === null) throw new Error('Browser control requires a running turn.');
    }
    const turnId = controller === undefined ? execution.turnId! : String(controller.run.turnId);
    if (command.action === 'activate_panel' || command.action === 'switch_tab') {
      panel.withoutMotion(() => showBrowserTab(panel, sessionId, client.activeSessionId.value, command.action === 'switch_tab' ? command.tabId : undefined));
      await nextTick();
      await layoutMotion.whenLayoutSettled();
      panelTabsRef.value?.syncActiveBrowserBounds();
    } else if (command.action === 'create_tab') {
      const tab = panel.addSessionBrowserTab(sessionId, { browserId: createBrowserId() });
      panel.controlBrowserTab(sessionId, tab.id, turnId, controller);
    } else if (command.action !== 'get_state') {
      const target = panel.sessionBrowserTabs(sessionId).find(tab => tab.id === command.tabId);
      if (target === undefined) throw new Error(`Browser tab "${command.tabId}" does not exist.`);
      if (command.action === 'activate_tab') {
        panel.controlBrowserTab(sessionId, target.id, turnId, controller);
        await getNativeBrowserBridge()?.getBrowserState((target.payload as BrowserTabPayload).browserId);
      }
      else if (command.action === 'release_tab' || command.action === 'close_tab') {
        const completed = command.action === 'release_tab'
          ? panel.releaseBrowserTab(sessionId, target.id, command.expectedLeaseId)
          : panel.closeSessionBrowserTab(sessionId, target.id, command.expectedLeaseId);
        if (!completed) throw new Error('Browser control changed; request a new operation under the current control.');
      }
    }
    await nextTick();
    bridge.browserAutomationUiRespond({ requestId: request.requestId, ok: true, state: browserAutomationUiState(sessionId) });
  } catch (error) {
    bridge.browserAutomationUiRespond({ requestId: request.requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
  } finally {
    browserUiRequests.cancel(request.requestId);
    releaseExecution?.();
  }
}

useTerminalActivity(terminalStore, {
  intervalMs: isWindowsDesktop ? 10_000 : 1500,
  visibleIds: () => [
    ...(terminalStore.open.value ? terminalStore.tabs.value.map(tab => tab.id) : []),
    ...(panel.panelVisible.value ? panel.panelTabs.value.flatMap(tab => {
      if (tab.type !== 'term') return [];
      const id = (tab.payload as TermTabPayload | undefined)?.ptyId;
      return id === undefined ? [] : [id];
    }) : []),
  ],
});

const btwToggleInFlight = new Map<string, Promise<{ sessionId: string | null; agentId: string | null }>>();

watchEffect(() => panel.syncBrowserControls(client.getSessionExecutionState));
if (getNativeBrowserBridge() !== null) provide(BrowserLiveViewKey, createBrowserLiveView(panel, () => client.activeSessionId.value));
if (browserFavicons !== null) {
  watch(
    () => browserFaviconSignature(panel.panelTabs.value.flatMap((tab) => tab.type === 'browser'
      ? [{ id: tab.id, favicon: (tab.payload as BrowserTabPayload).favicon }]
      : [])),
    () => browserFavicons.reload(),
  );
}
const browserOutOfView = computed(() => browserControlOutOfView(panel, client.activeSessionId.value));
const stopBrowserControlPresentation = watchBrowserControlPresentation(() => {
  const sessions = new Set(panel.controlledBrowserSessions());
  if (client.activeSessionId.value) sessions.add(client.activeSessionId.value);
  return [...sessions].flatMap(sessionId => panel.sessionBrowserTabs(sessionId).map(tab => {
    const payload = tab.payload as BrowserTabPayload;
    const execution = client.getSessionExecutionState(sessionId);
    const controller = payload.controlled?.controller;
    return {
      browserId: payload.browserId,
      sessionId,
      turnId: controller === undefined ? execution.turnId : String(controller.run.turnId),
      status: payload.controlled?.status ?? 'idle' as const,
      ...(controller === undefined ? {} : { controller }),
    };
  }));
}, t, state => {
  for (const sessionId of state.sessionIds) {
    if (panel.controlledBrowserSessions().includes(sessionId)) panel.releaseBrowserMainControl(sessionId);
  }
  for (const { sessionId, run } of state.runs) panel.releaseBrowserRun(sessionId, run);
});
onUnmounted(stopBrowserControlPresentation);
const browserExecutionLeases = new Map<string, () => void>();
watchEffect(() => {
  const sessions = new Set(panel.controlledBrowserSessions());
  for (const [sessionId, release] of browserExecutionLeases) {
    if (sessions.has(sessionId)) continue;
    release();
    browserExecutionLeases.delete(sessionId);
  }
  for (const sessionId of sessions) {
    if (!browserExecutionLeases.has(sessionId)) browserExecutionLeases.set(sessionId, client.retainSessionExecution(sessionId));
  }
});
onUnmounted(() => {
  for (const release of browserExecutionLeases.values()) release();
});

function toggleBtwPanel(): void {
  if (panel.activeTab.value?.type === 'btw' && panel.panelVisible.value) {
    const panelRoot = panelTabsRef.value?.rootEl ?? null;
    const focusInside = panelRoot !== null && panelRoot.contains(document.activeElement);
    panel.hidePanel();
    if (focusInside) void nextTick(focusClosedPanelToggle);
    return;
  }
  const latest = panel.panelTabs.value.findLast((tab) => tab.type === 'btw');
  const sideChatFocus = armSideChatFocus();
  if (latest) {
    panel.activateTab(latest.id);
    sideChatFocus.focusWhenReady();
    return;
  }
  if (!client.activeSessionId.value) {
    client.notify({ severity: 'warning', title: t('sideChat.requiresSession') });
    return;
  }
  const contextKey =
    client.activeSessionId.value ||
    `${DRAFT_CONTEXT_KEY_PREFIX}${client.activeWorkspaceId.value ?? 'none'}`;
  const promotion = client.getDraftPromotion();
  const aliasKey =
    promotion !== null && promotion.sessionId === contextKey
      ? `${DRAFT_CONTEXT_KEY_PREFIX}${promotion.workspaceId}`
      : null;
  const pending =
    btwToggleInFlight.get(contextKey) ??
    (aliasKey !== null ? btwToggleInFlight.get(aliasKey) : undefined);
  if (pending !== undefined) {
    void pending.then((result) => {
      const belongsToCurrent =
        result.agentId !== null &&
        (result.sessionId === null || result.sessionId === client.activeSessionId.value);
      if (!belongsToCurrent) return;
      if (!sideChatFocus.acted()) {
        const landed = panel.panelTabs.value.find(
          (tab) =>
            tab.type === 'btw' &&
            (tab.payload as BtwTabPayload | undefined)?.agentId === result.agentId,
        );
        if (landed) panel.activateTab(landed.id);
      }
      sideChatFocus.focusWhenReady();
    });
    return;
  }
  const open = panel.openSideChatTab();
  btwToggleInFlight.set(contextKey, open);
  void open
    .then((result) => {
      if (
        result.agentId !== null &&
        (result.sessionId === null || result.sessionId === client.activeSessionId.value)
      ) {
        sideChatFocus.focusWhenReady();
      }
    })
    .finally(() => {
      if (btwToggleInFlight.get(contextKey) === open) btwToggleInFlight.delete(contextKey);
    });
}

function openBtwFromPanel(): Promise<{ sessionId: string | null; agentId: string | null }> {
  if (!client.activeSessionId.value) {
    client.notify({ severity: 'warning', title: t('sideChat.requiresSession') });
    return Promise.resolve({ sessionId: null, agentId: null });
  }
  return panel.openSideChatTab();
}

const panelHasTermTabs = computed(() =>
  panel.panelTabs.value.some((tab) => tab.type === 'term'),
);

function focusHandoffAfterReap(reapedActive: boolean, focusWasInside: boolean): void {
  if (!focusWasInside) return;
  if (reapedActive) {
    focusAfterTabClose();
    return;
  }
  void nextTick(() => {
    if (document.activeElement === document.body) focusAfterTabClose();
  });
}
function reapFocusSnapshot(reapedIds: readonly string[]): { reapedActive: boolean; focusWasInside: boolean } {
  const panelRoot = panelTabsRef.value?.rootEl ?? null;
  return {
    reapedActive: reapedIds.some((id) => id === panel.activeTabId.value),
    focusWasInside: panelRoot !== null && panelRoot.contains(document.activeElement),
  };
}

const deadBtwTabIds = computed(() =>
  panel.panelTabs.value
    .filter((tab) => tab.type === 'btw' && tab.payload !== undefined)
    .filter((tab) => {
      const payload = tab.payload as BtwTabPayload;
      return !client.sideChatTargetsOfSession(payload.parentId).some(
        (target) => target.agentId === payload.agentId,
      );
    })
    .map((tab) => tab.id),
);
function reapPanelTabs(ids: readonly string[]): void {
  if (ids.length === 0) return;
  const snapshot = reapFocusSnapshot(ids);
  for (const id of ids) panel.closeTab(id);
  focusHandoffAfterReap(snapshot.reapedActive, snapshot.focusWasInside);
}
watch(deadBtwTabIds, reapPanelTabs);


const canOpenTermTab = computed(() => terminalStore.available && !isMobile.value);
const canOpenBrowserTab = computed(() => canUseNativeBrowser() && !isMobile.value);
const localPagesCapability = createLocalPagesCapability(() => getLocalFileBrowserBridge()?.browserLocalPagesAllowed() ?? Promise.resolve(false));
const localHtmlOpener = createLocalHtmlOpener({
  bridge: getLocalFileBrowserBridge(),
  enabled: () => canOpenBrowserTab.value && isLocalWorkspace.value,
  context: () => ({ sessionId: client.activeSessionId.value, workspaceId: client.activeWorkspaceId.value }),
  draftPromotion: () => client.getDraftPromotion(),
  interactionVersion: () => panel.panelInteractionVersion.value,
  openTab: (browserId) => {
    closeDockWorkPanel();
    panel.openTab('browser', { browserId } satisfies BrowserTabPayload);
  },
  sessionDestroyed: (sessionId) => panel.isSessionDestroyed(sessionId),
  addToSession: (sessionId, browserId) => { panel.addSessionBrowserTab(sessionId, { browserId }); },
  discard: (browserId) => getNativeBrowserBridge()?.browserClose(browserId),
});

function openFileTarget(request: FilePreviewRequest): void {
  openFileOrLocalHtml(request, localHtmlOpener, client.status.value.cwd, (target) => panel.openFilePreview(target));
}

function openTermTab(): Promise<void> | void {
  if (!canOpenTermTab.value) return;
  const sessionAtCall = client.activeSessionId.value;
  const workspaceAtCall = client.activeWorkspaceId.value;
  const interactionAtCall = panel.panelInteractionVersion.value;
  const isSpawnContextCurrent = (): boolean => {
    const promotion = client.getDraftPromotion();
    if (
      !sessionAtCall &&
      promotion !== null &&
      promotion.sessionId === client.activeSessionId.value &&
      promotion.workspaceId === workspaceAtCall
    ) {
      return true;
    }
    return (
      client.activeSessionId.value === sessionAtCall &&
      (Boolean(sessionAtCall) ||
        Boolean(client.activeSessionId.value) ||
        client.activeWorkspaceId.value === workspaceAtCall)
    );
  };
  return terminalStore
    .newPanelTab(terminalCwd.value ?? undefined, undefined, { stillValid: isSpawnContextCurrent })
    .then(({ tab: pty, error: spawnError }) => {
      if (!isSpawnContextCurrent()) {
        if (pty !== null) terminalStore.closePanelTab(pty.id);
        return;
      }
      const stillWaiting = panel.panelInteractionVersion.value === interactionAtCall;
      const payload: TermTabPayload | null =
        pty !== null
          ? { ptyId: pty.id, title: pty.shell, cwd: pty.cwd }
          : spawnError !== null
            ? { error: spawnError }
            : null;
      if (payload !== null) {
        if (stillWaiting) panel.openTab('term', payload);
        else panel.addTabInBackground('term', payload);
      }
    });
}

const restoringTermTab = ref<string | null>(null);
watch(
  [panel.panelTabs, terminalStore.bucketsWithTabs, () => client.sessionLoading.value, restoringTermTab],
  () => {
    if (!terminalStore.available || client.sessionLoading.value || restoringTermTab.value !== null) return;
    for (const tab of panel.panelTabs.value) {
      if (tab.type !== 'term') continue;
      const payload = (tab.payload ?? {}) as TermTabPayload;
      if (payload.error || (payload.ptyId && terminalStore.panelTabOf(payload.ptyId))) continue;
      const sessionId = client.activeSessionId.value;
      const workspaceId = client.activeWorkspaceId.value;
      const stillValid = (): boolean => client.activeSessionId.value === sessionId &&
        client.activeWorkspaceId.value === workspaceId && panel.panelTabs.value.some(item => item.id === tab.id);
      restoringTermTab.value = tab.id;
      void terminalStore.newPanelTab(payload.cwd ?? terminalCwd.value ?? undefined, undefined, { stillValid })
        .then(({ tab: terminal, error }) => {
          if (!stillValid()) {
            if (terminal) terminalStore.closePanelTab(terminal.id);
            return;
          }
          panel.updateTabPayload(tab.id, terminal
            ? { ptyId: terminal.id, title: terminal.shell, cwd: terminal.cwd }
            : { ...payload, ptyId: undefined, error: error ?? t('panel.terminalRestoreFailed') });
        }).finally(() => { restoringTermTab.value = null; });
      break;
    }
  }, { immediate: true },
);

function moveTerminalToPanel(id: string, index: number): void {
  const terminal = terminalStore.moveTabToPanel(id);
  if (terminal === null) return;
  const tab = panel.openTab('term', { ptyId: terminal.id, title: terminal.shell, cwd: terminal.cwd } satisfies TermTabPayload);
  panel.moveTab(tab.id, index);
}

function closeDockWorkPanel(): void {
  conversationPaneRef.value?.closeDockPanel();
}
function toggleRightPanel(): void {
  track('session_menu_action', { action: 'togglePanel' });
  if (panel.panelVisible.value) panel.hidePanel();
  else if (workbenchPanelReady.value && !panel.activeTab.value) panel.openTab('workbench');
  else panel.showPanel();
}

const rightPanelToggleLabel = computed(() => (panel.panelVisible.value ? t('panel.hide') : t('panel.openPanel')));
const rightPanelTooltip = computed(() => shortcutTooltip(browserOutOfView.value ? `${t('browser.controlOutOfView')} · ${rightPanelToggleLabel.value}` : rightPanelToggleLabel.value, 'toggleRightPanel'));

const sidebarToggleLabel = computed(() => (sidebarCollapsed.value ? t('sidebar.expandSidebar') : t('sidebar.collapseSidebar')));
const sidebarToggleTooltip = computed(() => shortcutTooltip(sidebarToggleLabel.value, 'toggleSidebar'));
const newChatTooltip = computed(() => shortcutTooltip(t('sidebar.newChat'), 'newSession'));

provide(panelApiKey, {
  openFile: (req) => {
    closeDockWorkPanel();
    panel.openFilePreview(req);
  },
  openAgent: (id) => {
    closeDockWorkPanel();
    panel.openAgentPanel(id);
  },
  openContext: () => {
    closeDockWorkPanel();
    panel.openTab('context', {});
  },
  openTurnDiff: (payload) => {
    closeDockWorkPanel();
    panel.openTurnDiff(payload);
  },
  openCompaction: (target) => {
    closeDockWorkPanel();
    panel.openCompactionPanel(target);
  },
  isCompactionOpen: (turnId) => panel.isCompactionPanelOpen(turnId),
  openDiff: () => {
    closeDockWorkPanel();
    panel.openDiffDetail();
  },
  openBtw: () => {
    closeDockWorkPanel();
    void openBtwFromPanel();
  },
  openTerm: () => {
    closeDockWorkPanel();
    openTermTab();
  },
  isVisible: () => panel.panelVisible.value,
  isExpanded: () => panel.panelExpanded.value,
  activeTabType: () => panel.activeTab.value?.type ?? null,
  activeTabPurePreview: () => {
    const active = panel.activeTab.value;
    if (active?.type !== 'file') return false;
    const payload = active.payload as FileTabPayload;
    if (typeof payload.content === 'string') return false;
    const mime = panelTabsRef.value?.activeFile?.mime ?? '';
    return isPurePreviewFile(payload.path, mime);
  },
  pfcHost: () => panelTabsRef.value?.pfcHostEl ?? null,
  togglePanel: () => {
    if (panel.panelVisible.value) {
      panel.hidePanel();
    } else {
      panel.showPanel();
    }
  },
} satisfies PanelApi);

watch(
  () => client.mainView.value,
  (view) => {
    if (view !== 'chat') panel.leaveChatView();
  },
);

const pastedTextStats = usePastedTextStats();

onMounted(() => {
  const start = (doc: Document): (() => void) => startMentionTooltip({
    resolveSkill: (name, path) => client.skills.value.find((s) => s.name === name && (path === undefined || s.path === path)) ?? null,
    openPath: (target) => void panel.openFilePreview(target),
    openAttachment: (target) => onAttachmentOpen(target),
    openSkillLabel: () => t('mention.openSkill'),
    copyPathLabel: () => t('mention.copyPath'),
    copyQuoteLabel: () => t('selection.copyQuote'),
    viewPastedTextLabel: () => t('composer.viewPastedText'),
    openPastedText: openPastedTextDialog,
    mountLinkCard,
    pastedTextStats,
    copyCommentLabel: () => t('selection.copyComment'),
    quoteBlockLabel: () => t('selection.quoteLabel'),
    commentBlockLabel: () => t('selection.comment'),
    attachmentErrorLabel: (error) =>
      error === 'upload-failed'
        ? t('mention.attachmentUploadFailed')
        : error === 'upload-interrupted'
          ? t('mention.attachmentUploadInterrupted')
          : undefined,
    resolveAttachmentPreviewUrl: async (target) => {
      const api = getKimiWebApi();
      try {
        const blob = target.sessionId !== undefined ? await api.getSessionMediaBlob(target.sessionId, target.fileId) : await api.getFileBlob(target.fileId);
        return URL.createObjectURL(blob);
      } catch {
        return null;
      }
    },
    mediaFullscreenLabel: () => t('mention.viewFullscreen'),
    mediaPreviewStateLabel: (state) =>
      state === 'loading'
        ? t('mention.mediaPreviewLoading')
        : state === 'uploading'
          ? t('mention.mediaPreviewUploading')
          : t('mention.mediaPreviewUnavailable'),
    mediaUploadStateLabel: (kind) =>
      kind === 'uploading'
        ? t('mention.stateUploading')
        : kind === 'uploaded'
          ? t('mention.stateUploaded')
          : t('mention.stateUploadFailed'),
    probePath: (path, kind) => client.probeWorkspacePath(path, kind),
    skillsLoaded: () => client.skillsLoaded.value,
    probeScope: () => client.activeSessionId.value || client.activeWorkspaceId.value,
  }, doc);
  const stops = new Map<Document, () => void>();
  const stopWatch = watch(() => panelTabsRef.value?.pfcHostEl?.ownerDocument ?? document, (doc) => {
    const documents = new Set([document, doc]);
    for (const [owner, stop] of stops) {
      if (!documents.has(owner)) {
        stop();
        stops.delete(owner);
      }
    }
    for (const owner of documents) {
      if (stops.has(owner)) continue;
      const stop = start(owner);
      const child = owner === document ? null : owner.defaultView;
      child?.addEventListener('keydown', onShortcutKeydown);
      child?.addEventListener('mouseup', onHistoryMouseButton);
      stops.set(owner, () => {
        child?.removeEventListener('keydown', onShortcutKeydown);
        child?.removeEventListener('mouseup', onHistoryMouseButton);
        stop();
      });
    }
  }, { immediate: true });
  onUnmounted(() => {
    stopWatch();
    for (const stop of stops.values()) stop();
  });
});

const mediaLightbox = ref<ToolMedia | null>(null);
const mediaLightboxImg = ref<HTMLImageElement | null>(null);
const mediaLightboxImages = ref<ToolMedia[] | undefined>(undefined);
const mediaLightboxIndex = ref<number | undefined>(undefined);

function onOpenMedia(payload: OpenMediaRequest): void {
  mediaLightboxImg.value = payload.originImg ?? null;
  mediaLightbox.value = payload.media;
  mediaLightboxImages.value = payload.images;
  mediaLightboxIndex.value = payload.imageIndex;
}

provide(OpenMarkdownImageKey, ({ src, alt, originImg, path }) => {
  const cwd = client.status.value.cwd;
  const localPath = path !== undefined && cwd ? resolveLocalPath(cwd, path) : path;
  onOpenMedia({
    media: { kind: 'image', url: src, name: alt, path: localPath !== undefined && isAbsoluteLocalPath(localPath) ? localPath : undefined },
    originImg,
  });
});

const TERMINAL_HEIGHT_KEY = 'kimi-web.terminal-panel-height';
const TERMINAL_DEFAULT_HEIGHT = 260;
const TERMINAL_MIN = 120;
const viewportHeight = ref(window.innerHeight);
const terminalMax = computed(() => Math.max(TERMINAL_MIN, Math.round(viewportHeight.value * 0.6)));
const terminalHeight = ref(TERMINAL_DEFAULT_HEIGHT);
const terminalDragging = ref(false);
const terminalPanelEl = ref<HTMLElement | null>(null);
function applyTerminalHeightLive(height: number): void {
  terminalPanelEl.value?.style.setProperty('--terminal-h', `${height}px`);
}
watch(
  [terminalPanelEl, terminalHeight],
  ([el, h]) => el?.style.setProperty('--terminal-h', `${h}px`),
  { immediate: true },
);
function onTerminalWindowResize(): void {
  viewportHeight.value = window.innerHeight;
  const clamped = Math.min(terminalMax.value, terminalHeight.value);
  if (clamped !== terminalHeight.value) {
    terminalHeight.value = clamped;
  }
}

const conversationPaneRef = ref<InstanceType<typeof ConversationPane> | null>(null);
watch([pendingWorkbenchTasks, workbenchChatReady, readyWorkbenchSessionId, () => activeSecuritiesSession()?.id, conversationPaneRef], async () => {
  const sessionId = activeSecuritiesSession()?.id;
  if (!sessionId || !workbenchChatReady.value || readyWorkbenchSessionId.value !== sessionId) return;
  await nextTick();
  if (!workbenchChatReady.value || readyWorkbenchSessionId.value !== sessionId || activeSecuritiesSession()?.id !== sessionId) return;
  const tasks = pendingWorkbenchTasks.value.filter((item) => item.sessionId === sessionId);
  if (!tasks.length) return;
  pendingWorkbenchTasks.value = pendingWorkbenchTasks.value.filter((item) => item.sessionId !== sessionId);
  for (const task of tasks) {
    if (conversationPaneRef.value?.prependComposerTaskPrompt(task.prompt) !== true) {
      client.notify({ severity: 'warning', title: '聊天输入框尚未就绪，请重新选择任务。' });
      continue;
    }
    const session = activeSecuritiesSession();
    if (session?.id === task.sessionId && task.advisorTask) session.advisorDraftTask = task.advisorTask;
  }
}, { deep: true, flush: 'post' });
const securities = useSecurities();
let pendingSecuritiesTask: { skill?: SecuritiesSkill; text: string; title: string } | undefined;

async function openSecuritiesTask(skill: SecuritiesSkill | undefined, text: string, title = skill?.title ?? '证券办公'): Promise<void> {
  const role = skill?.role ?? securities.role.value;
  const bound = securities.workspaceByRole.value[role];
  const workspaceId = client.workspacesView.value.some(workspace => workspace.id === bound) ? bound : client.activeWorkspaceId.value;
  if (!workspaceId || !client.openWorkspaceDraft(workspaceId)) {
    pendingSecuritiesTask = { skill, text, title };
    requestWorkspaceDialog();
    return;
  }
  if (!securities.selectRole(role) || !securities.bindWorkspace(workspaceId)) return;
  if (skill?.nativeSkill && client.activeWorkspaceTrust.value === true) {
    await modelsStore().loadSkillsForWorkspace(workspaceId);
    if (client.activeWorkspaceId.value !== workspaceId || client.activeSessionId.value) return;
  }
  await nextTick();
  conversationPaneRef.value?.insertSecuritiesPrompt(title, text, '', skill?.nativeSkill);
  conversationPaneRef.value?.focusComposer();
}

function returnFromCapabilities(): void {
  const sessionId = client.activeSessionId.value;
  if (sessionId) void client.selectSession(sessionId);
  else client.openNewSessionDraft();
}

const panelTabsRef = ref<InstanceType<typeof PanelTabs> | null>(null);

const layoutMotion = useLayoutMotion({
  mobile: isMobile,
  sidebarCollapsed,
  panelVisible: panel.panelVisible,
  panelExpanded: panel.panelExpanded,
  panelMotion: panel.panelMotion,
  terminalContext: terminalStore.currentKey,
  terminalOpen,
  sidebarElement: () => sidebarRef.value?.$el as Element | undefined,
  panelElement: () => panelTabsRef.value?.rootEl,
  terminalElement: () => terminalPanelEl.value,
});

const { contextInspectorEnabled } = useContextInspector();
const disabledContextTabIds = computed(() =>
  contextInspectorEnabled.value
    ? []
    : panel.panelTabs.value.filter((tab) => tab.type === 'context').map((tab) => tab.id),
);
watch(disabledContextTabIds, reapPanelTabs, { immediate: true });

function armSideChatFocus(): { acted: () => boolean; focusWhenReady: () => void } {
  let userActed = false;
  const onUserAction = (e: Event): void => {
    if (e instanceof KeyboardEvent && e.repeat) return;
    userActed = true;
    panel.bumpInteractionVersion();
  };
  document.addEventListener('pointerdown', onUserAction, true);
  document.addEventListener('keydown', onUserAction, true);
  window.addEventListener('blur', onUserAction);
  document.addEventListener('visibilitychange', onUserAction);
  return {
    acted: () => userActed,
    focusWhenReady: () => {
      void nextTick(() => {
        document.removeEventListener('pointerdown', onUserAction, true);
        document.removeEventListener('keydown', onUserAction, true);
        window.removeEventListener('blur', onUserAction);
        document.removeEventListener('visibilitychange', onUserAction);
        if (userActed) return;
        if (!document.hasFocus()) return;
        if (isMobile.value) return;
        if (anyOverlayOpen.value) return;
        panelTabsRef.value?.focusSideChatInput();
      });
    },
  };
}

const mobileGoalActive = computed(() => {
  const s = client.goal.value?.status;
  return s === 'active' || s === 'paused' || s === 'blocked';
});
function onMobileFocusGoal(): void {
  showMobileSettings.value = false;
  conversationPaneRef.value?.focusGoal();
}

const {
  showOnboarding,
  showMobileSwitcher,
  showMobileSettings,
  showLogin,
  showAddWorkspace,
  showStatusPanel,
  showSettings,
  authRequired,
  showServerAuth,
  settingsInitialTab,
  mobileSettingsInitialTab,
  settingsHighlightKey,
  configSaving,
  addWorkspaceError,
  pendingWorkspaceSubmit,
  anyOverlayOpen: interruptiveOverlayOpen,
  completeOnboarding,
  handleWizardAddProvider,
  openModelPicker,
  openLogin,
  openProviderSettings,
  openHostSettings,
  dropPendingWorkspaceSubmit,
  completeWorkspaceCreation,
  addWorkspace,
  handleCloseAddWorkspace,
  handleLoginSuccess,
} = useAppDialogs({
  restorePendingComposer: (pending, sessionId) => {
    restoreDraftAtOrigin(
      sessionId,
      pending.prompt.text,
      pending.prompt.attachments,
      pending.restoreText,
      pending.restoreEntries,
      pending.prompt.snapshot,
    );
  },
  beforePendingPromptSend: (pending) => {
    conversationPaneRef.value?.clearComposerAfterDispatch(pending.prompt.snapshot);
  },
  onWorkspaceAdded: () => {
    if (!pendingWorkbenchSession) workbenchState.active = false;
    pendingWorkbenchSession = undefined;
    track('workspace_added', { workspace_count: client.workspacesView.value.length });
    terminalStore.destroySession(terminalBucketKey('', null));
  },
  openQuickModelMenu: (targetSid?: string) => conversationPaneRef.value?.openModelMenu(targetSid),
});

function openHostedChatCredentials(): void {
  hostedChatSettingsRequested.value = true;
  openProviderSettings();
}

function onHostedChatCredentialsSaved(): void {
  if (hostedChatSettingsRequested.value) {
    hostedChatSettingsRequested.value = false;
    showSettings.value = false;
    showMobileSettings.value = false;
    settingsInitialTab.value = undefined;
    mobileSettingsInitialTab.value = undefined;
  }
  hostedChatSetup.reloadAfterCredentialsChange();
  hostedSessions.value = [];
  void refreshHostedSessions().catch(() => undefined);
}

watch([showSettings, showMobileSettings], ([desktopOpen, mobileOpen]) => {
  if (!desktopOpen && !mobileOpen) hostedChatSettingsRequested.value = false;
});

let promptedForHostedChatCredentials = false;
watchEffect(() => {
  if (mainView.value !== 'hostedChat' || hostedChatSection.value === 'inspiration' || hostedChatSetup.config.value?.configured) {
    promptedForHostedChatCredentials = false;
    return;
  }
  if (hostedChatSetup.config.value?.configured !== false || !initialized.value || !uiPreferencesSynced.value) return;
  if (showServerAuth.value || interruptiveOverlayOpen.value || promptedForHostedChatCredentials) return;
  promptedForHostedChatCredentials = true;
  openHostedChatCredentials();
}, { flush: 'post' });

useCliSessionImportNotice({
  enabled: computed(() => initialized.value && !showOnboarding.value),
  onEvent: (event) => {
    if (event === 'shown') track('cli_session_import_notice_shown', {});
    else track('cli_session_import_notice_action', { action: event });
  },
});

function cliImportCountBucket(n: number): '0' | '1-3' | '4-10' | '11-30' | '31+' {
  if (n <= 0) return '0';
  if (n <= 3) return '1-3';
  if (n <= 10) return '4-10';
  if (n <= 30) return '11-30';
  return '31+';
}

function onCliSessionImportTrack(event: 'opened' | 'completed', payload: CliSessionImportDialogTrack): void {
  if (event === 'opened') {
    track('cli_session_import_dialog_opened', {
      source: 'sidebar_menu',
      candidate_count_bucket: cliImportCountBucket(payload.candidateCount),
    });
    return;
  }
  track('cli_session_import_completed', {
    selected_count_bucket: cliImportCountBucket(payload.selectedCount ?? 0),
    succeeded_count_bucket: cliImportCountBucket(payload.succeeded ?? 0),
    failed_count_bucket: cliImportCountBucket(payload.failed ?? 0),
  });
}

const offQuitConfirm = useQuitConfirm({
  confirm,
  confirmWithCheckbox,
  cancelCurrent: () => settleConfirm(false),
  isBusy: () => confirmBusy.value,
  isOverlayOpen: () => interruptiveOverlayOpen.value,
  t: (key, params) => (params === undefined ? t(key) : t(key, params)),
});
onUnmounted(offQuitConfirm);

const settingsBrowserSection = ref<BrowserSettingsSection>('settings');
const browserSettingsRequested = ref(false);
const workbenchPluginSettingsRequested = ref(false);
watch(showSettings, (open) => {
  if (!open) { browserSettingsRequested.value = false; workbenchPluginSettingsRequested.value = false; }
});

const settingsShortcutAction = ref<ShortcutActionId>();
provide(OpenShortcutSettingsKey, (action) => {
  settingsShortcutAction.value = action;
  showSettings.value = true;
});
watch(showSettings, (open) => {
  if (!open) settingsShortcutAction.value = undefined;
});

type SubmitPayload = {
  text: string;
  attachments: PromptAttachment[];
  restoreText?: string;
  editText?: string;
  restoreEntries?: AttachmentEntry[]; snapshot?: ComposerDocumentSnapshot;
  skills?: { name: string; path?: string }[];
  forceQueue?: boolean;
};
const forcedUpgradeVisible = ref(false);
const globalFeedbackTarget = ref<GlobalFeedbackTarget | null>(null);
function feedbackSessionHost(sessionId: string): string | undefined {
  const session = sessionsStore().sessions.find(entry => entry.id === sessionId);
  if (session !== undefined) return session.hostId;
  return sessionId === activeSessionId.value ? client.visibleWorkspace.value?.hostId : undefined;
}

function supportsSessionFeedback(sessionId: string | null | undefined): boolean {
  if (!sessionId) return false;
  return hostsStore().supportsFeedback(feedbackSessionHost(sessionId));
}

const supportsReplyFeedback = computed(() => supportsSessionFeedback(activeSessionId.value));
const supportsSessionUpload = computed(() => supportsSessionFeedback(globalFeedbackTarget.value?.sessionId));

const desktopFeedback = useDesktopFeedback({
  signedIn: () => signedIn.value,
  accountId: () => managedUserInfo.value?.userId,
  openLogin,
  sessionHost: feedbackSessionHost,
  hostAccounts: () => hostsStore().accounts,
  hostUserId: async (hostId) => {
    const account = await getDeviceApi(hostId).getUserInfo();
    return account.kind === 'ok' ? account.userInfo.userId : undefined;
  },
  openHostLogin: (hostId) => hostsStore().openLogin(hostId),
});
provide(DesktopFeedbackKey, desktopFeedback);
watch(desktopFeedback.accountEpoch, () => { globalFeedbackTarget.value = null; }, { flush: 'sync' });

function openGlobalFeedback(source: GlobalFeedbackTarget['source']): void {
  if (globalFeedbackTarget.value !== null) return;
  if (!desktopFeedback.requireLogin()) {
    track('global_feedback_dialog', { action: 'blocked', source, host_kind: 'none' });
    return;
  }
  desktopFeedback.closePopover(undefined, 'opened_dialog');
  const hasConversation = mainView.value === 'chat' && client.turns.value.some((turn) => turn.role === 'user');
  globalFeedbackTarget.value = {
    source,
    sessionId: hasConversation ? activeSessionId.value ?? undefined : undefined,
  };
}

const anyOverlayOpen = computed<boolean>(
  () => interruptiveOverlayOpen.value || isConfirmOpen.value || forcedUpgradeVisible.value || globalFeedbackTarget.value !== null,
);
usePanelExpandedEscape({
  isMobile,
  anyOverlayOpen,
  composerPopupOpen: () => conversationPaneRef.value?.composerPopupOpen() === true,
  panel,
});
watch([activeSessionId, mainView, signedIn, anyOverlayOpen], () => {
  if (!signedIn.value) return;
  desktopFeedback.closePopover(undefined, anyOverlayOpen.value ? 'opened_dialog' : mainView.value !== 'chat' ? 'left_chat' : 'switched_session');
});
const selectionContextMenuBridge = (window as { kimiDesktop?: { showSelectionContextMenu?: (selectionText: string) => void } }).kimiDesktop;
if (selectionContextMenuBridge?.showSelectionContextMenu !== undefined) {
  provide(SelectionContextMenuKey, (selectionText) => selectionContextMenuBridge.showSelectionContextMenu?.(selectionText));
}
if (desktopBridge) {
  provide(
    SessionRatingKey,
    enableSessionRating({
      canPrompt: () =>
        !anyOverlayOpen.value && conversationPaneRef.value?.composerPopupOpen() !== true,
    }),
  );
}
const browserConfirmUsesNativeSurface = computed(
  () =>
    !isMobile.value &&
    canUseBrowserOverlayDialog() &&
    panel.panelVisible.value &&
    panel.activeTab.value?.type === 'browser',
);
watch(
  initialized,
  ready => setBrowserSeeThroughCovered(!ready),
  { immediate: true, flush: 'sync' },
);
onUnmounted(() => setBrowserSeeThroughCovered(false));
const browserOccluded = computed(() => !initialized.value || !showChatPanels.value || interruptiveOverlayOpen.value || globalFeedbackTarget.value !== null);


async function confirmLogout(): Promise<void> {
  await confirm({
    title: t('sidebar.logoutConfirmTitle'),
    message: t('sidebar.logoutConfirmMessage'),
    variant: 'danger',
    action: async () => {
      await client.logout();
      refreshUpgradeRegion();
    },
  });
}

function openBrowserSettings(section: BrowserSettingsSection): void {
  settingsInitialTab.value = undefined;
  browserSettingsRequested.value = true;
  settingsBrowserSection.value = section;
  showSettings.value = true;
}

async function openBrowserUrlFromSettings(url: string): Promise<void> {
  showSettings.value = false;
  settingsInitialTab.value = undefined;
  settingsBrowserSection.value = 'settings';
  await nextTick();
  await panelTabsRef.value?.openBrowserUrl(url);
}

provide(OpenFileLinkKey, (target, open) => openFileOrLocalHtml(target, localHtmlOpener, client.status.value.cwd, open));
const openSessionFromMention = (sessionId: string): void => {
  void client.openSessionLink(sessionId, 'mention');
};
provide(OpenSessionLinkKey, () => (sessionMentions.value ? openSessionFromMention : undefined));
provide(OpenLocalHtmlFileKey, localHtmlLinkHandler(localHtmlOpener, (target) => panel.openFilePreview(target), closeDockWorkPanel));
provide(OpenHtmlFileInPanelKey, () => {
  if (!canOpenBrowserTab.value) return undefined;
  localPagesCapability.probe();
  if (!localPagesCapability.allowed.value) return undefined;
  return (target) => {
    reportLocalHtmlOpenFailure(
      localHtmlOpener.open(target.path, target.urlSuffix),
      () => warningsStore().pushWarning({ severity: 'error', title: t('filePreview.openFailed') }),
    );
  };
});

provide(OpenSidebarBrowserUrlKey, () => {
  if (!canOpenBrowserTab.value) return undefined;
  return (url) => {
    void panelTabsRef.value?.openBrowserUrl(url);
  };
});

function onAttachmentOpen(target: { url: string; fileId?: string; name: string; mediaType?: string; kind?: string; sessionId?: string }): void {
  if (target.kind === 'image' || target.kind === 'video') {
    const media = { kind: target.kind, url: target.url, name: target.name, fileId: target.fileId, sessionId: target.sessionId } as ToolMedia;
    const gallery = collectTurnAttachmentImages(client.turns.value, (turn) => {
      const snapshot = composerSnapshotFromMetadata(turn.clientMetadata);
      return new Set(
        (snapshot?.attachments ?? [])
          .filter((entry) => entry.purpose === 'browser-screenshot')
          .map((entry) => `${entry.sessionId ?? ''}:${entry.fileId}`),
      );
    });
    const inGallery = gallery.some(
      (item) =>
        (media.fileId !== undefined && item.fileId === media.fileId && item.sessionId === media.sessionId) ||
        (media.url !== '' && item.url === media.url),
    );
    onOpenMedia({ media, images: inGallery ? gallery : undefined });
    return;
  }
  const fileId = target.fileId;
  if (fileId === undefined) return;
  void openFileAttachment(getKimiWebApi(), fileId, target.name, target.mediaType).then((result) => {
    if (result !== 'unsupported') return;
    client.showActionToast({ kind: 'attachmentOpen', name: target.name || fileId });
  });
}

const { sessionAdminBatchRunning, runSessionAdminBatch } = useSessionAdminBatch();

async function confirmDeleteWorkspace(id: string): Promise<void> {
  const sessionIds = client.sessions.value
    .filter((s) => workspaces.sessionBelongsToWorkspace(s, id))
    .map((s) => s.id);
  const confirmed = await confirm({
    title: t('sidebar.removeWorkspace'),
    message: removeWorkspaceMessage(id, t),
    confirmLabel: t('workspace.removeAction'),
    variant: 'danger',
    action: async () => {
      await client.deleteWorkspace(id);
    },
  });
  if (!confirmed) return;
  if (client.workspacesView.value.some((w) => w.id === id)) return;
  for (const sessionId of sessionIds) {
    terminalStore.destroySession(sessionId);
  }
  terminalStore.destroySession(terminalBucketKey('', id));
}

async function handleUpdateConfig(patch: Partial<AppConfig>): Promise<void> {
  configSaving.value = true;
  try {
    const saved = await client.updateConfig(patch);
    if (saved) {
      await client.checkAuth();
    }
  } finally {
    configSaving.value = false;
  }
}

async function handleStartOAuthLogin(region?: OAuthRegion) {
  return client.startOAuthLogin(region);
}

async function handleStartAgentRunsLogin() {
  return agentRunsSsoStore().startLogin();
}

async function handlePollAgentRunsLogin() {
  return agentRunsSsoStore().pollLogin();
}

async function handleCancelAgentRunsLogin() {
  await agentRunsSsoStore().cancelLogin();
}

async function handleAgentRunsLoginSuccess() {
  if (!agentRunsSsoEnabled.value) return;
  await agentRunsSsoStore().refreshStatus();
}

async function handlePollOAuthLogin() {
  return client.pollOAuthLogin();
}

async function handleCancelOAuthLogin() {
  return client.cancelOAuthLogin();
}

async function handleGetOAuthRegion() {
  return client.getOAuthRegion();
}

const hostLoginId = computed(() => hostsStore().loginHostId);
function finishHostLogin(hostId: string): void {
  desktopFeedback.clearHostAccount(hostId);
  hostsStore().finishLogin();
}
const hostLoginTitle = computed(() => {
  const hostId = hostLoginId.value;
  return hostId === null ? undefined : t('login.hostTitle', { name: hostsStore().hostLabel(hostId, t) });
});

async function handleWizardLoginSuccess(): Promise<void> {
  completeOnboarding();
  await client.checkAuth();
  await client.load();
  refreshUpgradeRegion();
}

async function handleWizardAgentRunsLoginSuccess(): Promise<void> {
  if (!agentRunsSsoEnabled.value) return;
  completeOnboarding();
  await agentRunsSsoStore().refreshStatus();
  await client.load();
}

async function handleEditMessage(payload: {
  text: string;
  attachments?: TurnAttachment[];
  turnId: string;
  snapshot?: ComposerDocumentSnapshot;
}): Promise<void> {
  const result = await client.undo(payload.turnId);
  if (result === null) return;
  await nextTick();
  conversationPaneRef.value?.loadComposerForEdit(payload.text, payload.attachments, undefined, payload.snapshot);
  conversationPaneRef.value?.notifyUndone();
}

async function handleInterrupt(): Promise<void> {
  const sid = client.activeSessionId.value;
  const pauseQueue = showNativeWorkbench.value && sid && (client.queued.value.length > 0 || promptStore().serverQueuePaused.has(sid));
  await client.abortCurrentPrompt(pauseQueue ? {
    onPauseFailure: () => client.notify({ severity: 'warning', title: '未能确认队列已暂停，请检查等待项后重试。' }),
  } : undefined);
}

const sharedQueuePaused = computed(() => {
  const sid = client.activeSessionId.value;
  return Boolean(sid && promptStore().serverQueuePaused.get(sid));
});
const workbenchQueuePaused = computed(() => {
  const sid = activeSecuritiesSession()?.kimiSessionId;
  return sharedQueuePaused.value || Boolean(showNativeWorkbench.value && sid && sid === client.activeSessionId.value && promptStore().workbenchPausedSessions.has(sid));
});
const workbenchQueueStorageFailed = computed(() => {
  const sid = activeSecuritiesSession()?.kimiSessionId;
  return Boolean(showNativeWorkbench.value && sid && promptStore().workbenchQueueStorageFailures.has(sid));
});
async function handleWorkbenchResumeQueue(): Promise<void> {
  const sid = client.activeSessionId.value;
  if (sid && workbenchQueuePaused.value && !(await client.resumeWorkbenchQueue(sid))) {
    client.notify({ severity: 'warning', title: '未能恢复队列，请检查连接和本地存储后重试。' });
  }
}

async function handleContinue(): Promise<void> {
  const gateSid = client.activeSessionId.value;
  if (!gateSid) return;
  const verdict = await client.ensureChatReady();
  if (verdict !== 'ok') {
    if (verdict !== 'server-auth-required') await actOnGateVerdict(verdict);
    return;
  }
  if (client.activeSessionId.value !== gateSid) return;
  ++sendGeneration;
  await client.continueSession(gateSid);
}

const pendingQuoteInserts = ref<Array<{ quote: string; comment?: string; source?: string; sessionId: string | undefined }>>([]);
watch(
  () => [client.activeSessionId.value, conversationPaneRef.value?.hasInsertableComposer() ?? false] as const,
  ([sid, ready]) => {
    if (pendingQuoteInserts.value.length === 0) return;
    pendingQuoteInserts.value = sweepPendingQuotes(pendingQuoteInserts.value, sid, (item) => {
      if (!ready) return false;
      return conversationPaneRef.value?.insertComposerQuote(item.quote, item.comment, item.source) === true;
    });
  },
);

function handleQuoteAction(payload: SelectionActionPayload, quoteSource?: string): void {
  const comment = payload.action === 'comment' ? payload.comment : undefined;
  if (conversationPaneRef.value?.insertComposerQuote(payload.quote, comment, quoteSource) !== true) {
    pendingQuoteInserts.value = [
      ...pendingQuoteInserts.value,
      { quote: payload.quote, comment, source: quoteSource, sessionId: client.activeSessionId.value },
    ];
  }
}

type ScreenshotCaptureBridgeResult =
  | { status: 'ok'; pngBytes: Uint8Array; comment: string; captureId: string }
  | { status: 'completed' }
  | { status: 'cancelled' }
  | { status: 'denied' }
  | { status: 'error'; reason: string; captureId?: string };

let screenshotInFlight = false;
let awaitingHotkeyScreenshotResult = false;
let hotkeyScreenshotTargetSessionId: string | undefined;
let lastConsumedScreenshotCaptureId: string | undefined;
const pendingScreenshotInserts = ref<Array<{ file: File; comment: string; sessionId: string | undefined }>>([]);

watch(
  () => [client.activeSessionId.value, conversationPaneRef.value?.hasInsertableComposer() ?? false, client.sessions.value.map((session) => session.id).join('\n')] as const,
  ([sid, ready, sessionIds]) => {
    if (pendingScreenshotInserts.value.length === 0) return;
    const known = new Set(sessionIds.split('\n').filter(Boolean));
    const remaining: typeof pendingScreenshotInserts.value = [];
    for (const item of pendingScreenshotInserts.value) {
      if (item.sessionId !== undefined && !known.has(item.sessionId)) {
        client.notify({ severity: 'warning', title: t('composer.screenshotSessionGone') });
        continue;
      }
      if (!ready || item.sessionId !== sid) {
        remaining.push(item);
        continue;
      }
      if (conversationPaneRef.value?.insertScreenshotAnnotation(item.file, item.comment) !== true) remaining.push(item);
    }
    pendingScreenshotInserts.value = remaining;
  },
);

function consumeScreenshotResult(result: ScreenshotCaptureBridgeResult, targetSessionId: string | undefined): void {
  const captureId = result.status === 'ok' ? result.captureId : result.status === 'error' ? result.captureId : undefined;
  if (captureId !== undefined && captureId !== '' && captureId === lastConsumedScreenshotCaptureId) return;
  if (captureId !== undefined && captureId !== '') lastConsumedScreenshotCaptureId = captureId;
  if (result.status === 'ok') {
    const bytes = new Uint8Array(result.pngBytes.byteLength);
    bytes.set(result.pngBytes);
    const file = new File([bytes.buffer], `screenshot-${Date.now()}.png`, { type: 'image/png' });
    const comment = result.comment.trim();
    const canInsertNow = targetSessionId === client.activeSessionId.value
      && conversationPaneRef.value?.hasInsertableComposer() === true;
    if (!canInsertNow || conversationPaneRef.value?.insertScreenshotAnnotation(file, comment) !== true) {
      pendingScreenshotInserts.value = [
        ...pendingScreenshotInserts.value,
        { file, comment, sessionId: targetSessionId },
      ];
    } else {
      conversationPaneRef.value?.focusComposer();
    }
  } else if (result.status === 'error') {
    client.notify({ severity: 'warning', title: t('composer.screenshotFailed') });
  }
}

async function handleScreenshot(): Promise<void> {
  const bridge = (
    window as { kimiDesktop?: { captureScreenshot?: () => Promise<ScreenshotCaptureBridgeResult> } }
  ).kimiDesktop;
  if (typeof bridge?.captureScreenshot !== 'function' || screenshotInFlight) return;
  const targetSessionId = client.activeSessionId.value;
  screenshotInFlight = true;
  try {
    consumeScreenshotResult(await bridge.captureScreenshot(), targetSessionId);
  } finally {
    screenshotInFlight = false;
  }
}

function armHotkeyScreenshot(): void {
  hotkeyScreenshotTargetSessionId = client.activeSessionId.value;
  awaitingHotkeyScreenshotResult = true;
}

function consumeHotkeyScreenshotResult(result: ScreenshotCaptureBridgeResult): void {
  if (!awaitingHotkeyScreenshotResult) return;
  awaitingHotkeyScreenshotResult = false;
  if (screenshotInFlight) return;
  consumeScreenshotResult(result, hotkeyScreenshotTargetSessionId);
}

const previewPanelRootEl = computed(() => panelTabsRef.value?.rootEl ?? null);
const activeQuotePath = computed(() => {
  const active = panel.activeTab.value;
  if (active?.type === 'file') return (active.payload as FileTabPayload).path;
  if (active?.type === 'files') {
    const sid = client.activeSessionId.value;
    return sid ? (filesStore().filePreviewTargetOf(sid)?.path ?? undefined) : undefined;
  }
  if (active?.type === 'diff') return client.selectedDiffPath.value ?? undefined;
  if (active?.type === 'turn-diff') return (active.payload as TurnDiffTabPayload).change.path;
  return undefined;
});
const {
  selectionBubble: previewSelectionBubble,
  selectionKeyboard: previewSelectionKeyboard,
  onMouseup: onPreviewQuoteMouseup,
  onPointerdown: onPreviewQuotePointerdown,
  onBubbleClose: onPreviewQuoteBubbleClose,
  onBubbleAction: onPreviewQuoteBubbleAction,
} = useSelectionQuoteBubble({
  root: previewPanelRootEl,
  containerSelector: PANEL_QUOTE_CONTAINER,
  captureSource: (sel) => captureQuoteSource(sel, activeQuotePath.value ?? ''),
  onAction: (payload, source) => {
    handleQuoteAction(payload, source);
    if (isMobile.value) panel.hidePanel();
  },
});

watch(
  () => [panel.activeTabId.value, panel.panelVisible.value, panel.panelExpanded.value],
  () => {
    onPreviewQuoteBubbleClose();
  },
);

function toEditableAttachments(atts: PromptAttachment[]): TurnAttachment[] {
  const api = getKimiWebApi();
  return atts.map((a) => promptAttachmentToTurnAttachment(api, a));
}

async function actOnGateVerdict(verdict: ChatGateVerdict, restore?: () => void, targetSid?: string): Promise<void> {
  if (verdict === 'ok') return;
  const copy =
    verdict === 'login'
      ? { title: t('login.requiredTitle'), message: t('login.requiredMessage'), confirmLabel: t('login.goToLogin') }
      : verdict === 'upgrade'
        ? { title: t('login.upgradeRequiredTitle'), message: t('login.upgradeRequiredMessage'), confirmLabel: t('login.upgradeNow') }
        : verdict === 'pick-model'
          ? { title: t('login.pickModelTitle'), message: t('login.pickModelMessage'), confirmLabel: t('login.pickModelAction') }
          : {
              title: t('login.configureModelsTitle'),
              message: signedIn.value ? t('login.configureModelsMessage') : t('login.configureModelsGenericMessage'),
              confirmLabel: t('login.configureModelsAction'),
            };
  const confirmed = await confirm({ ...copy, variant: 'primary' });
  restore?.();
  if (!confirmed) return;
  if (verdict === 'login') openLogin();
  else if (verdict === 'upgrade') openUpgrade();
  else if (verdict === 'pick-model') void openModelPicker(targetSid);
  else openProviderSettings();
}

watch([client.sendFailureVerdict, isConfirmOpen], ([payload, confirmOpen]) => {
  if (payload === null || payload.verdict === 'ok') return;
  if (confirmOpen) return;
  client.dismissSendFailureVerdict();
  void actOnGateVerdict(payload.verdict, undefined, payload.sessionId);
});

async function passAuthGate(text: string, attachments: PromptAttachment[], restoreText?: string, restoreEntries?: AttachmentEntry[], snapshot?: ComposerDocumentSnapshot, preserveDraft = false): Promise<boolean> {
  const originSid = client.activeSessionId.value ?? undefined;
  const verdict = await client.ensureChatReady();
  if (verdict === 'ok') return true;
  if (verdict === 'server-auth-required') {
    if (!preserveDraft) restoreDraftAtOrigin(originSid, text, attachments, restoreText, restoreEntries, snapshot);
    return false;
  }
  await actOnGateVerdict(
    verdict,
    preserveDraft ? undefined : () => restoreDraftAtOrigin(originSid, text, attachments, restoreText, restoreEntries, snapshot),
  );
  return false;
}

async function passWorkspaceGateForCommand(text: string, attachments: PromptAttachment[] = [], restoreText?: string, restoreEntries?: AttachmentEntry[], snapshot?: ComposerDocumentSnapshot, preserveDraft = false): Promise<boolean> {
  if (client.activeSessionId.value || client.activeWorkspaceId.value) return true;
  const pick = await confirm({
    title: t('workspace.requiredTitle'),
    message: t('workspace.requiredMessage'),
    confirmLabel: t('conversation.addWorkspace'),
    variant: 'primary',
  });
  if (!preserveDraft) {
    conversationPaneRef.value?.loadComposerForEdit(restoreText ?? text, toEditableAttachments(attachments), restoreEntries, snapshot);
  }
  if (pick) requestWorkspaceDialog();
  return false;
}

async function passCommandGates(text: string, attachments: PromptAttachment[] = [], restoreText?: string, restoreEntries?: AttachmentEntry[], snapshot?: ComposerDocumentSnapshot, preserveDraft = false): Promise<boolean> {
  const originSid = client.activeSessionId.value;
  const originWsId = client.activeWorkspaceId.value;
  if (!(await passAuthGate(text, attachments, restoreText, restoreEntries, snapshot, preserveDraft))) return false;
  if (!(await passWorkspaceGateForCommand(text, attachments, restoreText, restoreEntries, snapshot, preserveDraft))) return false;
  if (client.activeSessionId.value !== originSid || client.activeWorkspaceId.value !== originWsId) {
    if (!preserveDraft) restoreDraftAtOrigin(originSid ?? undefined, text, attachments, restoreText, restoreEntries, snapshot);
    return false;
  }
  if (!useWorkspaceTrust().gateSubmitForTrust()) {
    if (!preserveDraft) restoreDraftAtOrigin(originSid ?? undefined, text, attachments, restoreText, restoreEntries, snapshot);
    return false;
  }
  return true;
}

let sendGeneration = 0;

// `/tower` UI entries show only while the DAEMON reports the experimental
// flag on (GET /meta — the daemon already resolved its env/config into this;
// there is no client-side config fallback). Anything still attempted (typed
// command, stale row) fails the enable write server-side and toasts the
// daemon's own error.
const towerEnabled = computed(() => client.experimentalFlags.value['tower'] === true);

// Mobile settings sheet's tower toggle: the sheet hides the row while the
// flag is off, so this only forwards.
function onToggleTower(): void {
  void client.toggleTowerMode();
}

function enableSwarmMode(): void {
  if (!client.swarmMode.value) client.toggleSwarmMode();
}

async function handleCommand(payload: { cmd: string; attachments: PromptAttachment[]; restoreText?: string; skillName?: string; skillPath?: string; restoreEntries?: AttachmentEntry[]; snapshot?: ComposerDocumentSnapshot; editText?: string; delivery?: 'steer' | 'queue'; preserveDraft?: boolean }): Promise<void> {
  const { cmd, attachments, restoreText, restoreEntries, snapshot, preserveDraft } = payload;
  if (cmd === '/feedback' && payload.skillName === undefined) {
    openGlobalFeedback('command');
    return;
  }
  if (workbenchSubmitBlockedReason.value) return;
  if (cmd === '/compact' || cmd.startsWith('/compact ')) {
    if (!(await passCommandGates(cmd, [], restoreText, restoreEntries, snapshot, preserveDraft))) return;
    const result = client.compact(commandArgumentText(cmd, snapshot) || undefined);
    if (result === undefined) {
      if (!preserveDraft) {
        conversationPaneRef.value?.loadComposerForEdit(restoreText ?? cmd, toEditableAttachments(attachments), restoreEntries, snapshot);
      }
      client.notify({ severity: 'warning', title: t('commands.compact.requiresSession') });
      return;
    }
    if (result === 'duplicate' || result === 'compacting') {
      if (!preserveDraft) {
        conversationPaneRef.value?.loadComposerForEdit(restoreText ?? cmd, toEditableAttachments(attachments), restoreEntries, snapshot);
      }
      client.notify({
        severity: 'warning',
        title: t(result === 'duplicate' ? 'commands.compactQueue.alreadyQueued' : 'commands.compactQueue.compacting'),
      });
    }
    return;
  }
  if (cmd === '/swarm' || cmd.startsWith('/swarm ')) {
    const arg = cmd.slice('/swarm'.length).trim();
    if (arg === 'on') enableSwarmMode();
    else if (arg === 'off') client.setSwarmMode(false);
    else if (arg) {
      const originSid = client.activeSessionId.value;
      if (showNativeWorkbench.value && activeSecuritiesDesk()?.workspaceId && client.activeWorkspaceId.value !== activeSecuritiesDesk()?.workspaceId) {
        client.notify({ severity: 'warning', title: '工作台项目未就绪，未发送技能请求。' });
        return;
      }
      if (!(await passCommandGates(cmd, attachments, restoreText, restoreEntries, snapshot))) return;
      enableSwarmMode();
      const prompt = client.createPromptEnvelope(commandPromptContent(cmd, attachments, snapshot));
      if (payload.delivery === 'steer') {
        const generation = ++sendGeneration;
        const outcome = await client.steerPrompt(prompt, payload.editText, originSid ?? undefined);
        if (outcome === 'rejected') restoreDraftAfterFailedSend(generation, originSid ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot);
        return;
      }
      const forceQueue = payload.delivery === 'queue';
      const generation =
        forceQueue || (client.wouldEnqueuePrompt() && !client.wouldSteerPrompt())
          ? sendGeneration
          : ++sendGeneration;
      const sid = client.activeSessionId.value;
      const outcome = await client.sendPrompt(
        prompt,
        payload.editText,
        forceQueue ? { recoverConflicts: true, forceQueue: true } : undefined,
      );
      if (outcome === 'rejected') restoreDraftAfterFailedSend(generation, sid ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot);
    }
    else void client.toggleSwarmMode();
    return;
  }
  if (cmd === '/tower' || cmd.startsWith('/tower ')) {
    const arg = cmd.slice('/tower'.length).trim();
    if (arg === 'on') {
      void client.setTowerMode(true);
    } else if (arg === 'off') {
      void client.setTowerMode(false);
    } else if (arg === '') {
      void client.toggleTowerMode();
    } else if (arg === 'status') {
      if (!(await passCommandGates(cmd, [], restoreText, restoreEntries, snapshot))) return;
      ++sendGeneration;
      void client.sendTowerPrompt(TOWER_STATUS_PROMPT);
    } else if (arg === 'teardown') {
      if (!(await passCommandGates(cmd, [], restoreText, restoreEntries, snapshot))) return;
      ++sendGeneration;
      void client.sendTowerPrompt(TOWER_TEARDOWN_PROMPT);
    } else {
      void client.setTowerMode(true, commandArgumentText(cmd, snapshot));
    }
    return;
  }
  if (cmd === '/goal' || cmd.startsWith('/goal ')) {
    const arg = cmd.slice('/goal'.length).trim();
    if (arg === 'pause' || arg === 'resume' || arg === 'cancel') client.controlGoal(arg);
    else if (arg) {
      if (showNativeWorkbench.value && activeSecuritiesDesk()?.workspaceId && client.activeWorkspaceId.value !== activeSecuritiesDesk()?.workspaceId) {
        client.notify({ severity: 'warning', title: '工作台项目未就绪，未发送技能请求。' });
        return;
      }
      if (!(await passCommandGates(cmd, attachments, restoreText, restoreEntries, snapshot))) return;
      const forceQueue = payload.delivery === 'queue';
      const generation =
        forceQueue || (payload.delivery !== 'steer' && client.wouldEnqueuePrompt() && !client.wouldSteerPrompt())
          ? sendGeneration
          : ++sendGeneration;
      const started = await client.createGoal(
        commandPromptContent(cmd, attachments, snapshot),
        payload.delivery || payload.editText
          ? { delivery: payload.delivery, editText: payload.editText }
          : undefined,
      );
      if (started.promptRejected || started.sessionId === null) {
        restoreDraftAfterFailedSend(generation, started.sessionId ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot);
      }
    }
    else client.toggleGoalMode();
    return;
  }
  if (cmd === '/btw' || cmd.startsWith('/btw ')) {
    if (!client.activeSessionId.value) {
      conversationPaneRef.value?.loadComposerForEdit(restoreText ?? cmd, toEditableAttachments(attachments), restoreEntries, snapshot);
      client.notify({ severity: 'warning', title: t('sideChat.requiresSession') });
      return;
    }
    const arg = cmd.slice('/btw'.length).trim();
    if (!arg) {
      toggleBtwPanel();
    } else {
      const sideChatFocus = armSideChatFocus();
      if (!(await passCommandGates(cmd, attachments, restoreText, restoreEntries, snapshot))) {
        sideChatFocus.focusWhenReady();
        return;
      }
      const generation = ++sendGeneration;
      try {
        const result = await panel.openSideChatTab(commandPromptContent(cmd, attachments, snapshot));
        if (!result.sent) restoreDraftAfterFailedSend(generation, result.sessionId ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot);
      } finally { sideChatFocus.focusWhenReady(); }
    }
    return;
  }
  switch (cmd) {
    case '/new':
    case '/clear':
      setSessionIntent('slash_command');
      handleCreateSession();
      break;
    case '/fork':
      void client.forkSession();
      break;
    case '/reload':
      track('session_menu_action', { action: 'reload' });
      void client.reloadSession();
      break;
    case '/export':
      void client.exportSessionWithToast();
      break;
    case '/undo':
      void client.undo();
      break;
    case '/status':
      showStatusPanel.value = true;
      break;
    case '/login':
      openLogin();
      break;
    default: {
      const space = cmd.indexOf(' ');
      const name = payload.skillName ?? stripSkillPrefix((space === -1 ? cmd : cmd.slice(0, space)).slice(1));
      const args = payload.skillName
        ? skillCommandArgs(cmd, payload.skillName, restoreText)
        : space === -1
          ? undefined
          : cmd.slice(space + 1).trim() || undefined;
      if (!name) break;
      const generation = ++sendGeneration;
      const originWorkbenchSession = showNativeWorkbench.value ? activeSecuritiesSession() : undefined;
      if (showNativeWorkbench.value && activeSecuritiesDesk()?.workspaceId && client.activeWorkspaceId.value !== activeSecuritiesDesk()?.workspaceId) {
        client.notify({ severity: 'warning', title: '工作台项目未就绪，未发送技能请求。' });
        return;
      }
      if (!(await passCommandGates(cmd, attachments, restoreText, restoreEntries, snapshot))) return;
      const retryPrompt = originWorkbenchSession
        ? client.createPromptEnvelope({ text: `/${name}${args ? ` ${args}` : ''}`, attachments, snapshot, skills: [{ name, path: payload.skillPath, args: skillActivationArgs(args, snapshot) }] })
        : undefined;
      if (!client.activeSessionId.value && client.activeWorkspaceId.value) {
        const workspaceId = client.activeWorkspaceId.value;
        const { sessionId: createdId, activated } = await client.startSessionAndActivateSkill(
          workspaceId,
          name,
          args,
          attachments,
          snapshot,
          payload.skillPath,
          { strictWorkspace: Boolean(originWorkbenchSession && activeSecuritiesDesk()?.workspaceId) },
        );
        if (originWorkbenchSession && createdId && !bindKimiSession(originWorkbenchSession, createdId)) {
          client.notify({ severity: 'warning', title: '工作台会话关联失败，请从普通会话查看结果。' });
        }
        if (!activated && (createdId !== null || client.activeWorkspaceId.value === workspaceId)) {
          restoreDraftAfterFailedSend(generation, createdId ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot, Boolean(originWorkbenchSession), retryPrompt);
        }
      } else {
        const sid = client.activeSessionId.value;
        void client.activateSkill(name, args, attachments, undefined, { snapshot, skillPath: payload.skillPath }).then((ok) => {
          if (ok) return;
          restoreDraftAfterFailedSend(generation, sid ?? undefined, cmd, attachments, restoreText, restoreEntries, snapshot, Boolean(originWorkbenchSession), retryPrompt);
        });
      }
      break;
    }
  }
}

let promptDispatchInFlight = 0;
let promptDispatchSequence = 0;

function beginPromptDispatch(): number {
  promptDispatchInFlight = ++promptDispatchSequence;
  return promptDispatchInFlight;
}

function releasePromptDispatch(owner: number): void {
  if (promptDispatchInFlight === owner) promptDispatchInFlight = 0;
}

async function passWorkbenchReportGate(payload: { text: string; attachments: PromptAttachment[]; snapshot?: ComposerDocumentSnapshot }): Promise<boolean> {
  if (!showNativeWorkbench.value) return true;
  const session = activeSecuritiesSession();
  const desk = activeSecuritiesDesk();
  if (!session || workbenchState.builder || desk?.role !== 'research' || desk.blank) return true;
  const sources = [...(session.materialCatalog ?? []).filter(item => item.kind === '稿件' || item.kind === '文件').map(item => formatMaterialQuote(item).source), ...(selectedReportSources.get(session.id) ?? []), ...desk.shared.filter((item) => item.kind === '文件').map((item) => formatMaterialQuote(item).source)];
  const result = reportReviewReadiness({ text: payload.text, snapshot: payload.snapshot, reportSources: sources, hasFile: payload.attachments.some((item) => item.kind === 'file') });
  if (result === 'missing') {
    workbenchReportError.value = '请选择要检查的报告，可选择资料、上传或粘贴正文。';
    return false;
  }
  workbenchReportError.value = '';
  if (result !== 'confirm' && result !== 'confirm-file') return true;
  const sessionId = session.id;
  const confirmed = await confirm(result === 'confirm-file'
    ? { title: '确认报告文件', message: '无法自动判断附件是否为待检查的研究报告。请确认附件包含报告后再发送。', confirmLabel: '附件包含报告', variant: 'primary' }
    : { title: '确认报告正文', message: '无法自动判断输入的文字是否包含报告正文。已粘贴报告正文后，请确认并发送。', confirmLabel: '已包含报告正文', variant: 'primary' });
  return confirmed && showNativeWorkbench.value && activeSecuritiesSession()?.id === sessionId;
}

async function handleSteer(payload: { text: string; attachments: PromptAttachment[]; restoreText?: string; editText?: string; restoreEntries?: AttachmentEntry[]; snapshot?: ComposerDocumentSnapshot; skills?: { name: string; path?: string }[] }): Promise<void> {
  if (workbenchSubmitBlockedReason.value || promptDispatchInFlight !== 0) return;
  const owner = beginPromptDispatch();
  try {
    await handleSteerDispatch(payload, owner);
  } finally {
    releasePromptDispatch(owner);
  }
}

async function handleSteerDispatch(payload: { text: string; attachments: PromptAttachment[]; restoreText?: string; editText?: string; restoreEntries?: AttachmentEntry[]; snapshot?: ComposerDocumentSnapshot; skills?: { name: string; path?: string }[] }, owner: number): Promise<void> {
  if (!(await passWorkbenchReportGate(payload))) return;
  const generation = ++sendGeneration;
  const gateSid = client.activeSessionId.value;
  const workbenchOrigin = Boolean(showNativeWorkbench.value && activeSecuritiesSession()?.kimiSessionId === gateSid);
  const restore = () => {
    if (workbenchOrigin || generation === sendGeneration) restoreDraftAtOrigin(gateSid ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot);
  };
  const verdict = await client.ensureChatReady();
  if (verdict !== 'ok') {
    if (verdict !== 'server-auth-required') await actOnGateVerdict(verdict);
    restore();
    return;
  }
  if ((client.activeSessionId.value ?? undefined) !== gateSid) { restore(); return; }
  const prompt = client.createPromptEnvelope({ text: payload.text, attachments: payload.attachments, skills: payload.skills, snapshot: payload.snapshot });
  releasePromptDispatch(owner);
  conversationPaneRef.value?.clearComposerAfterDispatch(payload.snapshot);
  const outcome = await client.steerPrompt(prompt, payload.editText ?? payload.restoreText);
  if (outcome === 'rejected') restoreDraftAfterFailedSend(generation, gateSid ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot, workbenchOrigin, prompt);
}

async function handleSteerQueued(promptId: string): Promise<void> {
  const gateSid = client.activeSessionId.value ?? undefined;
  const verdict = await client.ensureChatReady();
  if (verdict !== 'ok') {
    if (verdict !== 'server-auth-required') await actOnGateVerdict(verdict);
    return;
  }
  if ((client.activeSessionId.value ?? undefined) !== gateSid) return;
  sendGeneration++;
  void client.steerQueued(promptId);
}

function restoreDraftAtOrigin(originSid: string | undefined, text: string, attachments: PromptAttachment[], restoreText?: string, restoreEntries?: AttachmentEntry[], snapshot?: ComposerDocumentSnapshot) {
  return restoreSendDraftAtOrigin(originSid || undefined, { text: restoreText ?? text, attachments, restoreEntries, snapshot }, {
    activeSessionId: () => client.activeSessionId.value || undefined,
    composer: () => {
      const pane = conversationPaneRef.value;
      if (!pane) return null;
      return {
        isComposerEmpty: () => pane.isComposerEmpty(),
        loadRecoveredDraft: (draft) => pane.loadComposerForEdit(draft.text, toEditableAttachments(draft.attachments ?? []), draft.restoreEntries, draft.snapshot),
      };
    },
  });
}

function restoreDraftAfterFailedSend(generation: number, originSid: string | undefined, text: string, attachments: PromptAttachment[], restoreText?: string, restoreEntries?: AttachmentEntry[], snapshot?: ComposerDocumentSnapshot, workbenchOrigin = false, prompt?: PromptEnvelope): void {
  if (!workbenchOrigin && generation !== sendGeneration) return;
  const outcome = restoreDraftAtOrigin(originSid, text, attachments, restoreText, restoreEntries, snapshot);
  if (workbenchOrigin && originSid && prompt && outcome === 'kept-in-history') {
    promptStore().retainFailedWorkbenchPrompt(originSid, prompt, restoreText);
  }
}

async function handleSubmit(payload: SubmitPayload): Promise<void> {
  if (workbenchSubmitBlockedReason.value || promptDispatchInFlight !== 0) return;
  const owner = beginPromptDispatch();
  try {
    if (workbenchDraftHome.value) {
      const origin = conversationPaneRef.value;
      const navigation = client.sessionNavigationGeneration();
      const stillOnHome = () => workbenchDraftHome.value && client.sessionNavigationGeneration() === navigation && conversationPaneRef.value === origin;
      if (client.chatGateVerdict.value === 'login') {
        if (!(await passAuthGate(payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot, true)) || !stillOnHome()) return;
      }
      const existing = draftWorkbench.value;
      const desk = existing ?? await createWorkbench('research', '默认工作台', undefined, true, true);
      if (!desk) {
        client.notify({ severity: 'warning', title: createWorkbenchError.value || '请先选择工作台' });
        return;
      }
      if (!stillOnHome()) return;
      const initial = existing ? undefined : desk.sessions.find(item => item.kimiSessionId === desk.binding?.anchorId && !item.archived);
      origin?.clearComposerAfterDispatch(payload.snapshot);
      const session = initial ?? newSecuritiesSession(desk);
      if (initial) openSecuritiesSession(desk, initial);
      await nextTick();
      await workbenchActivationResult;
      if (!workbenchChatReady.value || activeSecuritiesSession()?.id !== session.id) {
        restoreDraftAtOrigin(session.kimiSessionId, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot);
        return;
      }
    }
    await handleSubmitDispatch(payload, owner);
  } finally {
    releasePromptDispatch(owner);
  }
}

async function handleSubmitDispatch(payload: SubmitPayload, owner: number): Promise<void> {
  if (!(await passWorkbenchReportGate(payload))) {
    restoreDraftAtOrigin(client.activeSessionId.value ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot);
    return;
  }
  const originWorkbenchSession = showNativeWorkbench.value ? activeSecuritiesSession() : undefined;
  const gateSid = client.activeSessionId.value;
  if (originWorkbenchSession && (!workbenchChatReady.value || (originWorkbenchSession.kimiSessionId ?? null) !== (gateSid || null))) {
    client.notify({ severity: 'warning', title: '工作台会话尚未就绪，请重新选择会话。' });
    return;
  }
  const gateWsId = client.activeWorkspaceId.value;
  if (originWorkbenchSession && activeSecuritiesDesk()?.workspaceId && gateWsId !== activeSecuritiesDesk()?.workspaceId) {
    client.notify({ severity: 'warning', title: '工作台项目未就绪，未发送消息。' });
    return;
  }
  if (!(await passAuthGate(payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot))) return;
  if (client.activeSessionId.value !== gateSid || client.activeWorkspaceId.value !== gateWsId) {
    restoreDraftAtOrigin(gateSid ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot);
    return;
  }
  const task = originWorkbenchSession?.advisorDraftTask;
  const advisorTask = task && task.projectId === gateWsId ? task : undefined;
  if (task && !advisorTask) {
    restoreDraftAtOrigin(gateSid ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot);
    return;
  }
  const prompt = client.createPromptEnvelope({
    text: payload.text,
    attachments: payload.attachments,
    skills: payload.skills,
    snapshot: payload.snapshot,
    ...(advisorTask ? { advisorTask } : {}),
  });
  const forceQueue = payload.forceQueue || advisorTask !== undefined;
  const generation =
    forceQueue || (client.wouldEnqueuePrompt() && !client.wouldSteerPrompt())
      ? sendGeneration
      : ++sendGeneration;
  const wsId = client.activeWorkspaceId.value;
  if (!client.activeSessionId.value && wsId) {
    releasePromptDispatch(owner);
    conversationPaneRef.value?.clearComposerAfterDispatch(payload.snapshot);
    const started = await client.startSessionAndSendPrompt(wsId, prompt, { strictWorkspace: Boolean(originWorkbenchSession && activeSecuritiesDesk()?.workspaceId) });
    if (advisorTask && originWorkbenchSession && !started.promptRejected && started.sessionId &&
      originWorkbenchSession.advisorDraftTask === task) delete originWorkbenchSession.advisorDraftTask;
    if (originWorkbenchSession && started.sessionId && !bindKimiSession(originWorkbenchSession, started.sessionId)) {
      client.notify({ severity: 'warning', title: '工作台会话关联失败，请从普通会话查看结果。' });
    }
    if (started.promptRejected || (started.sessionId === null && started.concurrent !== true)) {
      if (advisorTask && originWorkbenchSession && !originWorkbenchSession.advisorDraftTask) {
        originWorkbenchSession.advisorDraftTask = advisorTask;
      }
      restoreDraftAfterFailedSend(generation, started.sessionId ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot, Boolean(originWorkbenchSession), prompt);
    }
    return;
  }
  if (!client.activeSessionId.value && !wsId) {
    pendingWorkbenchSession = originWorkbenchSession;
    pendingWorkspaceSubmit.value = {
      prompt,
      restoreText: payload.restoreText,
      editText: payload.editText,
      restoreEntries: payload.restoreEntries,
    };
    const pick = await confirm({
      title: t('workspace.requiredTitle'),
      message: t('workspace.requiredMessage'),
      confirmLabel: t('conversation.addWorkspace'),
      variant: 'primary',
    });
    if (pick) {
      requestWorkspaceDialog();
    } else {
      pendingWorkbenchSession = undefined;
      dropPendingWorkspaceSubmit();
    }
    return;
  }
  const sid = client.activeSessionId.value;
  releasePromptDispatch(owner);
  conversationPaneRef.value?.clearComposerAfterDispatch(payload.snapshot);
  const outcome = await client.sendPrompt(
    prompt,
    payload.editText ?? payload.restoreText,
    { recoverConflicts: true, forceQueue, ...(showNativeWorkbench.value ? { workbench: true } : {}) },
  );
  if (advisorTask && originWorkbenchSession && outcome !== 'rejected' &&
    originWorkbenchSession.advisorDraftTask === task) delete originWorkbenchSession.advisorDraftTask;
  if (outcome === 'rejected') {
    if (advisorTask && originWorkbenchSession && !originWorkbenchSession.advisorDraftTask) {
      originWorkbenchSession.advisorDraftTask = advisorTask;
    }
    restoreDraftAfterFailedSend(generation, sid ?? undefined, payload.text, payload.attachments, payload.restoreText, payload.restoreEntries, payload.snapshot, Boolean(originWorkbenchSession), prompt);
  }
}

type WorkspaceDialogState =
  | { mode: 'create'; dirs: string[]; hostId?: string }
  | { mode: 'edit'; id: string; name: string; dirs: string[]; hostId?: string; primaryImmutable: boolean };

const workspaceDialog = ref<WorkspaceDialogState | null>(null);
const workspaceDialogBusy = ref(false);
const remoteHosts = computed(() => hostsStore().hosts);
const {
  folderPickerRequest,
  pickWorkspaceFolders,
  pickRemoteWorkspaceDirs,
  completeWorkspaceFolderPicker,
  cancelWorkspaceFolderPicker,
} = useWorkspaceFolderPicker();

function requestWorkspaceDialog(hostId?: string): void {
  workspaceDialog.value = { mode: 'create', dirs: [], hostId: hostId ?? defaultCreateHostId() };
}

function openWorkspaceEditor(ws: WorkspaceView): void {
  const full = workspaces.workspaces.find((w) => w.id === ws.id);
  workspaceDialog.value = {
    mode: 'edit',
    id: ws.id,
    name: full?.name ?? ws.name,
    dirs: [ws.root, ...(full?.additionalDirs ?? [])],
    hostId: ws.hostId,
    primaryImmutable: full?.kind !== 'managed',
  };
}

async function importProjectConfigDirs(primary: string, hostId?: string): Promise<string[] | undefined> {
  return fetchWorkspaceProjectConfigDirs(primary, hostId);
}

async function pickMoreWorkspaceDirs(): Promise<string[]> {
  return pickWorkspaceDirectoryWithFallback({
    title: t('workspace.dialog.addDirs'),
    fallback: () => pickWorkspaceFolders(),
  });
}

function closeWorkspaceDialog(): void {
  pendingWorkbenchSession = undefined;
  const dialog = workspaceDialog.value;
  workspaceDialog.value = null;
  if (dialog?.mode === 'create') {
    pendingSecuritiesTask = undefined;
    workspaces.resetCreateWorkspaceAttempt();
    dropPendingWorkspaceSubmit();
  }
}

async function onWorkspaceDialogSubmit(payload: { name: string; dirs: string[]; hostId?: string; projectConfigDirs: string[] }): Promise<void> {
  const dialog = workspaceDialog.value;
  if (dialog === null) return;
  workspaceDialogBusy.value = true;
  try {
    if (dialog.mode === 'create') {
      const created = await createWorkspace({ paths: payload.dirs, name: payload.name, hostId: payload.hostId });
      if (created === undefined) return;
      const originWorkbenchSession = pendingWorkbenchSession;
      await completeWorkspaceCreation();
      if (originWorkbenchSession && showNativeWorkbench.value && activeSecuritiesSession()?.id === originWorkbenchSession.id && client.activeSessionId.value) {
        if (!bindKimiSession(originWorkbenchSession, client.activeSessionId.value)) client.notify({ severity: 'warning', title: '工作台会话关联失败，请从普通会话查看结果。' });
      }
      const pending = pendingSecuritiesTask;
      pendingSecuritiesTask = undefined;
      if (pending) await openSecuritiesTask(pending.skill, pending.text, pending.title);
      track('native_feature_used', { feature: 'workspace_picker' });
    } else {
      const current = workspaces.workspaces.find((w) => w.id === dialog.id);
      const saved = await saveWorkspace({
        id: dialog.id,
        ...(payload.name !== (current?.name ?? dialog.name) ? { name: payload.name } : {}),
        additionalDirs: payload.dirs.slice(1),
        primary: payload.dirs[0],
        projectConfigDirs: payload.projectConfigDirs,
      });
      if (!saved) return;
    }
    workspaceDialog.value = null;
  } finally {
    workspaceDialogBusy.value = false;
  }
}

async function handleAddWorkspace(root: string): Promise<void> {
  const added = await addWorkspace(root);
  if (!added) {
    addWorkspaceError.value = t('workspace.addFailed');
    showAddWorkspace.value = true;
  }
}

async function handleDropWorkspacePaths(paths: string[]): Promise<void> {
  for (const path of paths) {
    const added = await addWorkspace(path);
    if (!added) {
      addWorkspaceError.value = t('workspace.addFailed');
      showAddWorkspace.value = true;
      break;
    }
    track('native_feature_used', { feature: 'workspace_drop' });
  }
}

async function openWorkspaceByRoot(root: string, newChat = false): Promise<void> {
  if (newChat) {
    handleCloseAddWorkspace();
    await nextTick();
  }
  const existing = openMostRecentWorkspaceByRoot(root, newChat);
  if (existing) {
    if (!workbenchWorkspaceIds.value.has(existing.id)) workbenchState.active = false;
    if (newChat) focusComposerAfterDraft();
    return;
  }
  const added = newChat ? await client.addWorkspaceByPath(root) : await addWorkspace(root);
  if (!added) {
    addWorkspaceError.value = t('workspace.addFailed');
    showAddWorkspace.value = true;
  } else if (newChat && client.activeWorkspaceId.value) {
    if (!workbenchWorkspaceIds.value.has(client.activeWorkspaceId.value)) workbenchState.active = false;
    focusComposerAfterDraft();
  }
}

function focusComposerAfterDraft(): void {
  void nextTick(() => {
    conversationPaneRef.value?.focusComposer();
  });
}

function openWorkbenchCapabilities(): void {
  if (client.experimentalFlags.value['securities_workspace']) {
    workbenchState.active = false;
    client.openCapabilities();
  } else {
    workbenchPluginSettingsRequested.value = true;
    showSettings.value = true;
  }
}

function openSettingsFromButton(): void {
  if (!showSettings.value) runShortcutAction('openSettings', 'button');
}

function notifyKnowledge(message: string): void {
  warningsStore().pushWarning(message);
}

let knowledgeStoresReady: Promise<void> | null = null;

function wireKnowledgeStores(): Promise<void> {
  const library = libraryStore();
  const meetings = meetingsStore();
  library.setToast(notifyKnowledge);
  meetings.setToast(notifyKnowledge);
  meetings.setLibraryBridge({
    create: (spec) => library.create(spec),
    select: (id) => library.select(id),
    removeAssets: (ids) => library.removeAssets(ids),
    removeByMeetingIds: (ids) => library.removeByMeetingIds(ids),
    flush: () => library.flush(),
  });
  library.setAttachHandler((snapshot, containerId) => {
    void containerId;
    void snapshot;
    return false;
  });
  library.setContainers([]);
  if (!knowledgeStoresReady) {
    knowledgeStoresReady = Promise.all([library.hydrate(), meetings.hydrate()]).then(() => undefined);
  }
  return knowledgeStoresReady;
}

async function openMeetingsView(): Promise<void> {
  await wireKnowledgeStores();
  client.openMeetings();
}

async function openLibraryView(): Promise<void> {
  await wireKnowledgeStores();
  client.openLibrary();
}

async function openKnowledgeAsset(assetId?: string): Promise<void> {
  await wireKnowledgeStores();
  if (assetId) libraryStore().select(assetId);
  client.openLibrary();
}

function injectKnowledgeIntoChat(files: File[], prompt: string): boolean {
  handleCreateSession();
  void nextTick(() => {
    const pane = conversationPaneRef.value;
    if (!pane?.insertKnowledgeReference || !pane.insertKnowledgeReference(files, prompt)) {
      notifyKnowledge(t('meeting.discussReady'));
    }
  });
  return true;
}

async function startMeetingConversation(meeting: MeetingItem): Promise<void> {
  await wireKnowledgeStores();
  if (!hasMeetingContent(meeting)) {
    notifyKnowledge(t('meeting.discussEmpty'));
    return;
  }
  const file = meetingReferenceFile(meeting);
  const files = file ? [file] : [];
  injectKnowledgeIntoChat(files, knowledgeAtPrompt(meeting.title, 'meeting'));
  notifyKnowledge(t('meeting.discussReady'));
}

async function referenceLibraryAsset(payload: { assetId: string; containerId: string }): Promise<void> {
  await wireKnowledgeStores();
  const library = libraryStore();
  const asset = library.ensureAsset(payload.assetId);
  if (!asset) return;
  library.attachToWorkspace(asset.id, payload.containerId);
  const file = assetReferenceFile(asset);
  injectKnowledgeIntoChat([file], knowledgeAtPrompt(asset.title, 'library'));
  notifyKnowledge(t('library.referenceConfirm'));
}

function setColorSchemeFromSettings(
  scheme: ColorScheme,
  sourcePanel: 'settings' | 'mobile_settings' = 'settings',
): void {
  client.setColorScheme(scheme);
  track('settings_changed', { key: 'theme', value: scheme, source_panel: sourcePanel });
}

function setFontScaleFromSettings(
  scale: FontScale,
  sourcePanel: 'settings' | 'mobile_settings' = 'settings',
): void {
  client.setFontScale(scale);
  track('settings_changed', { key: 'font-size', value: scale, source_panel: sourcePanel });
}

function prepareCase(id: keyof typeof prompts, materials: SecuritiesMaterial[]): void {
  const session = activeSecuritiesSession();
  const pane = conversationPaneRef.value;
  if (!session || !pane || !workbenchChatReady.value || session.id !== readyWorkbenchSessionId.value ||
      materials.some(item => item.customer && item.customer !== session.customer)) return;
  const oldCases = currentWorkbenchMaterials.value.filter(item => item.id.startsWith('case-'));
  const sameTask = workbenchSnapshot.value?.snapshot?.doc.content?.some(paragraph =>
    paragraph.content?.some(node => node.type === 'text' && node.text?.includes(prompts[id])));
  const sameSelection = sameTask && oldCases.length === materials.length && oldCases.every((item, index) => {
    const selected = materials[index];
    return selected && selected.id === item.id && selected.version === item.version && selected.content === item.content;
  });
  if (!sameSelection) for (const item of oldCases) removeWorkbenchMaterial(item);
  if (!pane.prependComposerTaskPrompt(prompts[id])) return;
  if (sameSelection) {
    if (viewportWidth.value <= 980) showWorkbenchPanel(false);
    return;
  }
  let prepared = 0;
  for (const item of materials) handleWorkbenchMaterial(item, success => {
    if (success && ++prepared === materials.length && viewportWidth.value <= 980) showWorkbenchPanel(false);
  });
}

function prepareMarketBrief(materials: SecuritiesMaterial[]): void {
  const session = activeSecuritiesSession();
  const pane = conversationPaneRef.value;
  if (!session || !pane || !workbenchChatReady.value || session.id !== readyWorkbenchSessionId.value) return;
  if (!pane.prependComposerTaskPrompt(marketBriefPrompt)) return;
  for (const old of currentWorkbenchMaterials.value) {
    if (!old.id.startsWith('range-')) continue;
    const quote = formatMaterialQuote(old);
    pane.removeComposerQuote(quote.source, quote.text);
  }
  for (const material of materials) handleWorkbenchMaterial(material, () => {});
}
const workbenchEvidence = computed(() => {
  const session = activeSecuritiesSession();
  if (!showNativeWorkbench.value || !session?.kimiSessionId || session.kimiSessionId !== client.activeSessionId.value) return new Map<string, SecuritiesMaterial[]>();
  return marketEvidence(client.turns.value, session.kimiSessionId, session.materialCatalog ?? []);
});
const sentMarket = computed(() => [...new Set([...workbenchEvidence.value.values()].flat())].toReversed());
const finishedWorkbenchReply = ref<string>();
watch([client.turnActive, client.activeSessionId], ([running, id], [wasRunning, previous]) => {
  finishedWorkbenchReply.value = wasRunning && !running && id && id === previous && workbenchPanelReady.value
    ? client.turns.value.findLast(turn => turn.role === 'assistant')?.id
    : undefined;
});
const advisorEvidenceMessages = computed(() => {
  if (!activeAdvisorProject.value || activeSecuritiesSession()?.kimiSessionId !== client.activeSessionId.value) {
    return new Map<string, string>();
  }
  return new Map(client.turns.value.filter(turn =>
    turn.role === 'user' && turn.promptIds?.length && turn.text.trim() && !turn.skillActivation && !turn.pluginCommand)
    .map(turn => [turn.id, turn.text]));
});

function openAdvisorEvidenceFromChat(turnId: string): void {
  const text = advisorEvidenceMessages.value.get(turnId);
  if (!text) return;
  const selection = window.getSelection()?.toString();
  workbenchRef.value?.openAdvisorEvidence(turnId, selection && text.includes(selection) ? selection : text);
}

const advisorReplyResults = computed(() => {
  const results = new Map<string, { id: string; label: string; target: 'followups' | 'artifacts' }[]>();
  if (!activeAdvisorProject.value || activeSecuritiesSession()?.kimiSessionId !== client.activeSessionId.value) return results;
  for (const turn of client.turns.value) {
    if (turn.role !== 'assistant') continue;
    const references = turn.blocks?.flatMap(block => {
      if (block.kind !== 'tool' || block.tool.status !== 'ok') return [];
      const label = block.tool.name === 'SubmitFollowupAnalysis' ? '查看回访分析'
        : block.tool.name === 'SubmitFollowupPreparation' ? '查看回访建议'
        : block.tool.name === 'SubmitAdvisorRecap' ? '查看纪要和跟进消息'
        : block.tool.name === 'ArchiveAdvisorVisit' ? '查看回访归档' : undefined;
      if (!label) return [];
      try {
        const receipt: unknown = JSON.parse(block.tool.output?.join('\n') ?? '');
        if (!receipt || typeof receipt !== 'object' || !('resultId' in receipt) ||
          typeof receipt.resultId !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.resultId)) return [];
        const target = block.tool.name === 'SubmitAdvisorRecap' || block.tool.name === 'ArchiveAdvisorVisit' ? 'artifacts' : 'followups';
        return [{ id: receipt.resultId, label, target } as const];
      } catch {
        return [];
      }
    }) ?? [];
    if (references.length) results.set(turn.id, references);
  }
  return results;
});
const workbenchRealReplies = computed(() => {
  const sessionId = client.activeSessionId.value;
  if (!showNativeWorkbench.value || !sessionId || activeSecuritiesSession()?.kimiSessionId !== sessionId) return [];
  const turns = client.turns.value;
  const lastAssistant = turns.findLastIndex((turn) => turn.role === 'assistant');
  let request: typeof turns[number] | undefined;
  return turns.flatMap((turn, index) => {
    if (turn.role === 'user') request = turn;
    const candidate = realReplyCandidate(turn, sessionId, client.turnActive.value && index === lastAssistant);
    if (!candidate) return [];
    const completed = Date.parse(turn.endedAt ?? turn.createdAt ?? '');
    if (Number.isFinite(completed)) candidate.completedAt = completed;
    if (request && !request.steered &&
        (request.daemonTurnId === undefined || turn.daemonTurnId === undefined || request.daemonTurnId === turn.daemonTurnId)) {
      const inputs = workbenchEvidence.value.get(request.id);
      candidate.taskTitle = completedTask(request.text, candidate.text);
      if (inputs?.length) candidate.sentSources = inputs;
      if (request.text.includes('晨会简报') && inputs && inputs.filter(item => item.id.startsWith('range-')).length >= 2 && candidate.text.includes('晨会') &&
          inputs.some(item => item.security && candidate.text.includes(item.security))) {
        candidate.briefSources = inputs.filter(item => item.id.startsWith('range-'));
      }
    }
    request = undefined;
    return [candidate];
  }).toReversed();
});

const replyResults = computed(() => {
  const session = activeSecuritiesSession();
  const results = new Map<string, { sources: SecuritiesMaterial[]; drafts: SecuritiesSession['drafts'] }>();
  if (session) {
    for (const reply of workbenchRealReplies.value) {
      const drafts = replyDrafts(session, reply.turnId);
      if (drafts.length || reply.sentSources?.length) {
        results.set(reply.turnId, { sources: citedSources(reply), drafts });
      }
    }
  }
  return results;
});

function openMobileWorkbench(id: string): void {
  const desk = workbenchState.desks.find(item => item.id === id && !item.archived);
  const recent = desk?.sessions.filter(item => !item.archived && !item.customer && !item.workbenchAuthoring).toSorted((a, b) => b.updated - a.updated)[0];
  if (desk && recent) openSecuritiesSession(desk, recent);
  else if (desk) newSecuritiesSession(desk);
}

function handleSelectWorkbench(id: string): void {
  const target = workbenchState.desks.find((desk) => desk.id === id && !desk.archived);
  if (!target || (workbenchState.active && target.id === workbenchState.deskId)) return;
  const draft = target.sessions.find((session) => !session.kimiSessionId && !session.archived && !session.customer);
  if (draft) openSecuritiesSession(target, draft);
  else newSecuritiesSession(target);
}

async function handleWorkbenchRenameSession(session: SecuritiesSession, title: string): Promise<void> {
  if (!session.kimiSessionId) {
    session.name = title;
    return;
  }
  try {
    await workbenchProjects.renameSession(session.kimiSessionId, title);
    sessionsStore().updateSession(session.kimiSessionId, (current) => ({ ...current, title }));
    session.name = title;
  } catch (error) {
    client.notify({ severity: 'warning', title: error instanceof Error ? `重命名失败：${error.message}` : '重命名失败，请重试。' });
  }
}

function handleWorkbenchTaskPrompt(prompt: string, sessionId: string, target?: AppAdvisorTaskTarget): void {
  const projectId = activeSecuritiesDesk()?.workspaceId;
  pendingWorkbenchTasks.value.push({
    sessionId, prompt, ...(target && projectId && activeAdvisorProject.value ? { advisorTask: { projectId, target } } : {}),
  });
}
function handleWorkbenchMaterial(material: SecuritiesMaterial, complete: (success: boolean) => void): void {
  const quote = formatMaterialQuote(material);
  const session = activeSecuritiesSession();
  if (!session || !workbenchChatReady.value || !material.content) {
    client.notify({ severity: 'warning', title: '无法带入资料，请检查内容并重试。' });
    complete(false);
    return;
  }
  const catalog = session.materialCatalog ??= [];
  const added = !catalog.some((entry) => formatMaterialQuote(entry).source === quote.source && formatMaterialQuote(entry).text === quote.text);
  if (added) catalog.push({ ...material });
  if (conversationPaneRef.value?.insertComposerQuote(quote.text, quote.comment, quote.source) !== true) {
    if (added) catalog.pop();
    client.notify({ severity: 'warning', title: '无法带入资料，请检查内容并重试。' });
    complete(false);
    return;
  }
  complete(true);
  if (material.kind === '文件') {
    const sessionId = activeSecuritiesSession()?.id;
    if (sessionId) {
      const sources = selectedReportSources.get(sessionId) ?? new Set<string>();
      sources.add(quote.source);
      selectedReportSources.set(sessionId, sources);
    }
    workbenchReportError.value = '';
  }
}

function handleCreateSession(): void {
  const id = client.activeWorkspaceId.value;
  const opened = projectConversation.value && id
    ? client.openWorkspaceDraft(id, { entry: 'workspace' })
    : client.openNewSessionDraft();
  if (opened) focusComposerAfterDraft();
}

function handleCreateSessionInWorkspace(workspaceId: string): void {
  setSessionIntent('sidebar');
  if (client.openWorkspaceDraft(workspaceId, { entry: 'workspace' })) focusComposerAfterDraft();
}

function handleDraftWorkspaceSelect(workspaceId: string): void {
  if (client.openWorkspaceDraft(workspaceId)) focusComposerAfterDraft();
}

function handleSelectSession(selection: {
  sessionId: string;
  source: SessionCreatedSource;
}): void {
  void client.selectSession(selection.sessionId, { source: selection.source }).then(async () => {
    await nextTick();
    if (activeSessionId.value !== selection.sessionId || mainView.value !== 'chat') return;
    const owner = browserApprovalBrowserIds.value.map(browserId => panel.browserTabOwner(browserId)).find(owner => owner?.sessionId === selection.sessionId);
    if (owner && (panel.activeTab.value?.id !== owner.tabId || !panel.panelVisible.value)) panel.withoutMotion(() => showBrowserTab(panel, owner.sessionId, owner.sessionId, owner.tabId));
  });
}

const conversationPaneBindings = computed(() => ({
  mobile: isMobile.value,
  workbenchPicker: desktopBridge && !projectConversation.value,
  workbenchWorkspaceIds: workbenchWorkspaceIds.value,
  workbenchSubmitBlockedReason: workbenchSubmitBlockedReason.value,
  createWorkbenchOnSubmit: createWorkbenchOnSubmit.value || Boolean(draftWorkbench.value),
  workbenchOptions: (desktopBridge && !projectConversation.value) || showNativeWorkbench.value ? workbenchOptions.value : undefined,
  onSelectWorkbench: handleSelectWorkbench,
  mainView: mainView.value,
  sessionId: activeSessionId.value,
  supportsReplyFeedback: supportsReplyFeedback.value,
  status: status.value,
  planMode: planMode.value,
  pendingQuestionActions,
  pendingApprovalActions,
  queued: queued.value,
  working: working.value,
  loadingMoreError: loadMoreMessagesError.value,
  onSelectWorkspace: handleDraftWorkspaceSelect,
  onAddWorkspace: () => requestWorkspaceDialog(),
  onOpenWorkspaceFiles: () => panel.openFilesPanel(),
  onOpenWorkspaceFile: (path) => openFileTarget({ path }),
  onSubmit: handleSubmit,
  onSteer: handleSteer,
  onLogin: () => openLogin(),
  onCommand: handleCommand,
  onInterrupt: handleInterrupt,
  onContinue: handleContinue,
  onSteerQueued: handleSteerQueued,
  onTogglePin: client.togglePinSession,
  onConfigureModel: () => openProviderSettings(),
  onOpenMedia,
  onEditMessage: handleEditMessage,
  onQuoteAction: handleQuoteAction,
  onScreenshot: handleScreenshot,
} satisfies InstanceType<typeof ConversationPane>['$props']));
</script>

<template>
  <div class="app-shell" :data-ui-preferences="uiPreferencesSynced ? 'synced' : 'syncing'">
    <ServerAuthDialog v-if="showServerAuth" />
    <div
      class="app"
      :class="{
        mobile: isMobile,
        'sidebar-collapsed': sidebarCollapsed && !isMobile,
        'history-nav': desktopBridge && sessionMentions && !isMobile,
        'macos-desktop': isMacosDesktop,
        'windows-desktop': isWindowsDesktop,
        'custom-titlebar': hasCustomTitleBar,
        vibrancy: isMacosDesktop && vibrancy,
        fullscreen: isFullscreen,
        'panel-expanded': showChatPanels && panel.panelExpanded.value,
        'right-panel-open': showChatPanels && panel.panelVisible.value,
        'layout-moving': layoutMotion.layoutMoving.value,
      }"
      :inert="showOnboarding"
      @transitionend="layoutMotion.onTransitionEnd"
    >
    <CustomTitleBar
      v-if="hasCustomTitleBar"
      :fullscreen="isFullscreen"
      :sidebar-collapsed="sidebarCollapsed"
      @toggle-sidebar="runShortcutAction('toggleSidebar', 'button')"
      @navigate="navigateHistory"
    />
    <template v-if="!isMobile">
      <Sidebar
        ref="sidebarRef"
        :workbench-workspace-ids="workbenchWorkspaceIds"
        :collapsed="sidebarCollapsed"
        :dragging="sidebarDragging"
        :moving="layoutMotion.layoutMoving.value"
        :col-width="sideWidth"
        @select="workbenchState.active = false; handleSelectSession($event)"
        @create="workbenchState.active = false; runShortcutAction('newSession', 'button')"
        @open-hosted-chat="workbenchState.active = false; client.openHostedChat($event)"
        @open-hosted-chat-section="workbenchState.active = false; client.openHostedChatSection($event)"
        @switch-area="workbenchState.active = false; client.switchSidebarArea($event)"
        @open-task-center="workbenchState.active = false; client.openTaskCenter()"
        @open-dashboard="workbenchState.active = false; client.openDashboard()"
        @open-meetings="workbenchState.active = false; openMeetingsView()"
        @open-library="workbenchState.active = false; openLibraryView()"
        @create-in-workspace="workbenchState.active = false; handleCreateSessionInWorkspace($event)"
        @add-workspace="requestWorkspaceDialog()"
        @edit-workspace="openWorkspaceEditor($event)"
        @generate-title="(id, done) => void regenerateSessionTitle(id).then(done)"
        @delete-workspace="confirmDeleteWorkspace($event)"
        @add-workspace-paths="void handleDropWorkspacePaths($event)"
        @open-settings="openSettingsFromButton"
        @open-feedback="openGlobalFeedback('user_menu')"
        @login="openLogin"
        @collapse="runShortcutAction('toggleSidebar', 'button')"
        @navigate="navigateHistory"
      />
      <ResizeHandle
        v-show="!sidebarCollapsed"
        class="side-handle"
        :storage-key="SIDEBAR_WIDTH_KEY"
        :default-width="SIDEBAR_DEFAULT"
        :min="SIDEBAR_MIN"
        :max="sidebarMax"
        @update:width="sessionColWidth = $event"
        @update:dragging="sidebarDragging = $event"
      />
    </template>

    <!-- Mobile navigation: slim top bar (switcher + settings sheets). -->
    <MobileTopBar
      v-else
      :workspace="showChatPanels ? visibleWorkspace : null"
      :label="mobileViewLabel"
      :session-title="showChatPanels ? activeSessionTitle : ''"
      :status="showChatPanels ? activeDisplayStatus : 'idle'"
      @open-switcher="showMobileSwitcher = true"
      @open-settings="runShortcutAction('openSettings', 'button')"
    />

    <SecuritiesWorkbench ref="workbenchRef" :advisor-project-ready="activeAdvisorProject" v-if="workbenchState.active" :show-default-preset="desktopBridge" :external-conversation="standardWorkbenchConversation" :finished-reply-id="finishedWorkbenchReply" :panel-active="workbenchPanelActive" native-panel :panel-ready="workbenchPanelReady" :panel-visible="panel.panelVisible.value" @toggle-panel="toggleRightPanel" @show-panel="showWorkbenchPanel" :open-shared-request="workbenchSharedRequest" :real-session-title="client.sessions.value.find((item) => item.id === activeSecuritiesSession()?.kimiSessionId)?.title" :creating-workbench="creatingWorkbench" :create-error="createWorkbenchError" @create-workbench="createWorkbenchFromPreset" @bind-legacy-workbench="bindLegacyWorkbench" :real-materials="currentWorkbenchMaterials" :sent-market="sentMarket" @prepare-case="prepareCase" @market-brief="prepareMarketBrief" @remove-material="removeWorkbenchMaterial" :real-replies="workbenchRealReplies" :queue-paused="workbenchQueuePaused" :queue-storage-failed="workbenchQueueStorageFailed" :report-error="workbenchReportError" @resume-queue="handleWorkbenchResumeQueue" @task-prompt="handleWorkbenchTaskPrompt" @select-material="handleWorkbenchMaterial" @rename-session="handleWorkbenchRenameSession" @view-real-origin="handleWorkbenchOrigin" @cancel-real-origin="pendingWorkbenchOrigin = null">
      <template #conversation>
        <div v-if="workbenchChatReady" id="securities-native-chat" class="securities-native-chat" />
        <div v-else>正在打开真实会话…</div>
      </template>
    </SecuritiesWorkbench>

    <Teleport v-if="showNativeWorkbench && workbenchChatReady" defer :disabled="desktopBridge" to="#securities-native-chat">
    <section v-if="workbenchState.builder && !activeSecuritiesSession()?.workbenchAuthoring" class="builder-conversation-loading">
      <h1 class="text-2xl font-semibold">工作台构建者</h1>
      <p class="text-sm text-[var(--color-text-muted)]">正在准备编辑会话。若无法打开，请查看右侧预览中的提示。</p>
    </section>
    <ConversationPane
      id="workbench-conversation"
      :advisor-expanded-workbench="advisorWorkbenchExpanded"
      :draft-scope-key="securitiesDraftScope"
      :standard-workbench-layout="desktopBridge"
      :workbench-skill-picker="!desktopBridge"
      :workbench-builder="workbenchState.builder"
      :workbench-role="workbenchState.builder ? undefined : activeSecuritiesDesk()?.role"
      :workbench-name="workbenchState.builder ? '工作台构建者' : activeSecuritiesDesk()?.name"
      :workbench-session-name="activeSecuritiesSession()?.name === '新对话' ? (client.sessions.value.find(item => item.id === activeSecuritiesSession()?.kimiSessionId)?.title || '新对话') : activeSecuritiesSession()?.name"
      :workbench-id="activeSecuritiesDesk()?.id"
      @open-workbench-shared="workbenchSharedRequest++"
      @open-workbench-library="workbenchState.active = false; openLibraryView()"
      @open-workbench-capabilities="openWorkbenchCapabilities"
      @workbench-snapshot-change="handleWorkbenchSnapshot"
      @click.capture="standardWorkbenchConversation && workbenchRef?.openNativeDraftQuote($event)"
      ref="conversationPaneRef"
      v-show="mainView === 'chat' && (!workbenchState.builder || activeSecuritiesSession()?.workbenchAuthoring)"
      v-bind="conversationPaneBindings"
    >
      <template v-if="standardWorkbenchConversation || (!showNativeWorkbench && sharedQueuePaused)" #workbench-notice>
        <p v-if="workbenchQueuePaused" role="status">
          队列已暂停，等待继续。
          <button type="button" @click="handleWorkbenchResumeQueue">继续队列</button>
        </p>
        <p v-if="workbenchQueueStorageFailed" role="alert">队列未能保存到浏览器；刷新或关闭页面可能丢失等待项。</p>
        <p v-if="workbenchReportError" role="alert">{{ workbenchReportError }}</p>
      </template>
      <template #workbench-results="{ turnId, role }">
        <button
          v-if="!workbenchState.builder && role === 'user' && advisorEvidenceMessages.has(turnId)"
          class="advisor-chat-action"
          type="button"
          @mousedown.prevent
          @click="openAdvisorEvidenceFromChat(turnId)"
        >保存回访原文</button>
        <button
          v-for="result in workbenchState.builder ? [] : advisorReplyResults.get(turnId)"
          :key="result.id"
          class="advisor-chat-action"
          type="button"
          @click="workbenchRef?.openAdvisorResult(result.id, result.target)"
        >{{ result.label }}</button>
        <ReplyResults
          v-if="role === 'user' ? workbenchEvidence.has(turnId) : replyResults.has(turnId)"
          :sent="role === 'user'"
          :sources="workbenchEvidence.get(turnId) ?? replyResults.get(turnId)?.sources ?? []"
          :drafts="replyResults.get(turnId)?.drafts ?? []"
          @open-source="workbenchRef?.openEvidence($event)"
          @open-draft="workbenchRef?.openDraft($event)"
        />
      </template>
    </ConversationPane>
    </Teleport>
    <ConversationPane v-else
      ref="conversationPaneRef"
      v-show="!workbenchState.active && mainView === 'chat'"
      :workbench-id="draftWorkbench?.id"
      :workbench-name="draftWorkbench?.name"
      v-bind="conversationPaneBindings"
    />

    <div
      v-if="!workbenchState.active && mainView === 'hostedChat'"
      class="hosted-chat conversation-layout"
      :class="{ 'conversation-page-with-drag': hostedChatNeedsTopDrag }"
    >
      <div v-if="hostedChatNeedsTopDrag" class="conversation-top-drag macos-desktop" aria-hidden="true" />
      <HostedChatPluginsView
        v-if="hostedChatSection === 'plugins'"
        :setup="hostedChatSetup"
        :key="hostedChatSetup.credentialsRevision.value"
        @configure-credentials="openHostedChatCredentials"
      />
      <HostedChatInspirationView
        v-else-if="hostedChatSection === 'inspiration'"
        @choose="useHostedInspiration"
      />
      <HostedChatView
        v-else
        :id="client.hostedChatId.value"
        :research="hostedChatSection === 'research'"
        :setup="hostedChatSetup"
        @open="client.openHostedChat($event)"
        @configure-credentials="openHostedChatCredentials"
      />
    </div>

    <!-- Session admin page (/admin/sessions): a full-pane main view switched
         with ConversationPane via v-show so the chat keeps its state. -->
    <WorkspaceTaskCenterView v-if="!workbenchState.active && mainView === 'taskCenter'" :mobile="isMobile" @conversation="openTaskConversation" @add-workspace="requestWorkspaceDialog()" />
    <WorkspaceDashboardView v-if="!workbenchState.active && (mainView === 'dashboard' || client.dashboardTarget.value)" :mobile="isMobile" />
    <SecuritiesCapabilities v-if="!workbenchState.active && mainView === 'capabilities'" :mobile="isMobile" @prompt="openSecuritiesTask" @plugin="(title, text) => openSecuritiesTask(undefined, text, title)" @back="returnFromCapabilities" />
    <SessionAdminView
      v-show="!workbenchState.active && mainView === 'sessionAdmin'"
      :batch-running="sessionAdminBatchRunning"
      @archive-sessions="(ids) => void runSessionAdminBatch('archive', ids)"
      @restore-sessions="(ids) => void runSessionAdminBatch('restore', ids)"
    />
    <MeetingView
      v-if="!workbenchState.active && mainView === 'meetings'"
      :mobile="isMobile"
      @start-conversation="startMeetingConversation"
    />
    <LibraryView
      v-if="!workbenchState.active && mainView === 'library'"
      :mobile="isMobile"
      @navigate-workspace="openKnowledgeAsset"
      @reference-asset="referenceLibraryAsset"
    />

    <PanelTabs
      :can-open-workbench="workbenchPanelReady"
      :workbench-preview="workbenchState.builder"
      v-if="workbenchState.active || !isMobile || panel.panelVisible.value || panelHasTermTabs || panel.panelTabs.value.some(tab => tab.type === 'file')"
      v-show="showChatPanels"
      :inert="!showChatPanels"
      ref="panelTabsRef"
      :panel="panel"
      :layout-moving="layoutMotion.layoutMoving.value"
      :open-file="openFileTarget"
      :on-open-media="onOpenMedia"
      :on-open-btw="openBtwFromPanel"
      :on-open-term="openTermTab"
      :can-open-browser="canOpenBrowserTab"
      :can-open-term="canOpenTermTab"
      :browser-occluded="browserOccluded"
      @open-browser-settings="openBrowserSettings"
      :on-quote-action="handleQuoteAction"
      @mouseup="onPreviewQuoteMouseup"
      @pointerdown="onPreviewQuotePointerdown"
    />

    <IconButton
      v-if="showRightPanelToggle"
      class="right-panel-toggle"
      size="sm"
      :label="rightPanelToggleLabel"
      :tooltip="rightPanelTooltip.text"
      :keys="rightPanelTooltip.keys"
      :aria-expanded="panel.panelVisible.value"
      @click="toggleRightPanel"
    >
      <Icon :name="panel.panelVisible.value ? 'panel-collapse-right' : 'panel-expand-right'" size="sm" />
      <span v-if="browserOutOfView" class="right-panel-live" aria-hidden="true"><StatusDot status="running" /></span>
    </IconButton>

    <IconButton
      v-if="!isMobile && (isMacosDesktop || (sidebarCollapsed && !hasCustomTitleBar))"
      class="sidebar-toggle-btn"
      size="sm"
      :label="sidebarToggleLabel"
      :tooltip="sidebarToggleTooltip.text"
      :keys="sidebarToggleTooltip.keys"
      @click="runShortcutAction('toggleSidebar', 'button')"
    >
      <Icon :name="sidebarCollapsed ? 'panel-expand' : 'panel-collapse'" />
    </IconButton>

    <HistoryNavButtons
      v-if="desktopBridge && sessionMentions && !isMobile && (isMacosDesktop || (sidebarCollapsed && !hasCustomTitleBar))"
      class="history-nav-btns"
      @navigate="navigateHistory"
    />

    <!-- New-chat shortcut — web-only while the sidebar is COLLAPSED (the
         expanded sidebar already owns the primary "New chat" button).
         The custom titlebar deliberately keeps this action out. -->
    <IconButton
      v-if="!isMobile && sidebarCollapsed && !hasCustomTitleBar"
      class="new-chat-btn"
      size="sm"
      :label="t('sidebar.newChat')"
      :tooltip="newChatTooltip.text"
      :keys="newChatTooltip.keys"
      @click="runShortcutAction('newSession', 'button')"
    >
      <Icon name="chat-new" />
    </IconButton>

    <!-- Selection quote bubble for the file preview (划词) — teleports to
         body, anchored to a selection inside `.file-preview .fp-body`. The
         transcript's own bubble lives in ChatPane; the two never pop for the
         same selection (each is ownership-gated to its own surface). -->
    <SelectionActionBubble
      :visible="previewSelectionBubble !== null"
      :x="previewSelectionBubble?.x ?? 0"
      :y="previewSelectionBubble?.y ?? 0"
      :bottom="previewSelectionBubble?.bottom ?? 0"
      :px="previewSelectionBubble?.px"
      :py="previewSelectionBubble?.py"
      :quote="previewSelectionBubble?.quote ?? ''"
      :focus-on-open="previewSelectionKeyboard"
      :focus-return-el="previewPanelRootEl"
      :boundary-el="previewPanelRootEl"
      @action="onPreviewQuoteBubbleAction"
      @close="onPreviewQuoteBubbleClose"
    />

    <!-- Desktop-only native terminal: permanent bottom grid row. Kept mounted after
         first open — unmounting would lose xterm scrollback. -->
    <section
      v-if="terminalEverOpened"
      v-show="showChatPanels"
      ref="terminalPanelEl"
      class="terminal-panel"
      :class="{ open: terminalOpen, moving: layoutMotion.terminalMoving.value && !terminalDragging }"
      role="region"
      :aria-label="t('terminal.panelAria')"
      :aria-hidden="!terminalOpen"
      :inert="!showChatPanels || !terminalOpen"
    >
      <TerminalResizeHandle
        v-if="terminalOpen"
        :storage-key="TERMINAL_HEIGHT_KEY"
        :default-height="TERMINAL_DEFAULT_HEIGHT"
        :min="TERMINAL_MIN"
        :max="terminalMax"
        :aria-label="t('terminal.resizeAria')"
        :apply-live="applyTerminalHeightLive"
        @update:height="terminalHeight = $event"
        @update:dragging="terminalDragging = $event"
      />
      <TerminalPanel :cwd="terminalCwd" @quote-action="handleQuoteAction" @move-to-panel="moveTerminalToPanel" />
    </section>

    <TerminalDropZone v-if="showChatPanels && terminalStore.available && !isMobile" />

    <ModelSwitchConfirmDialog
      v-if="modelSwitchConfirmPending !== null"
      :open="true"
      :session-type="modelSwitchConfirmPending.sessionType"
      :to-model="modelSwitchConfirmPending.toModel"
      :hint="modelSwitchConfirmPending.hint"
      :warning="modelSwitchConfirmPending.warning"
      @select="modelSwitchConfirmStore().settle($event)"
    />
    <ModelSwitchConfirmDialog
      v-if="effortSwitchConfirmPending !== null"
      :open="true"
      kind="effort"
      :session-type="effortSwitchConfirmPending.sessionType"
      :from-effort="effortSwitchConfirmPending.fromEffort"
      :to-effort="effortSwitchConfirmPending.toEffort"
      :hint="effortSwitchConfirmPending.hint"
      :warning="effortSwitchConfirmPending.warning"
      @select="action => { if (action !== 'compact') effortSwitchStore().settle(action) }"
    />

    <!-- Settings page (modal) -->
    <ErrorBoundary closable @close="showSettings = false">
    <SettingsDialog
      v-if="showSettings"
      ref="settingsDialogRef"
      :color-scheme="colorScheme"
      :font-scale="fontScale"
      :managed-provider-status="managedProviderStatus"
      :managed-user-info="managedUserInfo"
      :on-fetch-usage="getUsage"
      :notify="notifyEnabled"
      :notify-permission="notifyPermission"
      :notify-sound="notifySound"
      :config="config"
      :models="models"
      :config-saving="configSaving"
      :server-version="serverVersion"
      :initial-tab="browserSettingsRequested ? 'browser' : settingsShortcutAction ? 'shortcuts' : workbenchPluginSettingsRequested ? 'plugins' : settingsInitialTab"
      :highlight-key="browserSettingsRequested || settingsShortcutAction ? undefined : settingsHighlightKey"
      :initial-browser-section="settingsBrowserSection"
      :initial-shortcut-action="settingsShortcutAction"
      @set-color-scheme="setColorSchemeFromSettings($event)"
      @set-font-scale="setFontScaleFromSettings($event)"
      @set-notify="setNotifyEnabled($event)"
      @set-notify-sound="setNotifySound($event)"
      @update-config="handleUpdateConfig($event)"
      @open-browser-url="openBrowserUrlFromSettings"
      @create-project="showSettings = false; settingsInitialTab = undefined; requestWorkspaceDialog($event)"
      @login="() => { showSettings = false; openLogin(); }"
      @logout="confirmLogout"
      @close="showSettings = false; settingsInitialTab = undefined; settingsBrowserSection = 'settings'"
    >
      <template #provider-credentials>
        <HostedChatCredentialsSettings :on-saved="onHostedChatCredentialsSaved" :focus-on-open="hostedChatSettingsRequested" />
      </template>
    </SettingsDialog>
    </ErrorBoundary>

    <!-- Status panel overlay (/status) — renders current client state -->
    <StatusPanel
      v-if="showStatusPanel"
      :status="status"
      :session-id="client.activeSessionId.value"
      :thinking="statusPanelThinking"
      :model="statusPanelModel"
      :plan-mode="planMode"
      :swarm-mode="swarmMode"
      :tower-mode="client.towerMode.value"
      :tower-enabled="towerEnabled"
      :cost-usd="sessionCost"
      @close="showStatusPanel = false"
      @set-thinking="setThinking($event)"
    />

    <WorkspaceEditDialog
      v-if="workspaceDialog"
      :mode="workspaceDialog.mode"
      :initial-name="workspaceDialog.mode === 'edit' ? workspaceDialog.name : ''"
      :initial-dirs="workspaceDialog.dirs"
      :initial-host-id="workspaceDialog.hostId"
      :pick="pickMoreWorkspaceDirs"
      :pick-remote="pickRemoteWorkspaceDirs"
      :hosts="remoteHosts"
      :manage-hosts="() => openHostSettings(undefined, { addIfEmpty: true })"
      :import-project-config="importProjectConfigDirs"
      :enclosing-repo-root="(dir) => getKimiWebApi().enclosingRepoRoot(dir)"
      :busy="workspaceDialogBusy"
      :primary-immutable="workspaceDialog.mode === 'edit' && workspaceDialog.primaryImmutable"
      @submit="onWorkspaceDialogSubmit"
      @cancel="closeWorkspaceDialog"
    />

    <AddWorkspaceDialog
      v-if="folderPickerRequest !== null"
      :multiple="folderPickerRequest.multiple"
      :browse-fs="(path, signal) => browseFs(path, signal, folderPickerRequest?.hostId)"
      :search-fs="(root, query, signal) => searchFs(root, query, signal, folderPickerRequest?.hostId)"
      :get-fs-home="() => getFsHome(folderPickerRequest?.hostId)"
      :default-path="folderPickerRequest.defaultPath"
      :host-id="folderPickerRequest.hostId"
      :mkdir-fs="(path) => mkdirFs(path, folderPickerRequest?.hostId)"
      @add="completeWorkspaceFolderPicker([$event])"
      @add-many="completeWorkspaceFolderPicker"
      @close="cancelWorkspaceFolderPicker"
    />

    <AddWorkspaceDialog
      v-if="showAddWorkspace"
      :browse-fs="(path, signal) => browseFs(path, signal)"
      :search-fs="(root, query, signal) => searchFs(root, query, signal)"
      :get-fs-home="getFsHome"
      :mkdir-fs="mkdirFs"
      :default-path="visibleWorkspace?.root ?? status.cwd"
      :error="addWorkspaceError"
      @add="handleAddWorkspace($event)"
      @close="handleCloseAddWorkspace"
    />

    <!-- Global connecting splash on first load (until the daemon round-trips) -->
    <Transition name="gload-fade">
      <GlobalLoading
        v-if="!initialized"
        :issue="connectIssue"
        :stage="bootStage"
        :retries="bootRetries"
      />
    </Transition>

    <!-- Global modal-confirmation host (driven by useConfirmDialog) -->
    <BrowserOverlayConfirmHost :active="browserConfirmUsesNativeSurface" />
    <BrowserOverlayHostConfirm />
    <ConfirmDialogHost v-if="!browserConfirmUsesNativeSurface" />
    <CliSessionImportDialog :on-track="onCliSessionImportTrack" />
    <WorktreeManageDialogHost />
    <PastedTextDialog />
    <WorkspaceTaskProject
      v-if="scheduledTaskTarget"
      :key="JSON.stringify([scheduledTaskTarget.workspaceId, scheduledTaskTarget.sessionId, scheduledTaskTarget.expectedHostId])"
      :workspace-id="scheduledTaskTarget.workspaceId"
      :dialog-target="scheduledTaskTarget"
      @open="openScheduledTaskDetail"
      @close="scheduledTaskTarget = undefined"
      @conversation="openTaskConversation"
    />
    <LinkCardHost />

    <!-- Mobile switcher bottom-sheet: workspace groups + sessions (mirrors the
         desktop sidebar) -->
    <MobileSwitcherSheet
      v-if="isMobile"
      v-model="showMobileSwitcher"
      :groups="mobileWorkspaceGroups"
      :workbenches="workbenchOptions"
      @open-workbench="openMobileWorkbench"
      :flat-sessions="flatSessions"
      :pinned-sessions="pinnedSessions"
      :area="mainView === 'hostedChat' ? 'chat' : 'work'"
      :hosted-chat-id="client.hostedChatId.value"
      :hosted-chat-section="hostedChatSection"
      :flat-has-more="flatSessionsHasMore"
      :flat-loading-more="flatSessionsLoadingMore"
      @open-task-center="workbenchState.active = false; client.openTaskCenter()"
      @open-dashboard="workbenchState.active = false; client.openDashboard()"
      :active-workspace-id="showChatPanels ? activeWorkspaceId : null"
      :active-id="showChatPanels ? activeSessionId : ''"
      :attention-by-session="attentionBySession"
      :attention-by-workspace="attentionByWorkspace"
      @select="workbenchState.active = false; handleSelectSession($event)"
      @create="workbenchState.active = false; runShortcutAction('newSession', 'button')"
      @open-hosted-chat="workbenchState.active = false; client.openHostedChat($event)"
      @open-hosted-chat-section="workbenchState.active = false; client.openHostedChatSection($event)"
      @switch-area="workbenchState.active = false; client.switchSidebarArea($event)"
      @create-in-workspace="workbenchState.active = false; handleCreateSessionInWorkspace($event)"
      @add-workspace="requestWorkspaceDialog()"
      @rename="(id, title) => renameSession(id, title)"
      @archive="void archiveSessionWithToast($event)"
      @delete="void deleteSessionWithToast($event)"
      @delete-workspace="confirmDeleteWorkspace($event)"
      @load-more="(id) => void loadMoreSessions(id)"
      @ensure-flat-sessions="void ensureFlatSessions()"
      @load-more-flat-sessions="void loadMoreFlatSessions()"
    />

    <!-- Mobile settings bottom-sheet: session controls + app prefs + auth -->
    <MobileSettingsSheet
      v-if="isMobile"
      v-model="showMobileSettings"
      :initial-tab="mobileSettingsInitialTab"
      :highlight-key="settingsHighlightKey"
      :status="status"
      :thinking="thinking"
      :models="activeModels"
      :plan-mode="planArmed || planMode"
      :goal-mode="goalMode"
      :goal-active="mobileGoalActive"
      :swarm-mode="swarmMode"
      :tower-mode="client.towerMode.value"
      :tower-enabled="towerEnabled"
      :color-scheme="colorScheme"
      :font-scale="fontScale"
      :managed-provider-status="managedProviderStatus"
      :managed-user-info="managedUserInfo"
      :server-version="serverVersion"
      @pick-model="showMobileSettings = false; void nextTick(() => conversationPaneRef?.openModelMenu())"
      @set-thinking="setThinking($event)"
      @toggle-plan="togglePlanMode()"
      @toggle-goal="toggleGoalMode()"
      @focus-goal="onMobileFocusGoal"
      @toggle-swarm="toggleSwarmMode()"
      @toggle-tower="onToggleTower"
      @set-permission="setPermission($event)"
      @set-color-scheme="setColorSchemeFromSettings($event, 'mobile_settings')"
      @set-font-scale="setFontScaleFromSettings($event, 'mobile_settings')"
      @login="() => { showMobileSettings = false; openLogin(); }"
      @logout="confirmLogout"
    >
      <template #provider-credentials>
        <HostedChatCredentialsSettings :on-saved="onHostedChatCredentialsSaved" />
      </template>
    </MobileSettingsSheet>
    </div>
    <UpdateDialog v-if="updateTracker.dialogOpen.value" />
    <PrPreviewModal v-if="prPreview.available.value || prPreview.modalOpen.value" v-model:open="prPreview.modalOpen.value" />
    <!-- First-run onboarding wizard (language → appearance → notifications →
         Kimi login). Held back until the first load settled so it can't cover
         the connecting splash. Outside `.app` like LoginDialog — `.app` goes
         inert while the wizard is up, and the wizard must stay focusable. -->
    <OnboardingWizard
      v-if="initialized && showOnboarding"
      :signed-in="signedIn"
      :agent-runs-signed-in="agentRunsSsoEnabled && agentRunsSignedIn"
      :on-start-o-auth-login="handleStartOAuthLogin"
      :on-poll-o-auth-login="handlePollOAuthLogin"
      :on-cancel-o-auth-login="handleCancelOAuthLogin"
      :on-get-o-auth-region="handleGetOAuthRegion"
      :on-start-agent-runs-login="agentRunsSsoEnabled ? handleStartAgentRunsLogin : undefined"
      :on-poll-agent-runs-login="agentRunsSsoEnabled ? handlePollAgentRunsLogin : undefined"
      :on-cancel-agent-runs-login="agentRunsSsoEnabled ? handleCancelAgentRunsLogin : undefined"
      @complete="completeOnboarding"
      @login-success="handleWizardLoginSuccess"
      @agent-runs-login-success="handleWizardAgentRunsLoginSuccess"
      @add-provider="handleWizardAddProvider"
    />
    <!-- Login Dialog overlay. It is outside `.app` so `/login` can open it too. -->
    <ScreenshotGuidanceDialog />
    <GlobalFeedbackDialog
      :key="desktopFeedback.accountEpoch.value"
      :target="globalFeedbackTarget"
      :supports-session-upload="supportsSessionUpload"
      @close="globalFeedbackTarget = null"
    />
    <LoginDialog
      v-if="showLogin || hostLoginId !== null"
      :key="hostLoginId ?? 'local'"
      :title="hostLoginTitle"
      :remote-host="hostLoginId !== null"
      :on-start-o-auth-login="hostLoginId !== null ? (region) => hostsStore().startLogin(region) : handleStartOAuthLogin"
      :on-poll-o-auth-login="hostLoginId !== null ? () => hostsStore().pollLogin() : handlePollOAuthLogin"
      :on-cancel-o-auth-login="hostLoginId !== null ? () => hostsStore().cancelLogin() : handleCancelOAuthLogin"
      :on-get-o-auth-region="hostLoginId !== null ? () => hostsStore().loginRegion() : handleGetOAuthRegion"
      :on-start-agent-runs-login="hostLoginId !== null || !agentRunsSsoEnabled ? undefined : handleStartAgentRunsLogin"
      :on-poll-agent-runs-login="hostLoginId !== null || !agentRunsSsoEnabled ? undefined : handlePollAgentRunsLogin"
      :on-cancel-agent-runs-login="hostLoginId !== null || !agentRunsSsoEnabled ? undefined : handleCancelAgentRunsLogin"
      :kimi-signed-in="hostLoginId !== null ? false : signedIn"
      :agent-runs-signed-in="hostLoginId !== null ? false : agentRunsSsoEnabled && agentRunsSignedIn"
      @success="hostLoginId !== null ? finishHostLogin(hostLoginId) : handleLoginSuccess()"
      @agent-runs-success="handleAgentRunsLoginSuccess()"
      @close="hostLoginId !== null ? hostsStore().closeLogin() : (showLogin = false)"
    />
    <!-- Floating preview for tool-card media (image/video). The component
         teleports its own overlays, so mounting inside `.app` is safe. -->
    <MediaLightbox
      v-if="mediaLightbox"
      :media="mediaLightbox"
      :origin-img="mediaLightboxImg"
      :images="mediaLightboxImages"
      :index="mediaLightboxIndex"
      @close="
        mediaLightbox = null;
        mediaLightboxImg = null;
        mediaLightboxImages = undefined;
        mediaLightboxIndex = undefined;
      "
    />
    <FileContextMenuHost />
    <ForcedUpgradeDialog @update:visible="forcedUpgradeVisible = $event" />
    <BusinessMembershipRevokedDialog @relogin="openLogin()" />
  </div>
</template>

<style scoped src="./components/chat/conversation-layout.css"></style>
<style scoped>
.advisor-chat-action {
  border: 1px solid var(--yanxu-border, var(--color-yanxu-line));
  border-radius: 6px;
  background: var(--yanxu-surface, #fff);
  color: var(--yanxu-primary, var(--color-yanxu-accent));
  padding: 4px 9px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.advisor-chat-action:hover { background: var(--yanxu-primary-soft, var(--color-yanxu-accent-soft)); }

.gload-fade-leave-active { transition: opacity 0.28s ease; }
.gload-fade-leave-to { opacity: 0; }

.app-shell {
  position: fixed;
  top: var(--app-top, 0px);
  left: 0;
  right: 0;
  height: 100vh;
  height: 100dvh;
  height: var(--app-height, 100dvh);
  display: flex;
  flex-direction: column;
  overflow: clip;
  box-sizing: border-box;
}
.app {
  flex: 1;
  min-height: 0;
  position: relative;
  display: grid;
  grid-template-columns: auto 0 minmax(0, 1fr) auto;
  grid-template-rows: minmax(0, 1fr) auto;
  background: var(--color-bg);
  color: var(--color-text);
  overflow: clip;
  box-sizing: border-box;
}
@media (max-width: 980px) {
  .app.right-panel-open:not(.mobile) :deep(.workbench-panel-toggle) { display: none; }
}
.app.custom-titlebar > .right-panel-toggle {
  top: calc(var(--titlebar-height) + (var(--panel-head-h, 48px) - var(--icon-button-sm)) / 2);
}
.app.custom-titlebar {
  padding-top: var(--titlebar-height);
}
.app.panel-expanded {
  grid-template-columns: auto 0 0 minmax(0, 1fr);
}
.app.panel-expanded > .workbench,
.app.panel-expanded > .con,
.app.panel-expanded > .terminal-drop-zone,
.app.panel-expanded > .terminal-panel {
  display: none;
}
.app.macos-desktop.vibrancy {
  background: transparent;
}
.app > * {
  min-height: 0;
  min-width: 0;
}

.app > .side { grid-column: 1; grid-row: 1 / -1; }
.side-handle { grid-column: 2; grid-row: 1 / -1; }
.app.mobile > .workbench { grid-column: 1; grid-row: 2; }
.app:not(.mobile) > .workbench,
.app:not(.mobile) > .con { grid-column: 3; grid-row: 1; }
.app:not(.mobile) > .hosted-chat { grid-column: 3; grid-row: 1; }
.app.mobile > .hosted-chat { grid-column: 1; grid-row: 2; }
.app > .hosted-chat { box-sizing: border-box; }
.app > .hosted-chat > :not(.conversation-top-drag) { flex: 1; }
.right-panel-live {
  position: absolute;
  top: var(--space-1);
  right: var(--space-1);
  display: flex;
  border-radius: var(--radius-full);
  box-shadow: 0 0 0 var(--browser-live-dot-halo) var(--color-bg);
  pointer-events: none;
}
.right-panel-toggle {
  position: absolute;
  top: var(--panel-head-inset);
  right: var(--panel-head-inset);
  z-index: var(--z-sticky);
  -webkit-app-region: no-drag;
}
.app:not(.mobile) :deep(.ch-toggles),
.app:not(.mobile) :deep(.ptb-hide) {
  display: none;
}
.app.layout-moving:not(.mobile) :deep(.chat-header),
.app.layout-moving:not(.mobile) :deep(.session-admin .sa-head) {
  transition: padding-left var(--motion-layout), padding-right var(--motion-layout);
}
.app:not(.mobile):not(.right-panel-open) :deep(.conversation-head),
.app:not(.mobile):not(.right-panel-open) :deep(.chat-header),
.app:not(.mobile):not(.right-panel-open) :deep(.session-admin .sa-head) {
  padding-right: calc(var(--panel-head-inset) + var(--icon-button-sm) + var(--space-2));
}
.app:has(> .right-panel-toggle) :deep(.global-preview .panel-tab-bar) {
  padding-right: calc(var(--panel-head-inset) + var(--icon-button-sm) + var(--space-05));
}

.sidebar-toggle-btn {
  position: absolute;
  top: 11px;
  left: 16px;
  z-index: var(--z-sticky);
  animation: sidebar-toggle-btn-in 0.18s var(--ease-out) 0.12s backwards;
  -webkit-app-region: no-drag;
}
.app.macos-desktop .sidebar-toggle-btn {
  left: 84px;
  animation: none;
}
.app.macos-desktop.fullscreen .sidebar-toggle-btn {
  left: 16px;
}
.history-nav-btns {
  position: absolute;
  top: 11px;
  left: 42px;
  z-index: var(--z-sticky);
  animation: sidebar-toggle-btn-in 0.18s var(--ease-out) 0.12s backwards;
}
.app.macos-desktop .history-nav-btns {
  left: 110px;
  animation: none;
}
.app.macos-desktop.fullscreen .history-nav-btns {
  left: 42px;
}
.new-chat-btn {
  position: absolute;
  top: 11px;
  left: 42px;
  z-index: var(--z-sticky);
  animation: sidebar-toggle-btn-in 0.18s var(--ease-out) 0.12s backwards;
  -webkit-app-region: no-drag;
}
.app.macos-desktop .new-chat-btn {
  left: 110px;
}
.app.macos-desktop.fullscreen .new-chat-btn {
  left: 42px;
}
.app.history-nav .new-chat-btn {
  left: 94px;
}
.app.history-nav.macos-desktop .new-chat-btn {
  left: 162px;
}
.app.history-nav.macos-desktop.fullscreen .new-chat-btn {
  left: 94px;
}
@keyframes sidebar-toggle-btn-in {
  from { opacity: 0; }
}

.app:not(.mobile) > .dashboard-main { grid-column: 3; grid-row: 1; }
.app.mobile > .dashboard-main { grid-column: 1; grid-row: 2; }
.app.sidebar-collapsed:not(.mobile) > .dashboard-main { padding-top: var(--panel-head-h, 48px); }
.app.mobile {
  grid-template-columns: 1fr;
  grid-template-rows: auto 1fr;
}

.terminal-panel {
  --terminal-h: 260px;
  grid-column: 3;
  grid-row: 2;
  min-height: 0;
  height: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg);
  border-top: var(--p-hairline) solid transparent;
  overflow: hidden;
}
.terminal-panel.open {
  height: var(--terminal-h);
  border-top-color: var(--color-line);
}
.terminal-panel.moving {
  transition: height var(--motion-layout);
}
.terminal-panel > .tp {
  flex: 1;
  min-height: 0;
}
.app.mobile .terminal-panel {
  display: none;
}
</style>

<style>
:root {
  --panel-head-h: 48px;
  --panel-head-inset: calc((var(--panel-head-h) - var(--icon-button-sm)) / 2);
}

.app.sidebar-collapsed .session-admin .sa-head {
  padding-left: var(--header-collapsed-clearance);
}
.app.sidebar-collapsed.custom-titlebar .session-admin .sa-head {
  padding-left: var(--space-6);
}
.app.sidebar-collapsed.macos-desktop .session-admin .sa-head {
  padding-left: var(--header-collapsed-clearance-macos);
}
.app.fullscreen.sidebar-collapsed.macos-desktop .session-admin .sa-head {
  padding-left: var(--header-collapsed-clearance);
}
.app.panel-expanded.sidebar-collapsed .panel-tab-bar {
  padding-left: var(--header-collapsed-clearance);
}
.app.panel-expanded.sidebar-collapsed.custom-titlebar .panel-tab-bar {
  padding-left: var(--space-2);
}
.app.panel-expanded.sidebar-collapsed.macos-desktop .panel-tab-bar {
  padding-left: var(--header-collapsed-clearance-macos);
}
.app.fullscreen.panel-expanded.sidebar-collapsed.macos-desktop .panel-tab-bar {
  padding-left: var(--header-collapsed-clearance);
}

.app.macos-desktop .global-preview .ui-panel-header {
  -webkit-app-region: drag;
}
.app.macos-desktop .global-preview .ui-panel-header button,
.app.macos-desktop .global-preview .ui-panel-header input {
  -webkit-app-region: no-drag;
}
.app.macos-desktop .global-preview .panel-tab-bar {
  -webkit-app-region: drag;
}
.app.macos-desktop .global-preview .panel-tab-bar button {
  -webkit-app-region: no-drag;
}
.app.macos-desktop .global-preview .panel-tab-bar .ptb-tabs {
  -webkit-app-region: no-drag;
}
.app.macos-desktop .global-preview .panel-tab-bar .ptb-drag-fill {
  -webkit-app-region: drag;
}

.app.macos-desktop:has(.ch-menu, .open-in-menu, .dock-work-panel, .copy-menu-open, .panel-add-menu) .chat-header,
.app.macos-desktop:has(.ch-menu, .open-in-menu, .dock-work-panel, .copy-menu-open, .panel-add-menu) .side .ch,
.app.macos-desktop:has(.ch-menu, .open-in-menu, .dock-work-panel, .copy-menu-open, .panel-add-menu) .global-preview .ui-panel-header,
.app.macos-desktop:has(.ch-menu, .open-in-menu, .dock-work-panel, .copy-menu-open, .panel-add-menu) .global-preview .panel-tab-bar,
.app.macos-desktop:has(.ch-menu, .open-in-menu, .dock-work-panel, .copy-menu-open, .panel-add-menu) .global-preview .panel-tab-bar .ptb-drag-fill {
  -webkit-app-region: no-drag;
}
</style>

<style src="./securities/yanxu-theme.css"></style>
<style src="./hostedChat/hosted-chat.css"></style>
<style scoped>
.builder-conversation-loading {
  display: grid;
  flex: 1;
  min-width: 0;
  align-content: center;
  justify-items: center;
  gap: 8px;
  padding: 24px;
  background: var(--color-bg);
  color: var(--color-text-muted);
  text-align: center;
}
.builder-conversation-loading h1 { color: var(--color-text); font-size: 18px; font-weight: 600; }
</style>
