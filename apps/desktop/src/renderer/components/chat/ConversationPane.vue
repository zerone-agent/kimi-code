<script setup lang="ts">
import { createComposerSnapshot, textToDoc, parseComposerSnapshot, serializeMention, type ComposerDocumentSnapshot, reviveQuoteBlockLinks } from '@moonshot-ai/app-composer/model';
import { computed, inject, nextTick, onMounted, onUnmounted, provide, ref, watch, type ComponentPublicInstance } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ChatTurn, ConversationStatus, OpenMediaRequest, QueuedPromptView, TaskItem, TurnAttachment, UIQuestion } from '../../types';
import type { QuestionResponse } from '../../api/types';
import { useSidebarTabs } from '@moonshot-ai/app-core/composables';
import { ChatPane, JumpToBottomPill, ErrorBoundary, Composer, WorkspaceTrustDialog, WorkspaceRecentSessions, ConversationToc, type ConversationTocItem, CreateEnvironmentPicker, CreateSourceBranchPicker, turnHasOutput, turnTocTitle } from '@moonshot-ai/app-components';
import { HostNotice, resolveCompactPhase, WorkspaceIcon } from '@moonshot-ai/app-components/support';
import { hostsStore, sessionRuntimeStore, workspacesStore } from '@moonshot-ai/app-client/stores';
import ChatHeader from './ChatHeader.vue';
import ViewToggles from './ViewToggles.vue';
import ChatDock from './ChatDock.vue';
import PreviewChatOverlay from './PreviewChatOverlay.vue';
import { toHtmlEl, useTranscriptScrollBinding } from '../../composables/useTranscriptScroll';
import { useTranscriptStabilityProbe } from '../../composables/useTranscriptStabilityProbe';
import WorkspaceHome from './WorkspaceHome.vue';
import SharedMaterials from '../securities/SharedMaterials.vue';
import SecuritiesIcon from '../securities/SecuritiesIcon.vue';
import SecuritiesHome from '../securities/SecuritiesHome.vue';
import { listZeroneSkills, type ZeroneSkill } from '../securities/zeroneSkills';
import { workbenchComposerMethods, workbenchSkillCatalog } from '../../securities/skillCatalog';
import { workbenchBuilderRecommendations, workbenchRecommendations } from '../../securities/recommendations';
import { roleNames, type Role as WorkbenchRole } from '../../securities/state';
import { useSecurities } from '../securities/useSecurities';
import { securitiesRoles } from '../securities/catalog';
import TranscriptSearch from './TranscriptSearch.vue';
import YanxuBrandMark from '../securities/YanxuBrandMark.vue';
import { Dialog, UiDocumentKey, Icon, isImeKeyEvent, Menu, MenuItem, MenuSearch, menuNavigationIndex, Spinner, Tooltip } from '@moonshot-ai/app-ui';
import {
  closestRegion,
  filterWorkspaces,
  isEditableTarget,
  isFindKeyEvent,
  isMacosDesktop,
  isSelectAllKeyEvent,
  safeRemove,
  selectContentsOf,
  pathSearchKey, STORAGE_KEYS,
  type MainView,
} from '@moonshot-ai/app-core/lib';
import { osGlobalFailures, resolvedBindingKeys } from '../../composables/useShortcuts';
import { OpenShortcutSettingsKey } from '../../lib/shortcutSettings';
import type { AttachmentEntry } from '@moonshot-ai/app-composer/features/attachment';
import { FetchTurnFileChangesKey, ModelDisplayKey, ResolveAgentModelKey, ResolveAgentTaskIdKey, ResolveAgentTaskStateKey, ResolveDetachableTaskKey, SubagentEffortKey } from '@moonshot-ai/app-client/contracts';
import { sessionObservationOptions, toast, turnFileChangesFetcher, useKimiWebClient, useWorkbenchClient } from '@moonshot-ai/app-client/client';
import { track } from '../../lib/track';
import { useApprovalActions, useComposerAutoFocus, useDebugContextOverlay, useEscInterrupt, usePlugins, useWorkspaceTrust, useWorkspaceViews, useAppDialogs } from '@moonshot-ai/app-client/composables';
import { restoreSendDraftAtOrigin, seedEntriesForTurnAttachments, type SelectionActionPayload } from '@moonshot-ai/app-client/lib';
import { panelApiKey } from '@moonshot-ai/app-client/panel';
import type {
  ComposerCommandPayload,
  ComposerSteerPayload,
  ComposerSubmitPayload,
  TurnFileChange,
} from '@moonshot-ai/app-components';
import type { SlashCommand } from '@moonshot-ai/app-core/lib';
import { feedbackTurnTarget } from '../../composables/useDesktopFeedback';
import TurnFeedbackActions from '../feedback/TurnFeedbackActions.vue';
import TurnFeedbackStatus from '../feedback/TurnFeedbackStatus.vue';

const { t, locale } = useI18n();

const props = defineProps<{
  sessionId?: string;
  draftScopeKey?: string;
  workbenchSkillPicker?: boolean;
  workbenchRole?: WorkbenchRole;
  workbenchBuilder?: boolean;
  standardWorkbenchLayout?: boolean;
  advisorExpandedWorkbench?: boolean;
  workbenchPicker?: boolean;
  workbenchWorkspaceIds?: ReadonlySet<string>;
  workbenchSubmitBlockedReason?: string;
  createWorkbenchOnSubmit?: boolean;
  workbenchName?: string;
  workbenchSessionName?: string;
  workbenchId?: string;
  workbenchOptions?: { id: string; name: string }[];
  supportsReplyFeedback: boolean;
  status: ConversationStatus;
  planMode?: boolean;
  pendingQuestionActions?: Record<string, 'answer' | 'dismiss'>;
  pendingApprovalActions?: Record<string, true>;
  queued?: QueuedPromptView[];
  working?: boolean;
  mobile?: boolean;
  loadingMoreError?: boolean;
  mainView?: MainView;
}>();

const feedbackCommands: readonly SlashCommand[] = [{ name: '/feedback', desc: 'feedback.send', noArgs: true }];

const emit = defineEmits<{
  submit: [payload: ComposerSubmitPayload];
  steer: [payload: ComposerSteerPayload];
  command: [payload: ComposerCommandPayload];
  interrupt: [];
  continue: [];
  steerQueued: [promptId: string];
  login: [];
  configureModel: [];
  openMedia: [payload: OpenMediaRequest];
  editMessage: [payload: { text: string; attachments?: TurnAttachment[]; snapshot?: ComposerDocumentSnapshot; turnId: string }];
  quoteAction: [payload: SelectionActionPayload];
  screenshot: [];
  selectWorkspace: [workspaceId: string];
  selectWorkbench: [workbenchId: string];
  openWorkbenchShared: [];
  openWorkbenchLibrary: [];
  openWorkbenchCapabilities: [];
  workbenchSnapshotChange: [payload: { scope: string | undefined; snapshot: ComposerDocumentSnapshot }];
  addWorkspace: [];
  openWorkspaceFiles: [];
  openWorkspaceFile: [path: string];
  togglePin: [id: string];
}>();

const screenshotSupported = (
  window as { kimiDesktop?: { isScreenshotSupported?: () => boolean } }
).kimiDesktop?.isScreenshotSupported?.() === true;
const captureScreenshotAction = screenshotSupported ? () => emit('screenshot') : undefined;
const openShortcutSettings = inject(OpenShortcutSettingsKey, undefined);
const configureScreenshotShortcut = screenshotSupported && openShortcutSettings
  ? () => openShortcutSettings('captureScreenshot')
  : undefined;
const screenshotProps = computed(() => ({
  onCaptureScreenshot: captureScreenshotAction,
  screenshotShortcutKeys: screenshotSupported ? resolvedBindingKeys('captureScreenshot') : [],
  screenshotShortcutUnavailable: !!osGlobalFailures.captureScreenshot,
  screenshotShortcutFailureReason: osGlobalFailures.captureScreenshot,
  onConfigureScreenshotShortcut: configureScreenshotShortcut,
}));

const client = useKimiWebClient();
const { state: pluginsState, probeSupport: probePluginSupport } = usePlugins();
const customWorkbenchLayout = computed(() => Boolean(props.workbenchRole) && !props.standardWorkbenchLayout);
onMounted(() => { if (customWorkbenchLayout.value) void probePluginSupport(); });
const securities = useSecurities();
const marketplace = ref<ZeroneSkill[]>([]);
watch(() => customWorkbenchLayout.value && client.skills.value.some((skill) => skill.name.startsWith('zerone-'))
  ? (locale.value.toLowerCase().startsWith('zh') ? 'zh' : 'en') : null, async (language, _, cleanup) => {
  if (!language) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const entries = await listZeroneSkills(language, controller.signal).catch(() => []);
  if (!controller.signal.aborted) marketplace.value = entries;
}, { immediate: true });
const workbenchMethods = computed(() => props.workbenchRole && customWorkbenchLayout.value
  ? workbenchComposerMethods(props.workbenchRole, securities.skills.value, securities.installed.value)
  : []);
const skillCatalog = computed(() => props.workbenchRole && customWorkbenchLayout.value
  ? workbenchSkillCatalog(props.workbenchRole, securities.skills.value, client.skills.value, marketplace.value)
  : undefined);
const workbenchHome = computed(() => customWorkbenchLayout.value && !starting.value && !previewChatActive.value);
const securitiesHome = computed(() => !customWorkbenchLayout.value && !starting.value && !previewChatActive.value);
const recommendations = computed(() => {
  if (props.workbenchBuilder) return securitiesHome.value ? workbenchBuilderRecommendations : undefined;
  return workbenchHome.value && props.workbenchRole ? workbenchRecommendations[props.workbenchRole] : undefined;
});
const brandedHome = computed(() => workbenchHome.value || securitiesHome.value);
const securitiesRoleLabel = computed(() => securitiesRoles.find(item => item.id === securities.role.value)?.title);
const securitiesSelection = computed(() => securities.selectedByWorkspace.value[activeWorkspaceId.value ?? '']);
const securitiesContextOpen = ref(false);
const { respondQuestion, respondApproval } = useApprovalActions();
const { anyOverlayOpen } = useAppDialogs();
const panelApi = inject(panelApiKey, undefined);
const chatActive = computed(() => (props.mainView ?? 'chat') === 'chat');
const previewChatActive = computed(() =>
  chatActive.value && !props.mobile &&
  panelApi?.isVisible() === true &&
  panelApi.isExpanded() &&
  panelApi.activeTabType() !== null &&
  panelApi.activeTabType() !== 'btw',
);
const previewChatHost = computed(() => panelApi?.pfcHost() ?? null);
const uiDocument = computed(() => previewChatActive.value ? previewChatHost.value?.ownerDocument ?? document : document);
provide(UiDocumentKey, uiDocument);
const previewChatRef = ref<InstanceType<typeof PreviewChatOverlay> | null>(null);
const { debugModeEnabled, showDebugContext, toggleDebugContext } = useDebugContextOverlay();

const turns = client.turns;
const historyTurnIds = computed(() => turns.value.map(turn => turn.id));
const modelContext = client.activeModelContext;
const approvals = client.pendingApprovals;
const tasks = client.tasks;
const todos = client.todos;
const goal = client.goal;
const sessionPlans = client.sessionPlans;
const questions = client.questions;
const turnActive = client.turnActive;
const starting = client.isStartingFirstPrompt;
const sessionLoading = client.sessionLoading;
const compaction = client.compaction;
const pendingCompaction = client.pendingCompaction;
const compactPhase = computed(() => resolveCompactPhase(compaction.value, pendingCompaction?.value));
const hasMoreMessages = client.hasMoreMessages;
const loadingMore = client.loadingMoreMessages;
const {
  workspacesView,
  activeWorkspaceId,
  visibleWorkspace,
  activePanelRoots: panelRoots,
} = useWorkspaceViews();
const workspaces = computed(() => workspacesView.value.filter(ws => !props.workbenchWorkspaceIds?.has(ws.id)));
const draftEntry = client.draftEntry;
const workspaceName = computed(() => visibleWorkspace.value?.name);
// A disabled host disappears from the available selection. Keep the draft on its original host.
const activeHostId = computed(() => {
  const selected = workspacesStore().storedActiveWorkspaceId;
  const workspace = workspacesView.value.find(ws => ws.id === selected);
  return workspace ? workspace.hostId : visibleWorkspace.value?.hostId;
});
const hostBlocked = computed(() => hostsStore().blocked(activeHostId.value));
const sessionWorktree = client.activeSessionWorktree;
const interruptible = computed(
  () => props.working === true || client.activeSessionEnvironment.value === 'settingUp',
);
const turnError = computed(() => client.activeTurnError.value ?? null);
const turnRetry = computed(() => client.activeTurnRetry.value ?? null);
const turnEnd = client.activeTurnEnd;
const recentSessions = computed(() => client.recentSessionsForWorkspace(activeWorkspaceId.value));

const {
  trustDenied,
  trustReadPending,
  trustRejected,
  trustGateOpen,
  busy: trustBusy,
  trustWorkspace: onTrustWorkspace,
  rejectTrust,
  gateSubmitForTrust,
} = useWorkspaceTrust();

const trustSubmitBlockedReason = computed(() =>
  props.workbenchSubmitBlockedReason ?? (!props.createWorkbenchOnSubmit && trustReadPending.value && !hostBlocked.value ? t('workspace.trust.checking') : undefined),
);
const trustSubmitBlockedTooltip = computed(() =>
  !props.createWorkbenchOnSubmit && trustReadPending.value && !hostBlocked.value ? t('workspace.trust.checkingHint') : undefined,
);

function gateSubmit(): boolean {
  return !props.workbenchSubmitBlockedReason && (props.createWorkbenchOnSubmit || (!hostBlocked.value && gateSubmitForTrust()));
}


const isEmptyDraft = computed(() => turns.value.length === 0 && !sessionLoading.value);
const showTrustDialog = computed(
  () => chatActive.value && trustDenied.value && (trustGateOpen.value || (isEmptyDraft.value && !trustRejected.value)),
);

function onRejectTrust(): void {
  trustGateOpen.value = false;
  if (isEmptyDraft.value) rejectTrust();
}

const wsPickOpen = ref(false);
const wsPanelRef = ref<InstanceType<typeof Menu> | null>(null);
const wsChipRef = ref<HTMLButtonElement | null>(null);
const wsPickUp = ref(false);
const wsPickMaxHeight = ref<string | null>(null);

const workbenchProjectsOnly = computed(() => Boolean(props.workbenchPicker));
const workbenchChoices = computed(() => props.workbenchOptions ?? []);
const pickerWorkspaceId = computed(() => workbenchProjectsOnly.value ? props.workbenchId : activeWorkspaceId.value);

const activeWorkspaceLabel = computed(() => {
  const w = workspaces.value.find((ws) => ws.id === activeWorkspaceId.value);
  return w?.name ?? workspaceName.value ?? '';
});

const { sidebarTabs } = useSidebarTabs();
const showWorkspaceHome = computed(
  () => !props.mobile && !starting.value && draftEntry.value === 'workspace' && sidebarTabs.value,
);

const hasWorkspaces = computed(() => workbenchProjectsOnly.value || workspaces.value.length > 0);

const workspaceQuery = ref('');
const wsSearchRef = ref<InstanceType<typeof MenuSearch> | null>(null);
const filteredWorkspaces = computed(() =>
  workbenchProjectsOnly.value
    ? workbenchChoices.value.filter(desk => pathSearchKey(desk.name).includes(pathSearchKey(workspaceQuery.value.trim())))
      .map(desk => ({ ...desk, hostId: undefined, description: undefined }))
    : filterWorkspaces(workspaces.value, workspaceQuery.value, hostsStore().searchTerms)
      .map(workspace => ({ ...workspace, description: hostsStore().workspacePathLabel(workspace, t) })),
);

watch(wsPickOpen, async (open) => {
  if (!open) {
    workspaceQuery.value = '';
    return;
  }
  await nextTick();
  wsSearchRef.value?.focus();
});

function closeWsPick(restoreFocus = false): void {
  wsPickOpen.value = false;
  if (restoreFocus) wsChipRef.value?.focus();
}

function wsPanelItems(): HTMLElement[] {
  return [...(wsPanelRef.value?.el?.querySelectorAll<HTMLElement>('.ui-menu-item:not(:disabled)') ?? [])];
}

function focusWsItem(key: string, shiftKey = false): boolean {
  const items = wsPanelItems();
  const current = items.indexOf(uiDocument.value.activeElement as HTMLElement);
  const next = menuNavigationIndex(key, shiftKey, current, items.length);
  if (next === null || next < 0) return false;
  items[next]?.focus();
  return true;
}

function onWsPanelKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeWsPick(true);
    return;
  }
  if (event.key === 'Tab') return;
  if (focusWsItem(event.key)) {
    event.preventDefault();
    event.stopPropagation();
  }
}

function toggleWsPick(event: MouseEvent): void {
  if (wsPickOpen.value) {
    closeWsPick();
    return;
  }
  const anchor = (event.currentTarget as HTMLElement | null)?.closest('.ws-anchor');
  const scroller = anchor?.closest('.panes');
  if (anchor instanceof HTMLElement && scroller instanceof HTMLElement) {
    const chip = anchor.getBoundingClientRect();
    const port = scroller.getBoundingClientRect();
    const below = port.bottom - chip.bottom - 4;
    const above = chip.top - port.top - 4;
    wsPickUp.value = above > below;
    const available = Math.max(0, Math.floor(wsPickUp.value ? above : below));
    wsPickMaxHeight.value = `min(calc(var(--space-8) * 10), ${available}px)`;
  } else {
    wsPickUp.value = false;
    wsPickMaxHeight.value = null;
  }
  wsPickOpen.value = true;
}

function pickWorkspace(id: string): void {
  if (workbenchProjectsOnly.value) {
    if (!workbenchChoices.value.some(desk => desk.id === id)) return;
    wsPickOpen.value = false;
    if (id !== props.workbenchId) emit('selectWorkbench', id);
    return;
  }
  const workspace = workspaces.value.find((item) => item.id === id);
  if (!workspace || hostsStore().blocked(workspace.hostId)) return;
  wsPickOpen.value = false;
  if (id !== activeWorkspaceId.value) emit('selectWorkspace', id);
}

function selectSecuritiesWorkspace(event: Event): void {
  const id = (event.target as HTMLSelectElement).value;
  pickWorkspace(id);
}

safeRemove(STORAGE_KEYS.contentAlign);

const chatPaneRef = ref<InstanceType<typeof ChatPane> | null>(null);
const emptyComposerRef = ref<ComposerHandle | null>(null);
const dockedComposerRef = ref<ComposerHandle | null>(null);
function loadComposerForEdit(
  value: string,
  attachments?: TurnAttachment[],
  restoreEntries?: AttachmentEntry[],
  snapshot?: ComposerDocumentSnapshot,
): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer) return false;
  previewChatRef.value?.reveal();
  const ok = composer.loadForEdit(value, snapshot);
  if (ok === false) return false;
  if (snapshot !== undefined) return true;
  if (restoreEntries !== undefined && composer.restoreDraftEntries) {
    composer.restoreDraftEntries(restoreEntries);
    return true;
  }
  composer.loadAttachmentsForEdit(attachments ?? []);
  return true;
}

function prependComposerTaskPrompt(prompt: string): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer?.prependTaskPrompt) return false;
  previewChatRef.value?.reveal();
  return composer.prependTaskPrompt(prompt) !== false;
}

const sharedMaterials = ref<InstanceType<typeof SharedMaterials>>();
const simpleChat = ref(false);
const workHome = computed(() => securitiesHome.value && isEmptyDraft.value && !simpleChat.value);
const composerExtraAddItems = computed(() =>
  securitiesHome.value
    ? [
        { label: '添加插件', icon: 'apps-add' as const, action: () => useWorkbenchClient().openCapabilities() },
        ...(workHome.value ? [{ label: '添加共享资料', action: () => sharedMaterials.value?.open() }] : []),
      ]
    : []
);
watch(
  () => workHome.value ? workspaces.value.find(item => item.id === activeWorkspaceId.value) : undefined,
  workspace => {
    if (!workspace) return;
    const name = workspace.name;
    const role = /投顾|顾问|财富|客户服务|理财|advisor|wealth/i.test(name) ? 'wealth'
      : /投研|研究|分析师|research/i.test(name) ? 'research'
      : securitiesRoles.find(item => securities.workspaceByRole.value[item.id] === workspace.id)?.id;
    if (role && role !== securities.role.value) securities.selectRole(role);
  },
  { immediate: true },
);
const securitiesPlaceholder = computed(() => {
  if (simpleChat.value) return '尽管问，或聊聊证券市场…';
  return securities.role.value === 'research'
    ? '整理行业情报，或检查报告中的数字与引用…'
    : '整理客户回访，或解释账户中的资金与持仓变化…';
});
const chatSuggestions = [
  { title: '读懂市场', description: '概括指数变化与行业表现', prompt: '概括今天A股市场的主要变化，并说明可能影响哪些行业。' },
  { title: '比较公司', description: '梳理公司动态与关注点', prompt: '比较宁德时代和比亚迪近期经营动态，列出需要关注的差异。' },
  { title: '跟踪行业', description: '从公告与政策发现新变化', prompt: '整理新能源汽车行业近期值得关注的公告和政策，按影响分类。' },
  { title: '准备晨会', description: '生成简报结构与核查清单', prompt: '把下面的研究观点整理成晨会简报提纲，并标出待核实信息。' },
];

async function loadSecuritiesTask(skill: { title: string }, text: string): Promise<void> {
  securitiesContextOpen.value = false;
  if (!insertSecuritiesPrompt(skill.title, text) || !simpleChat.value || props.createWorkbenchOnSubmit) return;
  await nextTick();
  emptyComposerRef.value?.submit?.();
}

function insertSecuritiesPrompt(title: string, text: string, materials = '', skillName?: string): boolean {
  const skill = skillName && client.skills.value.find(item => item.name === skillName);
  const skillReference = skill
    ? serializeMention({ kind: 'skill', name: skill.name, path: skill.path })
    : skillName ? `/skill:${skillName}` : '';
  const prompt = skillReference && text ? `${skillReference} ${text}` : skillReference || text;
  if (!emptyComposerRef.value?.insertPrompt?.(prompt, 'replace')) return false;
  securities.selectCapability(activeWorkspaceId.value ?? '', title, materials);
  return true;
}

function insertComposerQuote(quote: string, comment?: string, source?: string): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer?.insertQuote) return false;
  previewChatRef.value?.reveal();
  const ok = composer.insertQuote(quote, comment, source);
  return ok !== false;
}

function removeComposerQuote(source: string, text: string): boolean {
  return (dockedComposerRef.value ?? emptyComposerRef.value)?.removeQuote?.(source, text) ?? false;
}

function insertComposerPathMention(path: string, kind: 'file' | 'folder'): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer?.insertPathMention) return false;
  previewChatRef.value?.reveal();
  const ok = composer.insertPathMention(path, kind);
  return ok !== false;
}

function insertScreenshotAnnotation(file: File, comment: string): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer?.insertScreenshotAnnotation) return false;
  previewChatRef.value?.reveal();
  const ok = composer.insertScreenshotAnnotation(file, comment);
  return ok !== false;
}

function addComposerFiles(files: File[]): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  if (!composer?.addFiles) return false;
  previewChatRef.value?.reveal();
  const ok = composer.addFiles(files);
  return ok !== false;
}

function insertKnowledgeReference(files: File[], prompt: string): boolean {
  const attached = files.length === 0 ? true : addComposerFiles(files);
  if (!attached) return false;
  if (prompt.trim()) prependComposerTaskPrompt(prompt);
  return true;
}

function hasInsertableComposer(): boolean {
  const docked = dockedComposerRef.value;
  if (docked?.hasInsertableComposer !== undefined) return docked.hasInsertableComposer();
  return emptyComposerRef.value?.insertQuote !== undefined;
}

function isComposerEmpty(): boolean {
  const composer = dockedComposerRef.value ?? emptyComposerRef.value;
  return composer ? (composer.isEmpty?.() ?? true) : true;
}

function clearComposerAfterDispatch(expectedSnapshot?: ComposerDocumentSnapshot): void {
  (dockedComposerRef.value ?? emptyComposerRef.value)?.clearAfterDispatch(expectedSnapshot);
  securities.clearCapability(activeWorkspaceId.value ?? '');
}

const backgroundTasks = computed(() => tasks.value.filter((t) => t.runInBackground === true));
const bashTasks = computed(() =>
  backgroundTasks.value.filter(
    (t) => t.kind === 'bash' || (t.kind === 'tool' && !t.id.startsWith('question-')),
  ),
);
const subagentTasks = computed(() => backgroundTasks.value.filter((t) => t.kind === 'subagent'));
const bashRunning = computed(() => bashTasks.value.filter((t) => t.state === 'run').length);
const subagentRunning = computed(() => subagentTasks.value.filter((t) => t.state === 'run').length);

function resolveAgentTaskId(toolCallId: string): string | undefined {
  const allTasks = tasks.value;
  const task =
    allTasks.find((tk) => tk.id === toolCallId) ?? allTasks.find((tk) => tk.parentToolCallId === toolCallId);
  if (task?.agentId) return task.agentId;
  const unmapped = allTasks.filter(
    (tk) => tk.kind === 'subagent' && !tk.parentToolCallId && tk.agentId,
  );
  if (unmapped.length === 1) return unmapped[0]!.agentId;
  return undefined;
}
provide(ResolveAgentTaskIdKey, resolveAgentTaskId);
const modelDisplay = inject(ModelDisplayKey, undefined);
const subagentEffort = inject(SubagentEffortKey, undefined);
function resolveAgentModel(
  toolCallId: string,
  agentId?: string,
): { display?: string; effort?: string } | undefined {
  const target = agentId ?? resolveAgentTaskId(toolCallId);
  if (target === undefined) return undefined;
  const task = tasks.value.find((tk) => tk.agentId === target || tk.id === target);
  const display = modelDisplay?.(task?.model);
  const effort = subagentEffort?.(task?.thinkingEffort);
  if (display === undefined && effort === undefined) return undefined;
  return { display, effort };
}
provide(ResolveAgentModelKey, resolveAgentModel);
function resolveAgentTaskState(
  toolCallId: string,
  agentId: string | undefined,
): TaskItem['state'] | undefined {
  const byCall = tasks.value.find((tk) => tk.parentToolCallId === toolCallId);
  if (byCall !== undefined) return byCall.state;
  if (agentId === undefined) return undefined;
  return tasks.value.find(
    (tk) => (tk.agentId === agentId || tk.id === agentId) && tk.parentToolCallId === undefined,
  )?.state;
}
provide(ResolveAgentTaskStateKey, resolveAgentTaskState);
function resolveDetachableTask(toolCallId: string): boolean {
  return tasks.value.some(
    (tk) => tk.parentToolCallId === toolCallId && tk.state === 'run' && tk.runInBackground !== true,
  );
}
provide(ResolveDetachableTaskKey, resolveDetachableTask);
provide(FetchTurnFileChangesKey, turnFileChangesFetcher(
  () => props.sessionId,
  () => sessionObservationOptions(props.sessionId),
));
const todoDoneCount = computed(() => todos.value.filter((td) => td.status === 'done').length);
const hasDockWork = computed(() =>
  goal.value != null ||
  bashTasks.value.length > 0 ||
  subagentTasks.value.length > 0 ||
  todos.value.length > 0,
);
const dockPanel = ref<'bash' | 'subagent' | 'todos' | 'goal' | 'plan' | null>(null);

function toggleDockPanel(panel: 'bash' | 'subagent' | 'todos' | 'goal' | 'plan'): void {
  if (pendingQuestion.value) return;
  dockPanel.value = dockPanel.value === panel ? null : panel;
}

function closeDockPanel(): void {
  dockPanel.value = null;
}

function focusGoal(): void {
  if (goal.value && !pendingQuestion.value) dockPanel.value = 'goal';
}

watch(
  () => [goal.value, bashTasks.value.length, subagentTasks.value.length, todos.value.length, props.planMode, sessionPlans.value] as const,
  () => {
    const panel = dockPanel.value;
    if (panel === null) return;
    const backed =
      (panel === 'goal' && goal.value != null) ||
      (panel === 'bash' && bashTasks.value.length > 0) ||
      (panel === 'subagent' && subagentTasks.value.length > 0) ||
      (panel === 'todos' && todos.value.length > 0) ||
      (panel === 'plan' &&
        (props.planMode === true || Object.keys(sessionPlans.value).length > 0));
    if (!backed) closeDockPanel();
  },
);

function tocTitle(turn: ChatTurn): string {
  return turnTocTitle(turn, t);
}

const conversationTocItems = computed<ConversationTocItem[]>(() =>
  turns.value
    .filter((turn) => turn.role === 'user')
    .map((turn, index) => ({
      id: turn.id,
      role: turn.role,
      no: index + 1,
      title: tocTitle(turn),
    })),
);

const pendingQuestion = computed<UIQuestion | undefined>(() =>
  questions.value.length > 0 ? questions.value[0] : undefined,
);

const questionBusyKind = computed<'answer' | 'dismiss' | undefined>(() => {
  const q = pendingQuestion.value;
  if (!q) return undefined;
  return props.pendingQuestionActions?.[q.questionId];
});

const pendingApproval = computed(() =>
  approvals.value.length > 0 ? approvals.value[0] : undefined,
);

const approvalBusy = computed<boolean>(() => {
  const a = pendingApproval.value;
  if (!a) return false;
  return !!props.pendingApprovalActions?.[a.approvalId];
});

const transcriptSearchOpen = ref(false);
const historySelection = ref(false);
const historyState = new Map<string, unknown>();

const transcriptSearchRef = ref<InstanceType<typeof TranscriptSearch> | null>(null);
let searchPreFocus: Element | null = null;

function openTranscriptSearch(): void {
  if (turns.value.length === 0) return;
  if (transcriptSearchOpen.value) {
    transcriptSearchRef.value?.focusInput();
    return;
  }
  searchPreFocus = uiDocument.value.activeElement;
  transcriptSearchOpen.value = true;
  track('search_opened', {});
}

function closeTranscriptSearch(): void {
  if (searchPreFocus instanceof HTMLElement && searchPreFocus.isConnected) {
    searchPreFocus.focus();
  }
  searchPreFocus = null;
  transcriptSearchOpen.value = false;
}

watch(
  () => turns.value.length === 0 && !sessionLoading.value,
  (empty) => {
    if (empty && transcriptSearchOpen.value) closeTranscriptSearch();
  },
);
const {
  panesRef,
  dockRef,
  bindChatPane,
  bindDock,
  following,
  showPill,
  panesScrolling,
  dockHeight,
  contentWrapStyle,
  chatDockStyle,
  activeTurnId,
  onPanesScroll,
  onPanesWheel,
  onPanesPointerDown,
  onPanesTouchStart,
  onPanesTouchMove,
  onTranscriptKeyDown,
  scrollToBottom,
  scrollToTurn,
  revealTranscriptRange,
  followAfterUserAction,
  handleLoadOlderMessages,
} = useTranscriptScrollBinding({
  sessionId: () => props.sessionId,
  mobile: () => props.mobile,
  turns,
  hasMoreMessages,
  loadingMore,
  conversationTocItems,
  loadOlderMessages: (sessionId) => client.loadOlderMessages(sessionId),
  keyScrollBlocked: (event) => isImeKeyEvent(event) || anyOverlayOpen.value || composerPopupOpen(),
});
useTranscriptStabilityProbe(panesRef);
type ComposerHandle = {
  loadForEdit: (value: string, snapshot?: ComposerDocumentSnapshot) => boolean | void;
  prependTaskPrompt?: (prompt: string) => boolean | void;
  insertPrompt?: (value: string, position?: 'start' | 'end' | 'replace') => boolean;
  submit?: () => void;
  rememberInHistory?: (text: string, snapshot?: ComposerDocumentSnapshot) => void;
  insertQuote?: (quote: string, comment?: string, source?: string) => boolean | void;
  removeQuote?: (source: string, text: string) => boolean;
  insertPathMention?: (path: string, kind: 'file' | 'folder') => boolean | void;
  insertScreenshotAnnotation?: (file: File, comment: string) => boolean | void;
  addFiles?: (files: File[]) => boolean | void;
  hasInsertableComposer?: () => boolean;
  loadAttachmentsForEdit: (atts: TurnAttachment[]) => void;
  restoreDraftEntries?: (entries: AttachmentEntry[]) => void;
  focus: () => void;
  openModelMenu?: (targetSid?: string) => void;
  closeOverlays?: () => void;
  clearAfterDispatch: (expectedSnapshot?: ComposerDocumentSnapshot) => void;
  anyPopupOpen?: boolean;
  needsAttention?: boolean;
  isEmpty?: () => boolean;
};
type RefArg = Element | (ComponentPublicInstance & Partial<ComposerHandle>) | null;

function bindChatDock(el: RefArg): void {
  const node = toHtmlEl(el);
  if (node === dockRef.value) return;
  if (
    el &&
    'loadForEdit' in el && typeof el.loadForEdit === 'function' &&
    'focus' in el && typeof el.focus === 'function'
  ) {
    dockedComposerRef.value = {
      loadForEdit: el.loadForEdit.bind(el),
      prependTaskPrompt:
        'prependTaskPrompt' in el && typeof el.prependTaskPrompt === 'function'
          ? el.prependTaskPrompt.bind(el)
          : undefined,
      rememberInHistory:
        'rememberInHistory' in el && typeof el.rememberInHistory === 'function'
          ? el.rememberInHistory.bind(el)
          : undefined,
      insertQuote:
        'insertQuote' in el && typeof el.insertQuote === 'function'
          ? el.insertQuote.bind(el)
          : undefined,
      removeQuote:
        'removeQuote' in el && typeof el.removeQuote === 'function'
          ? el.removeQuote.bind(el)
          : undefined,
      insertPathMention:
        'insertPathMention' in el && typeof el.insertPathMention === 'function'
          ? el.insertPathMention.bind(el)
          : undefined,
      insertScreenshotAnnotation:
        'insertScreenshotAnnotation' in el && typeof el.insertScreenshotAnnotation === 'function'
          ? el.insertScreenshotAnnotation.bind(el)
          : undefined,
      addFiles:
        'addFiles' in el && typeof el.addFiles === 'function'
          ? el.addFiles.bind(el)
          : undefined,
      hasInsertableComposer:
        'hasInsertableComposer' in el && typeof el.hasInsertableComposer === 'function'
          ? el.hasInsertableComposer.bind(el)
          : undefined,
      loadAttachmentsForEdit:
        'loadAttachmentsForEdit' in el && typeof el.loadAttachmentsForEdit === 'function'
          ? el.loadAttachmentsForEdit.bind(el)
          : () => {},
      restoreDraftEntries:
        'restoreDraftEntries' in el && typeof el.restoreDraftEntries === 'function'
          ? el.restoreDraftEntries.bind(el)
          : undefined,
      focus: el.focus.bind(el),
      openModelMenu:
        'openModelMenu' in el && typeof el.openModelMenu === 'function'
          ? el.openModelMenu.bind(el)
          : undefined,
      clearAfterDispatch:
        'clearAfterDispatch' in el && typeof el.clearAfterDispatch === 'function'
          ? el.clearAfterDispatch.bind(el)
          : () => {},
      get anyPopupOpen(): boolean {
        return 'anyPopupOpen' in el && el.anyPopupOpen === true;
      },
      get needsAttention(): boolean {
        return 'needsAttention' in el && el.needsAttention === true;
      },
      isEmpty:
        'isEmpty' in el && typeof el.isEmpty === 'function' ? el.isEmpty.bind(el) : undefined,
    };
  } else {
    dockedComposerRef.value = null;
  }
  bindDock(node);
}

function handleComposerSubmit(payload: ComposerSubmitPayload): void {
  followAfterUserAction();
  const context = workHome.value ? sharedMaterials.value?.context : '';
  emit('submit', context ? { ...payload, text: `${payload.text}\n\n${context}` } : payload);
}

function handleComposerSteer(payload: ComposerSteerPayload): void {
  followAfterUserAction();
  emit('steer', payload);
}

function handleComposerCommand(payload: ComposerCommandPayload): void {
  if (payload.delivery !== undefined || payload.cmd === '/compact' || payload.cmd.startsWith('/compact ')) {
    followAfterUserAction();
  }
  emit('command', payload);
}

function handleEditMessage(payload: {
  text: string;
  attachments?: TurnAttachment[];
  snapshot?: ComposerDocumentSnapshot;
  turnId: string;
}): void {
  followAfterUserAction();
  emit('editMessage', { ...payload, text: reviveQuoteBlockLinks(payload.text) });
}

async function handleEditQueued(promptId: string): Promise<void> {
  if (props.workbenchSkillPicker && !isComposerEmpty()) {
    toast({ layout: 'bar', mode: 'replace', variant: 'warning', title: '请先处理输入框中的内容，再编辑队列消息。', duration: 5000 });
    return;
  }
  const item = props.queued?.find((entry) => entry.id === promptId);
  const originSid = client.activeSessionId.value ?? undefined;
  const wasEmpty = isComposerEmpty();
  if (item === undefined || item.editable === false || !(await client.unqueue(item.id))) return;
  const text = item.editText ?? item.text;
  const snapshot = parseComposerSnapshot(item.snapshot) ?? undefined;
  if ((client.activeSessionId.value ?? undefined) === originSid) {
    if (wasEmpty && !isComposerEmpty()) {
      const entries = seedEntriesForTurnAttachments(item.attachments ?? []);
      const remembered = snapshot ?? createComposerSnapshot(textToDoc(text, { reviveMentions: true }), entries, entries.map((entry) => entry.attId));
      (dockedComposerRef.value ?? emptyComposerRef.value)?.rememberInHistory?.(text, remembered);
      return;
    }
    loadComposerForEdit(text, item.attachments, undefined, snapshot);
    return;
  }
  restoreSendDraftAtOrigin(originSid, {
    text,
    snapshot,
    restoreEntries: snapshot === undefined ? seedEntriesForTurnAttachments(item.attachments ?? []) : undefined,
  }, {
    activeSessionId: () => client.activeSessionId.value ?? undefined,
    composer: () => null,
  });
}

function handleReorderQueue(payload: { from: number; to: number }): void {
  const ids = (props.queued ?? []).map((item) => item.id);
  const moved = ids[payload.from];
  if (moved === undefined || payload.from === payload.to) return;
  const rest = ids.filter((id) => id !== moved);
  void client.reorderQueue(moved, rest[payload.to]);
}

function handleCancelScheduledCompact(): void {
  void client.cancelScheduledCompaction?.();
}

function handleQuestionAnswer(qid: string, resp: QuestionResponse): void {
  followAfterUserAction();
  void respondQuestion(qid, resp);
}

function handleApproval(
  id: string | undefined,
  response: { decision: 'approved' | 'rejected' | 'cancelled'; scope?: 'session'; feedback?: string } | undefined,
): void {
  if (!id || !response) return;
  void respondApproval(id, response);
}

const interruptedTurnId = computed<string | null>(() => {
  if (turnEnd.value?.outcome !== 'interrupted' || props.working || turnActive.value) return null;
  const last = turns.value[turns.value.length - 1];
  return last?.role === 'assistant' && turnHasOutput(last) ? last.id : null;
});

const turnFailed = computed<boolean>(
  () =>
    turnEnd.value?.outcome === 'failed' &&
    turnEnd.value.end_reason !== 'blocked' &&
    !props.working &&
    !turnActive.value &&
    turns.value.length > 0,
);

function handleResumeTurn(): void {
  if (!gateSubmit()) return;
  followAfterUserAction();
  emit('continue');
}

function handleForkTurn(payload: { turnIndex: number }): void {
  if (!props.sessionId) return;
  void client.forkSession(props.sessionId, payload.turnIndex);
}

const forkPending = computed(
  () =>
    props.sessionId !== undefined &&
    sessionRuntimeStore().forkInFlightBySession[props.sessionId] === true,
);

const { armed: escInterruptArmed, press: pressEscInterrupt, reset: resetEscInterrupt } = useEscInterrupt({
  sessionId: () => props.sessionId,
  working: () => interruptible.value,
  interrupt: handleInterrupt,
});

function handleInterrupt(): void {
  resetEscInterrupt();
  emit('interrupt');
}

function composerPopupOpen(): boolean {
  return (dockedComposerRef.value?.anyPopupOpen ?? emptyComposerRef.value?.anyPopupOpen) === true;
}

let lastPointerTarget: EventTarget | null = null;
function onDocumentPointerDown(event: PointerEvent): void {
  lastPointerTarget = event.target;
}

function onTranscriptSelectionChange(): void {
  const selection = uiDocument.value.getSelection();
  if (!selection || selection.isCollapsed) historySelection.value = false;
}

async function selectAllRegion(target: EventTarget | null): Promise<void> {
  const attended = target instanceof Element && target !== uiDocument.value.body ? target : lastPointerTarget;
  const previewChat = closestRegion(attended, '[data-preview-chat-open="true"]');
  const panel = previewChat ? null : closestRegion(attended, '.global-preview');
  if (panel) {
    const content = [...panel.querySelectorAll('[data-panel-content]')].find(element => !element.closest('[aria-hidden="true"], [inert]'));
    const body = panel.querySelector('.pt-body');
    const unmarkedContent = body === null ? panel : [...body.children].find(element => !element.closest('[aria-hidden="true"], [inert]'));
    const selectionTarget = content ?? unmarkedContent;
    if (selectionTarget) selectContentsOf(selectionTarget);
    else uiDocument.value.getSelection()?.removeAllRanges();
    return;
  }
  historySelection.value = true;
  await nextTick();
  const chat = panesRef.value?.querySelector('.chat');
  if (chat) selectContentsOf(chat);
}

function onKeyDown(event: KeyboardEvent): void {
  if (!chatActive.value) return;
  if (event.target instanceof Element && event.target.closest('.terminal-host') !== null) {
    return;
  }
  onTranscriptKeyDown(event);
  if (
    event.key === 'Escape' &&
    !anyOverlayOpen.value &&
    !composerPopupOpen() &&
    !event.defaultPrevented &&
    !event.repeat &&
    !isImeKeyEvent(event)
  ) {
    if (interruptible.value) {
      event.preventDefault();
      pressEscInterrupt();
    }
    return;
  }
  if (isFindKeyEvent(event) && !previewChatActive.value && !anyOverlayOpen.value && turns.value.length > 0) {
    event.preventDefault();
    openTranscriptSearch();
    return;
  }
  if (isSelectAllKeyEvent(event) && !anyOverlayOpen.value && !isEditableTarget(event.target)) {
    event.preventDefault();
    selectAllRegion(event.target);
  }
}

watch(uiDocument, (doc, _previous, onCleanup) => {
  doc.addEventListener('selectionchange', onTranscriptSelectionChange);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('pointerdown', onDocumentPointerDown, true);
  onCleanup(() => {
    doc.removeEventListener('selectionchange', onTranscriptSelectionChange);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('pointerdown', onDocumentPointerDown, true);
  });
}, { immediate: true, flush: 'post' });

async function locateTaskRecord(sessionId: string, target: { turnNumber?: number; toolId?: string }, current: () => boolean): Promise<boolean> {
  const turnId = await useWorkbenchClient().findTaskTurn(sessionId, target, current);
  await nextTick();
  if (!turnId || !current()) return false;
  const row = turns.value.findLast(turn => turn.conversationTurnIds?.includes(turnId)
    && (!target.toolId || turn.tools?.some(tool => tool.id === target.toolId)));
  if (!row) return false;
  const element = await chatPaneRef.value?.revealRecord(row.id, target.toolId);
  if (!element?.isConnected || !current()) return false;
  element.scrollIntoView({ block: 'center' });
  return true;
}

function focusComposer(): void {
  if (previewChatActive.value) {
    previewChatRef.value?.reveal();
    void nextTick(() => (dockedComposerRef.value ?? emptyComposerRef.value)?.focus());
  } else {
    (dockedComposerRef.value ?? emptyComposerRef.value)?.focus();
  }
}

watch([previewChatActive, chatActive], () => {
  if (!chatActive.value) emptyComposerRef.value?.closeOverlays?.();
  closeWsPick();
  if (transcriptSearchOpen.value) closeTranscriptSearch();
});

useComposerAutoFocus({
  sessionId: () => props.sessionId,
  mobile: () => props.mobile === true,
  starting: () => starting.value,
  dockedComposer: dockedComposerRef,
  emptyComposer: emptyComposerRef,
});

function notifyUndone(): void {
  toast({ layout: 'bar', mode: 'replace', variant: 'success', title: t('conversation.undone'), duration: 3000 });
}

const showEmptyToggles = computed(
  () => !props.mobile && turns.value.length === 0 && !sessionLoading.value,
);

async function revealWorkbenchTurn(id: string): Promise<boolean> {
  const element = await chatPaneRef.value?.revealTurn(id);
  if (!element?.isConnected) return false;
  element.scrollIntoView({ block: 'center' });
  return true;
}

defineExpose({ revealWorkbenchTurn, loadComposerForEdit, prependComposerTaskPrompt, insertSecuritiesPrompt, insertComposerQuote, removeComposerQuote, insertComposerPathMention, insertScreenshotAnnotation, addComposerFiles, insertKnowledgeReference, hasInsertableComposer, isComposerEmpty, clearComposerAfterDispatch, focusComposer, locateTaskRecord, openModelMenu: (targetSid?: string) => (dockedComposerRef.value ?? emptyComposerRef.value)?.openModelMenu?.(targetSid), notifyUndone, selectAllRegion, focusGoal, closeDockPanel, composerPopupOpen });
</script>

<template>
  <section class="con conversation-layout" :class="{ mobile, 'workbench-conversation': customWorkbenchLayout }">
    <ChatHeader
      v-if="chatActive && !mobile && !customWorkbenchLayout && !(turns.length === 0 && !sessionLoading)"
      :debug-context-enabled="debugModeEnabled && Boolean(sessionId)"
      :debug-context-active="showDebugContext"
      @copy-all="(onCopied) => chatPaneRef?.copyConversation(onCopied)"
      @copy-final-summary="(onCopied) => chatPaneRef?.copyFinalSummary(onCopied)"
      @toggle-pin="(id) => emit('togglePin', id)"
      @toggle-debug-context="toggleDebugContext"
    />
    <div
      v-else-if="!mobile && !customWorkbenchLayout"
      class="conversation-top-drag"
      :class="{ 'macos-desktop': isMacosDesktop }"
    />
    <ViewToggles v-if="showEmptyToggles && !customWorkbenchLayout" class="empty-toggles" />

    <ConversationToc
      :items="conversationTocItems"
      :session-id="sessionId"
      :active-turn-id="activeTurnId"
      :mobile="mobile"
      :session-loading="sessionLoading"
      :window-history="!mobile && turns.length > 40"
      @select="scrollToTurn"
    />

    <PreviewChatOverlay
      ref="previewChatRef"
      :active="previewChatActive"
      :host="previewChatHost"
      :attention="pendingQuestion !== undefined || pendingApproval !== undefined || dockedComposerRef?.needsAttention === true"
      :working="working || starting"
      :has-messages="turns.length > 0 || sessionLoading"
      :label="advisorExpandedWorkbench ? '打开 Chat' : t('panel.previewChatOpen')"
      :title="advisorExpandedWorkbench ? 'Chat' : t('panel.previewChatTitle')"
      :collapse-label="advisorExpandedWorkbench ? '收起 Chat' : t('panel.previewChatCollapse')"
      :attention-label="t('panel.previewChatAttention')"
      :composer-popup-open="composerPopupOpen()"
      @expand="focusComposer"
    >
    <div class="chat-layout" :class="{ 'preview-chat-layout': previewChatActive, 'preview-chat-layout--empty': previewChatActive && turns.length === 0 && !sessionLoading }">
      <div class="chat-main">
      <div
        :ref="bindChatPane"
        class="panes chat-scroll conversation-scroll"
        :class="{
          'is-transcript': !isEmptyDraft,
          'is-work-home': workHome,
          'is-following': following,
          scrolling: panesScrolling,
        }"
        @scroll.passive="onPanesScroll"
        @wheel.passive="onPanesWheel"
        @pointerdown.passive="onPanesPointerDown"
        @touchstart.passive="onPanesTouchStart"
        @touchmove.passive="onPanesTouchMove"
      >
        <div class="content-wrap" :class="[mobile ? 'align-mobile' : 'align-center', { 'securities-start': securitiesHome && isEmptyDraft, 'work-start': workHome, 'workbench-start': workbenchHome && isEmptyDraft }]" :style="workHome ? undefined : previewChatActive && isEmptyDraft ? { paddingBottom: '0px' } : contentWrapStyle">
          <template v-if="turns.length === 0 && !sessionLoading">
            <div v-if="!previewChatActive && !brandedHome" class="empty-spacer" />
            <div v-if="brandedHome" class="securities-brand" :class="{ 'yanxu-start-brand': securitiesHome }"><h1>华泰证券 · 研序</h1><p>让专业有据，让工作有序。</p></div>
            <div v-if="!previewChatActive && !brandedHome" class="empty-hint">
              <h1 v-if="!starting" class="empty-logo"><YanxuBrandMark :size="34" />华泰研序</h1>
              <span v-else class="empty-hint-title is-starting">
                <Spinner size="sm" />
                <span>{{ t('conversation.starting') }}</span>
              </span>
            </div>
            <div v-if="!starting && !previewChatActive && !brandedHome" class="ws-pill-row">
              <template v-if="chatActive && hasWorkspaces">
                <CreateEnvironmentPicker :workspace-id="activeWorkspaceId" />
                <CreateSourceBranchPicker :workspace-id="activeWorkspaceId" />
              </template>
            </div>
            <HostNotice v-if="!starting && !previewChatActive" class="empty-host-notice" :host-id="activeHostId" />
            <Composer
              :draft-scope-key="draftScopeKey"
              :workbench-skill-picker="workbenchSkillPicker"
              :workbench-skill-catalog="skillCatalog"
              :workbench-methods="workbenchMethods"
              ref="emptyComposerRef"
              :interrupt-armed="escInterruptArmed"
              class="empty-composer"
              :class="{ 'securities-composer': securitiesHome }"
              hide-context
              :session-submit-blocked-reason="trustSubmitBlockedReason"
              :session-submit-blocked-tooltip="trustSubmitBlockedTooltip"
              :before-submit="gateSubmit"
              :defer-submit-reset="true"
              :extra-builtin-commands="feedbackCommands"
              :extra-add-items="composerExtraAddItems"
              :placeholder-text="recommendations?.placeholder ?? (securitiesHome ? securitiesPlaceholder : undefined)"
              v-bind="screenshotProps"
              @snapshot-change="workbenchRole && emit('workbenchSnapshotChange', $event)"
              @submit="handleComposerSubmit"
              @steer="handleComposerSteer"
              @steer-queued="emit('steerQueued', $event)"
              @command="handleComposerCommand"
              @interrupt="handleInterrupt"
              @focus-goal="focusGoal"
              @login="emit('login')"
              @configure-model="emit('configureModel')"
            >
              <template v-if="workHome" #before-input>
                <SharedMaterials ref="sharedMaterials" :key="activeWorkspaceId ?? ''" :workspace-id="activeWorkspaceId ?? ''" :workspace-name="activeWorkspaceLabel" @create="emit('addWorkspace')" />
              </template>
              <template v-if="workbenchHome && workbenchRole" #before-quick-skills>
                <div class="workbench-home-picker">
                  <label for="workbench-home-select">工作台</label>
                  <div class="workbench-select-wrap">
                    <svg class="workbench-select-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9" /><path d="M8 7v-2a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2" /></svg>
                    <select id="workbench-home-select" :value="workbenchId" aria-label="选择对话工作台" @change="emit('selectWorkbench', ($event.target as HTMLSelectElement).value)">
                      <option v-for="option in workbenchOptions" :key="option.id" :value="option.id">{{ option.name }}</option>
                    </select>
                    <svg class="workbench-select-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6l6 -6" /></svg>
                  </div>
                </div>
              </template>
            </Composer>
            <template v-if="securitiesHome">
              <div v-if="!simpleChat" class="workspace-picker">
                <label for="conversation-workspace">工作台</label>
                <div class="workspace-select-wrap">
                  <div v-if="hasWorkspaces" class="ws-anchor">
                    <Tooltip :text="t('conversation.switchWorkspace')">
                      <button
                        id="conversation-workspace"
                        aria-label="选择对话工作台"
                        ref="wsChipRef"
                        type="button"
                        class="chip-trigger ws-chip"
                        :class="{ open: wsPickOpen }"
                        aria-haspopup="dialog"
                        :aria-expanded="wsPickOpen"
                        @click.stop="toggleWsPick"
                      >
                        <WorkspaceIcon :host-id="activeHostId" status="all" />
                        <span class="ws-chip-name">{{ workbenchProjectsOnly ? (workbenchName || '请选择工作台') : activeWorkspaceLabel }}</span>
                        <Icon class="chip-trigger-chev" name="chevron-down" size="sm" />
                      </button>
                    </Tooltip>
                    <Menu
                      v-if="wsPickOpen"
                      ref="wsPanelRef"
                      class="ws-panel"
                      :class="{ up: wsPickUp }"
                      :style="wsPickMaxHeight ? { maxHeight: wsPickMaxHeight } : undefined"
                      role="dialog"
                      :aria-label="t('conversation.switchWorkspace')"
                      @keydown="onWsPanelKeydown"
                    >
                      <MenuSearch
                        ref="wsSearchRef"
                        v-model="workspaceQuery"
                        class="ws-search"
                        divider
                        :placeholder="t('workspace.projectSearchPlaceholder')"
                        @navigate="focusWsItem"
                        @escape="closeWsPick(true)"
                        @click.stop
                        @keydown.stop
                      />
                      <div class="ws-list" role="listbox" :aria-label="t('conversation.switchWorkspace')">
                        <MenuItem
                          v-for="w in filteredWorkspaces"
                          :key="w.id"
                          class="ws-row"
                          role="option"
                          :selected="w.id === pickerWorkspaceId"
                          :description="w.description"
                          :disabled="hostsStore().blocked(w.hostId)"
                          @click.stop="pickWorkspace(w.id)"
                        >
                          <template #icon><WorkspaceIcon :host-id="w.hostId" status="all" /></template>
                          <span class="ws-name">{{ w.name }}</span>
                        </MenuItem>
                        <div v-if="filteredWorkspaces.length === 0" class="ws-empty">
                          {{ t('workspace.projectSearchNoResults') }}
                        </div>
                      </div>
                      <MenuItem v-if="!workbenchProjectsOnly" separator />
                      <MenuItem v-if="!workbenchProjectsOnly" role="button" @click.stop="closeWsPick(); emit('addWorkspace')">
                        <Icon name="folder-plus" />
                        <span>{{ t('conversation.addWorkspace') }}</span>
                      </MenuItem>
                    </Menu>
                  </div>
                  <button v-else id="conversation-workspace" aria-label="选择对话工作台" type="button" class="chip-trigger ws-chip ws-ghost" @click="emit('addWorkspace')">
                    <Icon name="folder-plus" />
                    <span>{{ t('conversation.addWorkspace') }}</span>
                  </button>
                </div>
                <button v-if="!workbenchProjectsOnly" class="securities-context" type="button" aria-label="查看工作上下文" aria-haspopup="dialog" @click="securitiesContextOpen = true">
                  {{ securitiesRoleLabel }} · {{ securitiesSelection?.title || '使用本台资料' }}
                </button>
              </div>
              <SecuritiesHome v-if="!simpleChat && !workbenchBuilder" @prompt="loadSecuritiesTask" />
              <template v-else-if="!workbenchBuilder">
                <button class="securities-context chat-context" aria-label="查看工作上下文" type="button" aria-haspopup="dialog" @click="securitiesContextOpen = true">
                  <SecuritiesIcon name="message-circle" />
                  证券问答 · 灵感整理 · 日常交流
                </button>
                <div class="chat-suggestions">
                  <button v-for="item in chatSuggestions" :key="item.title" type="button" @click="loadSecuritiesTask(item, item.prompt)">
                    <b>{{ item.title }}</b>
                    <small>{{ item.description }}</small>
                  </button>
                </div>
              </template>
              <Dialog :open="securitiesContextOpen" title="工作上下文" @close="securitiesContextOpen = false">
                <WorkspaceHome
                  v-if="showWorkspaceHome && !workbenchProjectsOnly"
                  :workspace-name="activeWorkspaceLabel"
                  :workspace-root="panelRoots.root"
                  :workspace-dirs="panelRoots.roots"
                  :workspace-host-id="activeHostId"
                />
                <div class="securities-context-details">
                  <label>当前岗位<span>{{ securitiesRoleLabel }}</span></label>
                  <label>工作台<select :value="pickerWorkspaceId ?? ''" aria-label="当前工作台" @change="selectSecuritiesWorkspace">
                    <option disabled value="">请选择工作台</option>
                    <option v-for="option in workbenchProjectsOnly ? workbenchChoices : []" :key="option.id" :value="option.id">{{ option.name }}</option>
                    <option v-for="workspace in workbenchProjectsOnly ? [] : workspaces" :key="workspace.id" :value="workspace.id" :disabled="hostsStore().blocked(workspace.hostId)">{{ workspace.name }} · {{ hostsStore().workspacePathLabel(workspace, t) }}</option>
                  </select></label>
                  <label>运行环境<span v-if="activeWorkspaceId" class="securities-environment"><CreateEnvironmentPicker :workspace-id="activeWorkspaceId" /><CreateSourceBranchPicker :workspace-id="activeWorkspaceId" /></span><span v-else>选择工作台后设置</span></label>
                  <label>资料范围<span>{{ securitiesSelection?.materials || '当前工作台与已添加材料' }}</span></label>
                  <label>已选能力<span>{{ securitiesSelection?.title || '通用对话' }}</span></label>
                </div>
                <div class="context-actions">
                  <button type="button" @click="securitiesContextOpen = false; emit('addWorkspace')"><Icon name="folder-plus" aria-hidden="true" />新建项目</button>
                  <button type="button" @click="securitiesContextOpen = false; useWorkbenchClient().openCapabilities()"><SecuritiesIcon name="apps" />插件</button>
                  <button type="button" @click="securitiesContextOpen = false; activeWorkspaceId ? emit('openWorkspaceFiles') : emit('addWorkspace')"><Icon name="file-text" aria-hidden="true" />资料库</button>
                </div>
                <div class="mode-switch" aria-label="对话模式" role="group">
                  <button type="button" :aria-pressed="!simpleChat" @click="simpleChat = false; securitiesContextOpen = false"><SecuritiesIcon name="briefcase-2" /> Work</button>
                  <button type="button" :aria-pressed="simpleChat" @click="simpleChat = true; securitiesContextOpen = false"><SecuritiesIcon name="message-circle" /> Chat</button>
                </div>
                <template #foot><button class="securities-context-confirm" type="button" @click="securitiesContextOpen = false">完成</button></template>
              </Dialog>
            </template>
            <template v-if="recommendations">
              <section class="workbench-home-recommendations" :aria-label="workbenchBuilder ? '构建推荐' : '证券工作推荐'">
                <div class="workbench-home-heading"><strong>{{ workbenchBuilder ? '构建推荐' : '证券工作推荐' }}</strong><span>{{ recommendations.group }}</span></div>
                <div class="workbench-home-grid">
                  <button v-for="(item, index) in recommendations.items" :key="item.title" type="button" class="workbench-home-card" :title="(workbenchBuilder || workbenchRole === 'sales') ? item.detail : item.prompt" @click="workbenchBuilder ? emptyComposerRef?.insertPrompt?.(item.prompt, 'replace') : prependComposerTaskPrompt(item.prompt)">
                    <span class="workbench-home-icon"><svg v-if="index === 0" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2" /><path d="M9 9l1 0" /><path d="M9 13l6 0" /><path d="M9 17l6 0" /></svg><svg v-else-if="index === 1" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" /><path d="M21 21l-6 -6" /></svg><svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8" /><path d="M14 19l2 2l4 -4" /><path d="M9 8h4" /><path d="M9 12h2" /></svg></span>
                    <span class="workbench-home-copy"><strong>{{ item.title }}</strong><small>{{ (workbenchBuilder || workbenchRole === 'sales') ? item.detail : item.prompt }}</small></span>
                    <svg class="workbench-home-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
                  </button>
                </div>
              </section>
            </template>
            <!-- Backdrop must live outside the composer card (container-type
                 captures position:fixed). -->
            <div v-if="wsPickOpen" class="ws-backdrop" @click="closeWsPick()" />
            <!-- The lower spacer hosts the recent sessions: the hero keeps its
                 fixed vertical middle whether or not the list exists. -->
            <div v-if="!previewChatActive && !brandedHome" class="empty-spacer empty-tail">
              <WorkspaceRecentSessions
                v-if="showWorkspaceHome && recentSessions.length > 0"
                :sessions="recentSessions"
              />
            </div>
          </template>
          <template v-else>
            <ErrorBoundary>
            <ChatPane
              ref="chatPaneRef"
              :workbench-methods="workbenchSkillPicker ? workbenchMethods : undefined"
              :key="sessionId ?? 'no-session'"
              :session-id="sessionId"
              :fork-enabled="sessionId !== undefined"
              :fork-pending="forkPending"
              :turns="turns"
              :history-turn-ids="historyTurnIds"
              :window-history="true"
              :history-state="historyState"
              :render-all-history="transcriptSearchOpen || historySelection"
              :cwd="status.cwd"
              :worktree="sessionWorktree"
              :approvals="approvals"
              :questions="questions"
              :turn-active="turnActive"
              :working="working"
              :session-loading="sessionLoading"
              :compaction="compaction"
              :has-more-messages="hasMoreMessages"
              :loading-more="loadingMore"
              :loading-more-error="loadingMoreError"
              :is-following="following"
              :queued="queued"
              :pending-compaction="pendingCompaction"
              :interrupted-turn-id="interruptedTurnId"
              :turn-failed="turnFailed"
              :turn-error="turnError"
              :turn-retry="turnRetry"
              :model-context="modelContext"
              @resume-turn="handleResumeTurn"
              @fork-turn="handleForkTurn"
              @open-media="emit('openMedia', $event)"
              @edit-message="handleEditMessage"
              @quote-action="emit('quoteAction', $event)"
              @load-older-messages="handleLoadOlderMessages"
              @edit-queued="handleEditQueued"
              @reorder-queue="handleReorderQueue"
              @steer-queued="emit('steerQueued', $event)"
            >
              <template v-if="customWorkbenchLayout" #transcript-header>
                <div class="workbench-session-context"><span>{{ workbenchName }} · 工作台共享资料</span><button type="button" @click="emit('openWorkbenchShared')">共享资料 ↗</button></div>
                <div class="workbench-thread-origin"><span>{{ workbenchName }}<template v-if="workbenchRole && workbenchName !== roleNames[workbenchRole]"> · {{ roleNames[workbenchRole] }}</template></span><h2>{{ workbenchSessionName || '新对话' }}</h2></div>
              </template>
              <template v-if="customWorkbenchLayout" #assistant-run-header>
                <div class="workbench-assistant-name"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6" /></svg><span>华泰研序</span></div>
              </template>
              <template v-if="workbenchRole" #turn-results="{ turn }">
                <slot v-if="turn" name="workbench-results" :turn-id="turn.id" :role="turn.role" />
              </template>
              <template v-if="supportsReplyFeedback" #assistant-reply-actions="{ turn }">
                <TurnFeedbackActions :target="feedbackTurnTarget(sessionId, turn)" />
              </template>
              <template v-if="supportsReplyFeedback" #assistant-reply-status="{ turn }">
                <TurnFeedbackStatus :target="feedbackTurnTarget(sessionId, turn)" />
              </template>
            </ChatPane>
            </ErrorBoundary>
          </template>
        </div>
      </div>
      <ChatDock
        :workbench-skill-picker="workbenchSkillPicker"
        :workbench-skill-catalog="skillCatalog"
        :workbench-methods="workbenchMethods"
        :draft-scope-key="draftScopeKey"
        v-if="!(turns.length === 0 && !sessionLoading)"
        :ref="bindChatDock"
        :class="{ 'securities-composer': !mobile && !previewChatActive }"
        :inactive="!chatActive"
        :interrupt-armed="escInterruptArmed"
        :style="chatDockStyle"
        :session-plans="sessionPlans"
        :dock-panel="dockPanel"
        :bash-tasks="bashTasks"
        :subagent-tasks="subagentTasks"
        :bash-running="bashRunning"
        :subagent-running="subagentRunning"
        :todo-done-count="todoDoneCount"
        :has-dock-work="hasDockWork"
        :todos="todos"
        :pending-question="pendingQuestion"
        :question-busy-kind="questionBusyKind"
        :pending-approval="pendingApproval"
        :approval-busy="approvalBusy"
        :mobile="mobile"
        :inline="previewChatActive"
        :session-submit-blocked-reason="trustSubmitBlockedReason"
        :session-submit-blocked-tooltip="trustSubmitBlockedTooltip"
        :before-submit="gateSubmit"
        :defer-submit-reset="true"
        :extra-builtin-commands="feedbackCommands"
        v-bind="screenshotProps"
        @toggle-dock-panel="toggleDockPanel($event)"
        @close-dock-panel="closeDockPanel()"
        @answer="handleQuestionAnswer"
        @approval="handleApproval"
        @snapshot-change="workbenchRole && emit('workbenchSnapshotChange', $event)"
        @submit="handleComposerSubmit"
              @steer="handleComposerSteer"
        @steer-queued="emit('steerQueued', $event)"
        @command="handleComposerCommand"
        @interrupt="handleInterrupt"
        @focus-goal="focusGoal"
        @login="emit('login')"
        @configure-model="emit('configureModel')"
      >
        <template #notice>
          <HostNotice class="dock-host-notice" :host-id="activeHostId" />
          <slot name="workbench-notice" />
        </template>
        <template v-if="customWorkbenchLayout" #composer-footer>
          <div class="workbench-composer-footer">
            <button type="button" @click="emit('openWorkbenchShared')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" /></svg>工作台资料</button>
            <button v-if="client.experimentalFlags.value['securities_workspace'] || !pluginsState.unsupported" type="button" @click="emit('openWorkbenchCapabilities')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 7l6 0" /><path d="M17 4l0 6" /></svg>插件</button>
            <button type="button" @click="emit('openWorkbenchLibrary')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12" /><path d="M19 16h-12a2 2 0 0 0 -2 2" /><path d="M9 8h6" /></svg>资料库</button>
            <span>{{ workbenchName }} · 保存后可在工作台内共享</span>
          </div>
        </template>
      </ChatDock>
      <JumpToBottomPill
        :show="showPill && turns.length > 0"
        :style="{ bottom: `${dockHeight + 12}px` }"
        :label="t('conversation.newMessages')"
        :aria-label="t('conversation.jumpToLatestAria')"
        @click="scrollToBottom(true)"
      />
      </div>
    </div>
    </PreviewChatOverlay>

    <WorkspaceTrustDialog
      :open="showTrustDialog"
      :busy="trustBusy"
      @trust="onTrustWorkspace"
      @reject="onRejectTrust"
    />

    <!-- Transcript find bar (Cmd/Ctrl+F) — floats over the transcript's
         top-right corner. -->
    <TranscriptSearch
      v-if="transcriptSearchOpen"
      ref="transcriptSearchRef"
      :pane="panesRef"
      :mobile="mobile"
      :reveal="revealTranscriptRange"
      @close="closeTranscriptSearch"
    />
  </section>
</template>

<style scoped src="@moonshot-ai/app-components/chip-trigger.css"></style>
<style scoped src="./conversation-layout.css"></style>
<style scoped src="./securities-composer.css"></style>
<style scoped>
.con {
  --read-max: 760px;
  --transcript-gutter: 36px;
  container-type: inline-size;
}

.empty-toggles {
  position: absolute;
  top: calc((var(--panel-head-h, 48px) - var(--icon-button-sm)) / 2);
  right: calc(var(--space-4) + var(--icon-button-sm) + var(--space-2));
  z-index: var(--z-sticky);
  -webkit-app-region: no-drag;
}
.app.right-panel-open .empty-toggles { right: var(--space-4); }

.panes {
  overflow-anchor: none;
  scrollbar-gutter: stable;
}
.panes.is-work-home { scrollbar-gutter: stable both-edges; }
.panes.is-transcript {
  container-type: inline-size;
}
.con:not(.mobile) .panes.is-transcript {
  padding-inline: var(--transcript-gutter);
}

.panes::-webkit-scrollbar {
  width: var(--space-2);
}
.panes::-webkit-scrollbar-thumb {
  min-height: var(--space-6);
  border: var(--space-05) solid transparent;
  border-radius: var(--radius-full);
  background: transparent;
  background-clip: padding-box;
}
.panes:hover::-webkit-scrollbar-thumb,
.panes.scrolling::-webkit-scrollbar-thumb {
  background-color: var(--color-chat-scrollbar);
}
.panes::-webkit-scrollbar-thumb:hover,
.panes::-webkit-scrollbar-thumb:active {
  background-color: var(--color-chat-scrollbar-hover);
}

.chat-layout {
  display: flex;
  flex-direction: row;
  height: 100%;
  min-height: 0;
  position: relative;
}
.preview-chat-layout {
  --read-max: 760px;
  height: min(520px, calc(var(--preview-chat-viewport-height, 100vh) * 0.6));
  max-height: calc(var(--preview-chat-viewport-height, 100dvh) - 180px);
}
.preview-chat-layout .content-wrap {
  min-height: 0;
}
.preview-chat-layout--empty.preview-chat-layout {
  height: auto;
}
.preview-chat-layout--empty .panes {
  flex: 0 1 auto;
}
.preview-chat-layout .empty-composer:not(.expanded) :deep(.ph) {
  min-height: 1lh;
}
.preview-chat-layout :deep(.chat) {
  padding-top: var(--space-2);
}
.preview-chat-layout :deep(.chat-dock::before) {
  display: none;
}
.chat-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}
.chat-scroll {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
}

.content-wrap {
  width: 100%;
  max-width: var(--read-max);
  min-height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}
.content-wrap.align-center { margin-left: auto; margin-right: auto; }
.content-wrap.align-left { margin-left: 0; margin-right: auto; }
.content-wrap.align-mobile { max-width: none; }
@media (max-width: 640px) {
  .con.mobile {
    min-width: 0;
    overflow: hidden;
  }
  .con.mobile .panes {
    scrollbar-gutter: auto;
    -webkit-overflow-scrolling: touch;
  }
  .content-wrap.align-mobile {
    width: 100%;
    min-width: 0;
  }
  .con.mobile .ws-pill-row {
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1-5);
    height: auto;
    padding: 0 var(--dock-inline-right, max(12px, var(--safe-right))) var(--space-1) var(--dock-inline-left, max(12px, var(--safe-left)));
  }
  .con.mobile .ws-pill-row :deep(.chip-trigger) {
    height: 32px;
    margin-bottom: 0;
    padding: 0 var(--space-3);
    font-size: var(--text-sm);
  }
  .con.mobile .ws-anchor,
  .con.mobile .ws-pill-row :deep(.wsb) {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
  }

  .con.mobile .empty-host-notice {
    flex: 1 1 100%;
    order: 1;
    margin: 0;
  }
}

.empty-spacer { flex: 1; }
.content-wrap.securities-start {
  max-width: 864px;
  padding: clamp(36px, 8vh, 88px) 32px 44px;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  color: var(--color-yanxu-text);
}
.content-wrap.work-start { justify-content: safe center; padding-block: 44px; }
.work-start .securities-brand { padding-top: 0; }
.securities-brand { flex: none; padding: 17px 0 46px; text-align: center; }
.securities-start .empty-composer { width: 100%; padding: 0; }
.securities-start .empty-composer:not(.expanded) :deep(.ph) { min-height: 62px; font-size: 15px; line-height: 1.8; color: var(--color-yanxu-text); }
.securities-context, .context-actions { display: flex; align-items: center; justify-content: center; gap: 14px; padding: 4px 14px; color: var(--color-yanxu-muted); font-size: 12px; }
.chat-context { width: 100%; min-height: 36px; border: 0; border-radius: 0 0 10px 10px; background: var(--color-yanxu-surface); cursor: pointer; }
.securities-context > svg { width: 16px; height: 16px; }
.context-actions button { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 6px 8px; border-radius: 10px; cursor: pointer; }
.securities-context:hover, .context-actions button:hover { color: var(--color-yanxu-accent); }
.chat-suggestions { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 32px; }
.chat-suggestions button { display: flex; flex-direction: column; gap: 4px; padding: 15px 16px; border: 1px solid var(--color-yanxu-line); border-radius: 10px; background: #fff; color: var(--color-yanxu-text); text-align: left; cursor: pointer; font: inherit; }
.chat-suggestions button:hover { background: var(--color-yanxu-surface); }
.chat-suggestions b { font-size: 14px; font-weight: 500; }
.chat-suggestions small { font-size: 12px; color: var(--color-yanxu-muted); }
.securities-start {
  container-type: inline-size;
  --color-accent: var(--color-yanxu-accent);
  --color-text-faint: var(--color-yanxu-faint);
  --color-text-secondary: var(--color-yanxu-muted);
  --color-text: var(--color-yanxu-text);
}
.securities-composer :deep(.model-pill.login-pill .mp-name) { color: var(--color-yanxu-accent); }
.securities-composer :deep(.composer-placeholder-overlay) { color: var(--color-yanxu-faint); }
.securities-composer :deep(.composer-card .perm-pill) { color: var(--color-yanxu-muted); }
.securities-composer :deep(.composer-card .perm-pill:hover) { color: var(--color-yanxu-accent); }
.securities-composer :deep(.composer-card .perm-pill-label) { font-size: 12px; }
.securities-composer :deep(.perm-pill), .securities-composer :deep(.model-pill) { background: transparent; color: var(--color-yanxu-muted); font-size: 12px; border-radius: 6px; }
.securities-composer :deep(.perm-pill:hover), .securities-composer :deep(.model-pill:hover), .securities-composer :deep(.composer-attach:hover) { background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); }
.workspace-picker { display: flex; align-items: center; gap: 8px; width: 100%; padding-top: 18px; font-size: 13px; color: var(--color-yanxu-muted); }
.workspace-select-wrap { position: relative; min-width: 210px; max-width: 330px; color: var(--color-yanxu-accent); }
.workspace-select-wrap .ws-anchor { width: 100%; }
.workspace-select-wrap .ws-chip { width: 100%; min-height: 36px; box-sizing: border-box; padding: 6px 12px; gap: 6px; border: 1px solid var(--color-yanxu-line); border-radius: 10px; font: inherit; font-weight: 500; color: inherit; background: var(--color-yanxu-surface); cursor: pointer; }
.workspace-select-wrap .ws-chip :deep(.kw-icon) { width: 17px; height: 17px; }
.workspace-select-wrap .chip-trigger-chev { margin-left: auto; }
.workspace-picker .securities-context { min-height: 36px; padding: 4px 8px; border: 0; border-radius: 10px; color: var(--color-yanxu-faint); background: transparent; cursor: pointer; }
.workspace-picker .securities-context:hover { color: var(--color-yanxu-accent); }
.mode-switch { display: flex; padding: 4px; gap: 4px; background: var(--color-yanxu-surface); border-radius: 14px; }
.mode-switch button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 6px 10px; background: transparent; border: 0; border-radius: 10px; font-size: 13px; color: var(--color-yanxu-muted); cursor: pointer; }
.mode-switch button[aria-pressed='true'] { background: white; color: var(--color-yanxu-accent); font-weight: 600; }
.context-actions button { background: transparent; border: 0; color: var(--color-yanxu-muted); font-size: 13px; }
@container (max-width: 580px) {
  .workspace-picker { flex-wrap: wrap; }
  .workspace-select-wrap { min-width: 0; max-width: calc(100% - 56px); }
  .securities-start :deep(.perm-pill-label) { display: none; }
}
.securities-context-details { display: grid; gap: 20px; color: var(--color-yanxu-text); }
.workbench-conversation { --read-max: 780px; }
.workbench-conversation .panes:has(.workbench-start) { scrollbar-gutter: auto; }
.workbench-conversation .content-wrap:not(.workbench-start) { max-width: 780px; }
.workbench-conversation :deep(.chat-dock.align-center) { --dock-inline-left: var(--transcript-gutter); --dock-inline-right: var(--transcript-gutter); }
.workbench-conversation :deep(.chat) { --chat-turn-gap: 28px; --chat-assistant-gap: 28px; padding: 30px 0 36px; }
.workbench-conversation :deep(.u-bub) { max-width: 88%; padding: 12px 17px; border-radius: 12px 12px 3px 12px; background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-text); font-size: 15px; line-height: 1.8; }
.workbench-conversation :deep(.a-msg .msg) { font-size: 15px; font-weight: 400; line-height: 1.9; }
.workbench-conversation :deep(.chat-dock .composer) { padding-bottom: 0; }
.workbench-composer-footer { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; min-height: 44px; margin: 0 var(--dock-inline-right, 16px) 14px var(--dock-inline-left, 16px); padding: 4px 14px; border-radius: 0 0 10px 10px; background: var(--color-yanxu-panel); color: var(--color-yanxu-faint); font-size: 12px; }
.workbench-composer-footer button { display: inline-flex; align-items: center; gap: 6px; border: 0; padding: 7px 0; background: transparent; color: inherit; font: inherit; white-space: nowrap; cursor: pointer; }
.workbench-composer-footer button:hover { color: var(--color-yanxu-accent); }
.workbench-composer-footer button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.workbench-composer-footer span { margin-left: auto; text-align: right; }
:global(html[data-color-scheme='dark'] .workbench-composer-footer) { background: var(--color-yanxu-panel-raised-dark); color: var(--color-yanxu-secondary-dark); }
:global(html[data-color-scheme='dark'] .workbench-composer-footer button:hover) { color: var(--color-yanxu-icon-dark); }
@media (prefers-color-scheme: dark) { :global(html[data-color-scheme='system'] .workbench-composer-footer) { background: var(--color-yanxu-panel-raised-dark); color: var(--color-yanxu-secondary-dark); } :global(html[data-color-scheme='system'] .workbench-composer-footer button:hover) { color: var(--color-yanxu-icon-dark); } }
.workbench-session-context { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 9px 12px; margin-bottom: 18px; border-radius: 6px; background: var(--color-yanxu-surface); color: var(--color-yanxu-muted); font-size: 12px; line-height: 1.7; }
.workbench-thread-origin { padding-bottom: 22px; margin-bottom: 28px; border-bottom: 1px solid var(--color-yanxu-line); color: var(--color-yanxu-faint); font-size: 12px; }
.workbench-thread-origin h2 { margin: 8px 0 0; color: var(--color-yanxu-text); font-size: 26px; font-weight: 500; line-height: 1.6; overflow-wrap: anywhere; }
:global(html[data-color-scheme='dark'] .workbench-thread-origin) { color: var(--color-yanxu-secondary-dark); border-color: var(--color-yanxu-border-dark); }
:global(html[data-color-scheme='dark'] .workbench-thread-origin h2) { color: var(--color-yanxu-divider); }
@media (prefers-color-scheme: dark) { :global(html[data-color-scheme='system'] .workbench-thread-origin) { color: var(--color-yanxu-secondary-dark); border-color: var(--color-yanxu-border-dark); } :global(html[data-color-scheme='system'] .workbench-thread-origin h2) { color: var(--color-yanxu-divider); } }
.workbench-session-context button { margin-left: auto; border: 0; padding: 2px 0; background: transparent; color: var(--color-yanxu-accent); font: inherit; cursor: pointer; }
:global(html[data-color-scheme='dark'] .workbench-session-context) { background: var(--color-yanxu-panel-raised-dark); color: var(--color-yanxu-secondary-dark); }
:global(html[data-color-scheme='dark'] .workbench-session-context button) { color: var(--color-yanxu-icon-dark); }
@media (prefers-color-scheme: dark) { :global(html[data-color-scheme='system'] .workbench-session-context) { background: var(--color-yanxu-panel-raised-dark); color: var(--color-yanxu-secondary-dark); } :global(html[data-color-scheme='system'] .workbench-session-context button) { color: var(--color-yanxu-icon-dark); } }
.workbench-assistant-name { display: flex; align-items: center; gap: 9px; margin-bottom: 14px; color: var(--color-yanxu-text); font-size: 13px; font-weight: 500; }
.workbench-assistant-name svg { width: 18px; height: 18px; fill: none; stroke: var(--color-yanxu-accent); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; flex: none; }
:global(html[data-color-scheme='dark'] .workbench-assistant-name) { color: var(--color-yanxu-divider); }
@media (prefers-color-scheme: dark) { :global(html[data-color-scheme='system'] .workbench-assistant-name) { color: var(--color-yanxu-divider); } }
:global(html[data-color-scheme='dark'] .workbench-conversation .u-bub) { background: var(--color-yanxu-selection-dark); color: var(--color-yanxu-divider); }
@media (prefers-color-scheme: dark) {
  :global(html[data-color-scheme='system'] .workbench-conversation .u-bub) { background: var(--color-yanxu-selection-dark); color: var(--color-yanxu-divider); }
}
@media (max-width: 700px) {
  .workbench-conversation :deep(.chat) { padding-right: 20px; padding-left: 20px; }
}
.workbench-conversation :deep(.composer-card) { border-color: var(--color-yanxu-line-strong); border-radius: 14px; box-shadow: none; }
.workbench-conversation :deep(.send:not(:disabled)) { background: var(--color-yanxu-accent); color: #fff; border-radius: 8px; }
:global(html[data-color-scheme='dark'] .workbench-conversation .composer-card) { border-color: var(--color-yanxu-border-dark); }
.workbench-start { max-width: 864px; min-height: 100%; padding: 0 32px 30px; }
.workbench-start .securities-brand { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 110px; margin-bottom: 32px; padding: 0; }
.workbench-start .empty-composer { width: min(800px, 100%); padding: 0; }
.workbench-start .empty-composer :deep(.composer-card) { min-height: 152px; }
.workbench-start .securities-brand h1 { display: flex; justify-content: center; align-items: center; gap: 14px; color: var(--color-yanxu-text); font-size: 32px; line-height: 1.4; letter-spacing: .5px; }
.workbench-start .securities-brand h1::before { content: ''; width: 5px; height: 29px; border-radius: 1px; background: var(--color-yanxu-brand); flex: none; }
.workbench-start .securities-brand p { margin-top: 12px; color: var(--color-yanxu-muted); font-size: 14px; letter-spacing: 1px; }
.workbench-start .empty-composer :deep(.composer-card) { border-color: var(--color-yanxu-line-strong); border-radius: 14px; box-shadow: none; }
.workbench-start .empty-composer :deep(.send) { background: var(--color-yanxu-accent); border-radius: 8px; }
:global(html[data-color-scheme='dark'] .workbench-start .securities-brand h1) { color: var(--color-yanxu-divider); }
:global(html[data-color-scheme='dark'] .workbench-start .securities-brand p) { color: var(--color-yanxu-caption-dark); }
:global(html[data-color-scheme='dark'] .workbench-start .empty-composer .composer-card) { border-color: var(--color-yanxu-border-dark); }
.workbench-home-picker { display: flex; align-items: center; gap: 12px; width: min(800px, 100%); padding: 18px 0 0; font-size: 13px; color: var(--color-text-muted); }
.workbench-select-wrap { display: flex; position: relative; align-items: center; flex: 0 1 210px; min-width: 0; max-width: 330px; border: 1px solid var(--color-yanxu-line); border-radius: 8px; background: var(--color-yanxu-surface); color: var(--color-yanxu-accent); }
.workbench-select-wrap select { appearance: none; width: 100%; min-width: 0; min-height: 40px; padding: 10px 35px 10px 36px; overflow: hidden; border: 0; background: transparent; color: inherit; font: inherit; font-size: 13px; text-overflow: ellipsis; cursor: pointer; }
.workbench-select-wrap svg { position: absolute; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.workbench-select-icon { left: 12px; }
.workbench-select-arrow { right: 12px; }
:global(html[data-color-scheme='dark'] .workbench-select-wrap) { border-color: var(--color-yanxu-border-dark); background: var(--color-yanxu-card-dark); color: var(--color-yanxu-icon-dark); }
@media (prefers-color-scheme: dark) { :global(html[data-color-scheme='system'] .workbench-select-wrap) { border-color: var(--color-yanxu-border-dark); background: var(--color-yanxu-card-dark); color: var(--color-yanxu-icon-dark); } }
@container (max-width: 500px) { .workbench-home-picker { flex-wrap: wrap; gap: 8px; } .workbench-select-wrap { flex: 1; max-width: none; } }
.workbench-home-recommendations { --workbench-card-ink: var(--color-yanxu-text); --workbench-card-secondary: var(--color-yanxu-muted); --workbench-card-tertiary: var(--color-yanxu-faint); width: min(800px, 100%); margin-top: 36px; }
.workbench-home-heading { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; margin-bottom: 14px; font-size: 14px; }
.workbench-home-heading span { color: var(--workbench-card-tertiary); font-size: 12px; }
.workbench-home-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.workbench-home-card { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 78px; padding: 14px; text-align: left; border: 1px solid var(--color-yanxu-line); border-radius: 10px; background: var(--color-bg); color: var(--workbench-card-ink); cursor: pointer; }
.workbench-home-card:hover { background: var(--color-hover); }
.workbench-home-icon { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); }
.workbench-home-icon :deep(.kw-icon), .workbench-home-icon svg { width: 20px; height: 20px; }
.workbench-home-icon svg { fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.workbench-home-arrow { flex: none; width: 16px; height: 16px; fill: none; stroke: var(--workbench-card-tertiary); stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
:global(html[data-color-scheme='dark'] .workbench-home-recommendations) { --workbench-card-ink: var(--color-yanxu-divider); --workbench-card-secondary: var(--color-yanxu-secondary-dark); --workbench-card-tertiary: var(--color-yanxu-caption-dark); }
:global(html[data-color-scheme='dark'] .workbench-home-card) { border-color: var(--color-yanxu-border-dark); }
:global(html[data-color-scheme='dark'] .workbench-home-icon) { background: var(--color-yanxu-icon-bg-dark); color: var(--color-yanxu-icon-dark); }
.workbench-home-copy { display: grid; flex: 1; min-width: 0; gap: 5px; }
.workbench-home-copy strong { font-size: 14px; font-weight: 500; }
.workbench-home-copy small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--workbench-card-secondary); font-size: 12px; line-height: 1.6; }
@media (prefers-color-scheme: dark) {
  :global(html[data-color-scheme='system'] .workbench-start .securities-brand h1) { color: var(--color-yanxu-divider); }
  :global(html[data-color-scheme='system'] .workbench-start .securities-brand p) { color: var(--color-yanxu-caption-dark); }
  :global(html[data-color-scheme='system'] .workbench-conversation .composer-card) { border-color: var(--color-yanxu-border-dark); }
  :global(html[data-color-scheme='system'] .workbench-start .empty-composer .composer-card) { border-color: var(--color-yanxu-border-dark); }
  :global(html[data-color-scheme='system'] .workbench-home-recommendations) { --workbench-card-ink: var(--color-yanxu-divider); --workbench-card-secondary: var(--color-yanxu-secondary-dark); --workbench-card-tertiary: var(--color-yanxu-caption-dark); }
  :global(html[data-color-scheme='system'] .workbench-home-card) { border-color: var(--color-yanxu-border-dark); }
  :global(html[data-color-scheme='system'] .workbench-home-icon) { background: var(--color-yanxu-icon-bg-dark); color: var(--color-yanxu-icon-dark); }
}
@media (max-width: 980px) {
  .workbench-home-grid { grid-template-columns: 1fr; }
  .workbench-home-picker { flex-wrap: wrap; }
}
.securities-context-details label { display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: start; gap: 14px; font-size: 12px; line-height: 1.7; }
.securities-context-details label > span { color: var(--color-yanxu-muted); overflow-wrap: anywhere; }
.securities-context-details select { width: 100%; padding: 7px 10px; border: 1px solid var(--color-yanxu-line); border-radius: 6px; background: #fff; color: var(--color-yanxu-text); font: inherit; }
.securities-environment { display: flex; gap: 8px; flex-wrap: wrap; }
.securities-context-confirm { padding: 8px 20px; border: 1px solid var(--color-yanxu-accent); border-radius: 6px; background: var(--color-yanxu-accent); color: #fff; font: inherit; cursor: pointer; }
@media (max-width: 650px) {
  .content-wrap.securities-start { padding: 30px 16px; }
  .chat-suggestions { grid-template-columns: 1fr; }
  .securities-context-details label { grid-template-columns: 60px minmax(0, 1fr); }
}
.empty-tail {
  min-height: 0;
  overflow-y: auto;
  padding-bottom: var(--space-4);
  box-sizing: border-box;
}

.empty-hint {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  padding: 0 16px 16px;
  color: var(--color-text);
  font-family: var(--font-ui);
  user-select: none;
}
.empty-hint-title {
  font-size: calc(var(--text-base) + 16px);
  font-optical-sizing: auto;
  font-weight: 600;
}
.empty-hint-title.is-starting {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: var(--color-text-muted);
  font-weight: 400;
}
.empty-logo {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: clamp(26px, 4vw, 30px);
  font-weight: 600;
}
.empty-composer { padding-top: 0; }
.empty-host-notice {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0 var(--space-3) 4px var(--space-2);
}
.dock-host-notice {
  margin: 0 calc(var(--dock-inline-right, 16px) + var(--space-2)) var(--space-1) calc(var(--dock-inline-left, 16px) + var(--space-4));
}
.empty-composer :deep(.composer-card) { position: relative; z-index: var(--z-sticky); }
.empty-composer:not(.expanded) :deep(.ph) { min-height: 3lh; }
.ws-pill-row {
  box-sizing: border-box;
  display: flex;
  align-items: flex-end;
  gap: var(--space-1);
  height: 36px;
  padding: 0 var(--dock-inline-right, 16px) 0 calc(var(--dock-inline-left, 16px) + var(--space-4));
  font-family: var(--font-ui);
}

.ws-anchor {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
}

.ws-chip > .kw-icon { flex: none; }
.ws-chip-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: var(--weight-option-label);
}

.ws-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-sticky);
}

.ws-panel {
  position: absolute;
  box-sizing: border-box;
  left: 0;
  top: calc(100% + var(--space-1));
  z-index: var(--z-dropdown);
  width: max-content;
  max-width: min(calc(var(--space-8) * 12), calc(100vw - var(--space-8)));
  max-height: calc(var(--space-8) * 10);
  overflow: hidden;
  animation: ws-pop var(--duration-base) var(--ease-out);
}
.ws-panel.ui-menu { min-width: max(calc(var(--space-8) * 8), 100%); }
.ws-panel.up {
  top: auto;
  bottom: calc(100% + var(--space-1));
  animation-name: ws-pop-up;
}
@keyframes ws-pop {
  from { opacity: 0; transform: translateY(calc(-1 * var(--space-1))) scale(0.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes ws-pop-up {
  from { opacity: 0; transform: translateY(var(--space-1)) scale(0.99); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.ws-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ws-empty {
  padding: var(--space-3) var(--space-2);
  color: var(--color-text-faint);
  font-size: var(--text-sm);
  text-align: center;
  user-select: none;
}

</style>
