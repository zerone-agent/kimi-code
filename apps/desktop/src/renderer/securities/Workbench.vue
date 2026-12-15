<script setup lang="ts">
import { workspacesStore } from '@moonshot-ai/app-client/stores';
import type { AppAdvisorTaskTarget, CustomWorkbenchSource, WorkbenchPreset } from '@moonshot-ai/app-core/api';
import { isMacosDesktop } from '@moonshot-ai/app-core/lib';
import { Markdown } from '@moonshot-ai/app-markdown';
import DealMaterials from './DealMaterials.vue';
import { salesSamples } from './dealMaterials';
import CustomWorkbench from './CustomWorkbench.vue';
import CustomWorkbenchPage from './CustomWorkbenchPage.vue';
import { useCustomWorkbench, useSavedWorkbenches } from './useCustomWorkbench';
import AdvisorVisits from './AdvisorVisits.vue';
import AdvisorFollowups from './AdvisorFollowups.vue';
import AdvisorCustomers from './AdvisorCustomers.vue';
import TaskMaterials from './TaskMaterials.vue';
import { checkAmounts, prompts } from './roleTasks';
import ListPager from './ListPager.vue';
import { recommendationSkill, workbenchRecommendations } from './recommendations';
import { createWorkbenchDocx, workbenchDocxFilename } from './word-export';
import { computed, inject, nextTick, onMounted, onUnmounted, ref, useSlots, watch } from 'vue';
import { commonRange, compareMarket, useWorkbenchMarket } from './market';
import { replyDrafts, createRealReplyDraft, formatMaterialQuote, materialProvenanceLabel, materialVersionLabel, type RealReplyCandidate } from './real-session';
import {
  WorkbenchModeKey,
  activeDesk,
  workbenchSessionTitle,
  activeSession,
  createDesk,
  isWorkbenchNameTaken,
  nextWorkbenchName,
  makeId,
  openSession,
  openWorkbenchBuilder,
  newSession,
  roleNames,
  securities,
  storageError,
  selectCustomer,
  type Desk,
  type DemoMode,
  type Draft,
  type Material,
  type QueuedPrompt,
  type Role,
  type Session,
  type Suggestion,
  type Tab,
} from './state';

const props = withDefaults(defineProps<{ showDefaultPreset?: boolean; advisorProjectReady?: boolean; nativePanel?: boolean; externalConversation?: boolean; panelActive?: boolean; finishedReplyId?: string; panelVisible?: boolean; panelReady?: boolean; realMaterials?: Material[]; sentMarket?: Material[]; realReplies?: RealReplyCandidate[]; queuePaused?: boolean; queueStorageFailed?: boolean; reportError?: string; creatingWorkbench?: boolean; createError?: string; realSessionTitle?: string; openSharedRequest?: number }>(), { realMaterials: () => [], sentMarket: () => [], realReplies: () => [], queuePaused: false, queueStorageFailed: false, reportError: '', creatingWorkbench: false, createError: '', realSessionTitle: '', openSharedRequest: 0 });
const emit = defineEmits<{ prepareCase: [task: keyof typeof prompts, materials: Material[]]; marketBrief: [materials: Material[]]; togglePanel: []; showPanel: [open: boolean]; removeMaterial: [material: Material]; taskPrompt: [prompt: string, sessionId: string, target?: AppAdvisorTaskTarget]; selectMaterial: [material: Material, complete: (success: boolean) => void]; resumeQueue: []; viewRealOrigin: [payload: { sessionId: string; turnId: string }]; cancelRealOrigin: []; createWorkbench: [role: Role, name: string, blank?: boolean, customize?: boolean, source?: CustomWorkbenchSource]; bindLegacyWorkbench: []; renameSession: [session: Session, title: string] }>();
const slots = useSlots();
const desk = computed(activeDesk);
const session = computed(activeSession);
const roleChoice = ref<Role | null>(null);
const blankPreset = ref(false);
const customizationBase = ref<{ title: string; source?: CustomWorkbenchSource }>();
const workspaces = workspacesStore();
function isProjectWorkbench(item: Desk): boolean {
  if (!item.workspaceId || item.archived) return false;
  return item.advisorProjectReady === true ||
    workspaces.workspaces.some(workspace => workspace.id === item.workspaceId && workspace.securitiesWorkbenchRole === item.role);
}
const { cards: savedWorkbenches, failed: failedWorkbenches, reload: reloadWorkbenches } = useSavedWorkbenches(() => securities.desks.flatMap(item => isProjectWorkbench(item) && item.workspaceId ? [item.workspaceId] : []), () => securities.selecting && props.nativePanel === true);
const currentPreset = computed<WorkbenchPreset>(() => desk.value?.blank ? 'default' : desk.value?.role ?? 'default');
watch(() => securities.selecting, (selecting) => { if (!selecting) modal.value = null; });
const deskName = ref('');
const deskNameInput = ref<HTMLInputElement | null>(null);
const roleDetails: Record<Role, { symbol: string; description: string }> = {
  research: { symbol: '研', description: '准备投研晨会，跟踪十家公司情报，并检查研究报告。' },
  advisor: { symbol: '财', description: '先看该回访的客户，再用清楚的语言解释账户变化。' },
  banking: { symbol: '项', description: '检查项目资料缺件，核对多份文件中的数字与出处。' },
  sales: { symbol: '销', description: '核对研报与客户分发范围，整理路演资料。' },
};
const presetCards: { role: Role; blank: boolean; name: string; domain: string; capabilities: string; footer: string; icon: string[] }[] = [
  { role: 'research', blank: true, name: '默认工作台', domain: '通用办公', capabilities: '通用对话 · 资料整理 · 文档撰写', footer: '按需添加资料和工具', icon: ['M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2'] },
  { role: 'research', blank: false, name: '证券分析师', domain: '市场与公司', capabilities: '投研晨会 · 行业情报 · 报告检查', footer: '行业情报与报告检查清单', icon: ['M4 19l16 0', 'M4 15l4 -6l4 2l4 -5l4 4'] },
  { role: 'advisor', blank: false, name: '投资顾问', domain: '客户与账户', capabilities: '客户回访 · 沟通待办 · 账户解释', footer: '客户回访与账户说明', icon: ['M5 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2', 'M16 3.13a4 4 0 0 1 0 7.75', 'M21 21v-2a4 4 0 0 0 -3 -3.85'] },
  { role: 'banking', blank: false, name: '投行项目人员', domain: '资料与核验', capabilities: '演示文件夹 · 缺件检查 · 跨文件核对', footer: '资料检查与数据核对', icon: ['M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8', 'M14 19l2 2l4 -4', 'M9 8h4', 'M9 12h2'] },
  { role: 'sales', blank: false, name: '机构销售', domain: '研究与路演', capabilities: '已发布研报 · 分发范围 · 路演准备', footer: '路演资料清单', icon: ['M3 21l18 0', 'M9 8l1 0', 'M9 12l1 0', 'M9 16l1 0', 'M14 8l1 0', 'M14 12l1 0', 'M14 16l1 0', 'M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16'] },
];
const visiblePresetCards = computed(() => presetCards.filter(card => props.showDefaultPreset || !card.blank));
const modal = ref<
  | 'create'
  | 'workbench-hub'
  | 'settings'
  | 'rename-session'
  | 'materials'
  | 'skills'
  | 'conflict'
  | 'suggestion-conflict'
  | 'paste-report'
  | null
>(null);
const modalDialog = ref<HTMLElement | null>(null);
let materialsTrigger: HTMLElement | null = null;
watch(modal, (value) => {
  if (value !== 'materials') return;
  materialsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  void nextTick(() => modalDialog.value?.querySelector<HTMLButtonElement>('button')?.focus());
});
function closeMaterials(): void {
  modal.value = null;
  void nextTick(() => { if (materialsTrigger?.isConnected) materialsTrigger.focus(); });
}
const search = ref('');
const reportText = ref('');
const selectedStock = ref('贵州茅台');
const period = ref('60D');
const selectedDate = ref('');
const compare = ref(false);
const compareFirst = ref('宁德时代');
const compareSecond = ref('贵州茅台');
const compareThird = ref('');
const compareStart = ref('2026-11-12');
const compareEnd = ref('2026-12-09');
const selectedAnnouncement = ref('');
const linkedAnnouncement = ref<Material | null>(null);
const sourceDetail = ref<Material | null>(null);
const sourceDialog = ref<HTMLElement | null>(null);
let sourceTrigger: HTMLElement | null = null;
watch(sourceDetail, (detail) => {
  previewSource.value = true;
  if (detail) void nextTick(() => sourceDialog.value?.querySelector<HTMLButtonElement>('button')?.focus());
});
const returnTo = ref<Tab>('industry');
const standaloneHidden = ref(false);
const panelHidden = computed({
  get: () => props.nativePanel ? !props.panelVisible : standaloneHidden.value,
  set: (hidden: boolean) => {
    if (props.nativePanel) emit('showPanel', !hidden);
    else standaloneHidden.value = hidden;
  },
});
function togglePanel(): void {
  if (props.nativePanel) emit('togglePanel');
  else panelHidden.value = !panelHidden.value;
}
watch(() => props.panelVisible, (visible) => {
  if (props.panelReady && window.innerWidth > 980) standaloneHidden.value = !visible;
});
let lastViewportWidth = window.innerWidth;
function protectConversationOnResize(): void {
  const width = window.innerWidth;
  if (width <= 980 && width < lastViewportWidth) panelHidden.value = true;
  lastViewportWidth = width;
}
onMounted(() => {
  if (props.nativePanel) return;
  if (slots.conversation && window.innerWidth <= 980) panelHidden.value = true;
  window.addEventListener('resize', protectConversationOnResize);
});
onUnmounted(() => window.removeEventListener('resize', protectConversationOnResize));
const showClients = ref(false);
const artifactSearch = ref('');
const editingTarget = ref<Draft | Session>();
const livePreview = ref(true);
const draftPreview = ref<HTMLElement | null>(null);
const previewSource = ref(true);
let editScroll = 0;
const editor = ref<HTMLTextAreaElement | null>(null);
const panelBody = ref<HTMLElement | null>(null);
const announcementScroll = ref(0);
const composer = ref<HTMLTextAreaElement | null>(null);
const savedPosition = ref(0);
const hasSelection = ref(false);
const demoTimers = new Map<string, number>();
const tempName = ref('');
const tempSessionName = ref('');
const tempHeatmap = ref(true);
const tempDefault = ref(false);
const conflictingVersion = ref<Material | null>(null);
const conflictingSuggestion = ref<Suggestion | null>(null);
const originReturn = ref<{
  sessionId: string;
  draftId?: string;
  source: Material | null;
  position: number;
  editing: boolean;
} | null>(null);
function saveView(current: Session): void {
  current.view = {
    source: sourceDetail.value,
    returnTab: returnTo.value,
    announcement: selectedAnnouncement.value,
    announcementSource: linkedAnnouncement.value,
    panelHidden: standaloneHidden.value,
    stock: selectedStock.value,
    date: selectedDate.value,
    period: period.value,
    compare: compare.value,
    compareFirst: compareFirst.value,
    compareSecond: compareSecond.value,
    compareThird: compareThird.value,
    compareStart: compareStart.value,
    compareEnd: compareEnd.value,
    position: savedPosition.value,
    announcementScroll: announcementScroll.value,
    artifactSearch: artifactSearch.value,
  };
}
watch(
  () => session.value?.id,
  (next, previous) => {
    const old = securities.desks
      .flatMap((item) => item.sessions)
      .find((item) => item.id === previous);
    if (old) saveView(old);
    const saved = next ? session.value?.view : undefined;
    sourceDetail.value = saved?.source ?? null;
    returnTo.value = saved?.returnTab ?? 'industry';
    selectedAnnouncement.value = saved?.announcement ?? '';
    linkedAnnouncement.value = saved?.announcementSource ?? null;
    standaloneHidden.value = saved?.panelHidden ?? false;
    selectedStock.value = saved?.stock ?? '贵州茅台';
    selectedDate.value = saved?.date ?? '';
    period.value = saved?.period ?? '60D';
    compare.value = saved?.compare ?? false;
    compareFirst.value = saved?.compareFirst ?? '宁德时代';
    compareSecond.value = saved?.compareSecond ?? '贵州茅台';
    compareThird.value = saved?.compareThird ?? '';
    compareStart.value = saved?.compareStart ?? (props.nativePanel ? '' : '2026-11-12');
    compareEnd.value = saved?.compareEnd ?? (props.nativePanel ? '' : '2026-12-09');
    savedPosition.value = saved?.position ?? 0;
    announcementScroll.value = saved?.announcementScroll ?? 0;
    artifactSearch.value = saved?.artifactSearch ?? '';
    showClients.value = false;
    if (saved?.source)
      void nextTick(() => {
        if (panelBody.value) panelBody.value.scrollTop = saved.announcementScroll;
      });
  },
  { immediate: true }
);
watch(
  [
    sourceDetail,
    returnTo,
    selectedAnnouncement,
    linkedAnnouncement,
    standaloneHidden,
    selectedStock,
    selectedDate,
    period,
    compare,
    compareFirst,
    compareSecond,
    compareThird,
    compareStart,
    compareEnd,
    savedPosition,
    announcementScroll,
    artifactSearch,
  ],
  () => {
    if (session.value) saveView(session.value);
  },
  { deep: true }
);

const { stocks, demo, busy, refresh, issue } = useWorkbenchMarket(
  () => session.value?.tab === 'market' && props.panelVisible !== false,
  props.nativePanel,
  () => [selectedStock.value, compareFirst.value, compareSecond.value, compareThird.value],
);
const watchedStocks = computed(() => stocks.value.slice(0, 3));
const marketCodes = computed(() => Object.fromEntries(stocks.value.map(item => [item.code, item.code + (item.code.startsWith('6') ? '.SH' : '.SZ')])));
const stockTabs = computed(() => stocks.value.filter((item, index) => index < 3 || item.name === selectedStock.value));
const customers = [
  {
    name: '王女士',
    due: '逾期',
    reason: '上周约定回访账户变化',
    last: '关注新能源持仓波动，希望了解资金变化。',
    todo: '核对账户变动并准备回访提纲。',
  },
  {
    name: '李先生',
    due: '今日',
    reason: '定期回顾近期账户表现',
    last: '希望了解本期资产变化。',
    todo: '准备账户解释和后续沟通。',
  },
];
const announcements: Material[] = [
  {
    id: 'announcement-1',
    provenance: 'demo',
    name: '宁德时代关于签订重大合同的公告',
    version: 'v1 · 2026-12-10',
    kind: '公告',
    security: '宁德时代',
    content:
      '合同概况：公司与合作方签订合同，合同金额为 8.00 亿元，履约期为 2027—2029 年。此为演示公告。',
  },
  {
    id: 'announcement-2',
    provenance: 'demo',
    name: '贵州茅台经营情况公告',
    version: 'v1 · 2026-12-10',
    kind: '公告',
    security: '贵州茅台',
    content: '公司披露近期经营情况。此公告为演示材料，供工作台交互使用。',
  },
  {
    id: 'report-v2',
    provenance: 'demo',
    name: '新能源行业研究报告样稿',
    version: 'v2',
    kind: '文件',
    content: ['研究报告演示样稿：虚构内容，仅供核查练习。', '第 2 页第 1 段：比亚迪 2026 年上半年净利润为 2.40 亿元，上年同期为 2.00 亿元，同比增长 25.0%。', '第 3 页第 2 段：宁德时代于 2026 年 12 月 9 日披露 8.00 亿元合同。', '第 4 页第 1 段：亿纬锂能扩建项目投产后将显著提升市场份额。[缺少引用]'].join('\n'),
  },
  {
    id: 'meeting',
    provenance: 'demo',
    name: '行业晨会纪要',
    version: 'v1',
    kind: '纪要',
    content: '会议纪要示例：跟踪新能源行业公告及重点公司动态。',
  },
];
const companyDetails = [
  ['比亚迪', '经营数据更新', '利润变化', '本地构造的虚构样例：2026 年上半年净利润为 2.40 亿元，上年同期为 2.00 亿元，同比增长 20.0%。该数据不代表公司实际披露。'],
  ['宁德时代', '重大合同公告', '重大合同'],
  ['亿纬锂能', '产线扩建公告', '扩建计划', '本地构造的虚构样例：拟建设新产线，计划投资金额为 30.00 亿元；本样例未列明最终资金构成，也未给出投产后的市场份额预测。该数据不代表公司实际披露。'],
  ['国轩高科', '例行事项记录', '已核对样例'],
  ['欣旺达', '例行事项记录', '已核对样例'],
  ['赣锋锂业', '例行事项记录', '已核对样例'],
  ['天齐锂业', '例行事项记录', '已核对样例'],
  ['华友钴业', '例行事项记录', '已核对样例'],
  ['恩捷股份', '例行事项记录', '已核对样例'],
  ['星源材质', '例行事项记录', '已核对样例'],
];
const industryItems: Material[] = companyDetails.map(([name = '', title = '', status = '', sample = '']) => {
  const known = announcements.find((item) => item.security === name);
  return (
    known ?? {
      id: `industry-${name}${sample ? '-v2' : ''}`,
      provenance: 'demo',
      name: `${name} ${title}`,
      version: `${sample ? 'v2' : 'v1'} · 2026-12-10 · ${status}`,
      kind: '公告',
      security: name,
      content: sample || `${name}的${title}。本条为本地构造的虚构演示资料，供页面操作使用。`,
    }
  );
});
const allMaterials = [...announcements, ...industryItems];
const stock = computed(() => stocks.value.find(item => item.name === selectedStock.value) ?? {
  name: selectedStock.value, code: '—', price: '—', change: '—', time: '', source: '', fetched: '', bars: [],
});
const records = computed(() => stock.value.bars.slice(period.value === '20D' ? -20 : -60));
const selectedRecord = computed(
  () => records.value.find((item) => item.date === selectedDate.value) ?? records.value.at(-1)
);
const priceRange = computed(() => {
  if (!records.value.length) return { low: 0, high: 1 };
  const minimum = Math.min(...records.value.map((item) => item.low));
  const maximum = Math.max(...records.value.map((item) => item.high));
  const padding = (maximum - minimum) * 0.12 || 1;
  return { low: minimum - padding, high: maximum + padding };
});
const movingAveragePoints = computed(() => {
  const span = priceRange.value.high - priceRange.value.low || 1;
  return records.value.map((_, index, values) => {
    const sample = values.slice(Math.max(0, index - 4), index + 1);
    const average = sample.reduce((sum, point) => sum + point.close, 0) / sample.length;
    return `${100 * (index + 0.5) / values.length},${100 * (priceRange.value.high - average) / span}`;
  }).join(' ');
});
function candleStyle(high: number, low: number): { top: string; height: string } {
  const span = priceRange.value.high - priceRange.value.low || 1;
  return {
    top: `${(100 * (priceRange.value.high - high)) / span}%`,
    height: `${Math.max(0, (100 * (high - low)) / span)}%`,
  };
}
const selectedStocks = computed(() => [compareFirst.value, compareSecond.value, compareThird.value]
  .filter(Boolean).map(name => stocks.value.find(item => item.name === name)).filter(item => item !== undefined));
function recentRange(): void {
  const { start, end } = commonRange(selectedStocks.value);
  compareStart.value = start;
  compareEnd.value = end;
}
watch([demo, busy], ([, loading], [previous]) => {
  if (previous !== demo.value) selectedDate.value = '';
  if (!loading && (previous !== demo.value || !compareStart.value || !compareEnd.value)) recentRange();
});
function toggleCompare(): void {
  if (!compare.value && (!compareStart.value || !compareEnd.value)) recentRange();
  compare.value = !compare.value;
  if (compare.value) void nextTick(() => panelBody.value?.querySelector('.brief-action')?.scrollIntoView?.({ block: 'nearest' }));
}
const comparison = computed(() => compareMarket(selectedStocks.value, compareStart.value, compareEnd.value));
const evidenceMaterials = computed(() => slots.conversation ? props.realMaterials : session.value?.materials ?? []);
const sharedArtifactCount = computed(() => sharedGroups.value.length);
const localArtifactCount = computed(() => session.value?.drafts.length ?? 0);
function tabCount(tab: Tab): number {
  if (tab === 'evidence') return evidenceMaterials.value.length + props.sentMarket.length;
  if (tab === 'artifacts') return localArtifactCount.value + sharedArtifactCount.value;
  return 0;
}
function tabCountDescription(tab: Tab): string | undefined {
  if (tab === 'evidence') return '待发送 ' + evidenceMaterials.value.length + ' 项资料，已发送 ' + props.sentMarket.length + ' 项资料';
  if (tab === 'artifacts') return `本会话草稿 ${localArtifactCount.value} 项，工作台共享稿件 ${sharedArtifactCount.value} 项`;
  return undefined;
}
const customer = computed(() => customers.find((item) => item.name === session.value?.customer));
const previewCustomer = computed(() => customer.value ?? customers[0]);
const sidebarModeSwitch = inject(WorkbenchModeKey, null);
const building = computed(() => securities.builder === true && !securities.selecting && props.nativePanel === true);
const customization = useCustomWorkbench({
  get workspaceId() { return desk.value && isProjectWorkbench(desk.value) ? desk.value.workspaceId ?? '' : ''; },
  get ready() { return props.panelReady === true && !securities.selecting; },
  get building() { return building.value; },
  get preset() { return currentPreset.value; },
  get sessionId() { return session.value?.kimiSessionId; },
  get refreshKey() { return props.finishedReplyId; },
  get source() { return desk.value?.customWorkbenchSource; },
});
const layout = computed(() => {
  const definition = customization.revision.value?.definition;
  if (!definition) return undefined;
  return definition.tabs ?? [{ id: 'overview', label: definition.title, web: definition.web }];
});
const selectedPage = computed(() => layout.value?.find(page => `custom:${page.id}` === session.value?.tab && page.web !== undefined));
const generatedPage = computed(() => selectedPage.value?.web === undefined ? undefined : { ...selectedPage.value, web: selectedPage.value.web });
const nativeTabs = computed<{ id: Tab; label: string }[]>(() => [
  ...(props.advisorProjectReady ? [{ id: 'followups' as const, label: '回访' }] : []),
  ...(desk.value?.role === 'research'
    ? [{ id: 'industry' as const, label: '行业情报' }]
    : desk.value?.role === 'advisor' ? [{ id: 'customers' as const, label: props.advisorProjectReady ? '客户资料' : '客户' }]
    : desk.value?.role === 'banking' ? [{ id: 'project' as const, label: '项目资料' }]
    : desk.value?.role === 'sales' ? [{ id: 'reports' as const, label: '研报' }] : []),
  ...(desk.value?.role === 'research' ? [{ id: 'market' as const, label: '行情' }] : []),
  ...(props.advisorProjectReady ? [{ id: 'advisor-todos' as const, label: '待办' }] : [{ id: 'shared' as const, label: '共享' }]),
  { id: 'evidence', label: '证据' },
  { id: 'artifacts', label: '产物' },
]);
const tabs = computed<{ id: Tab; label: string }[]>(() => {
  if (!layout.value) return nativeTabs.value;
  return layout.value.map(page => ({
    id: page.web === undefined ? page.id as Tab : `custom:${page.id}`,
    label: page.label,
  }));
});
watch([tabs, session, () => session.value?.tab, () => props.panelReady, customization.available], ([visible, current]) => {
  if (!current || !desk.value || !isProjectWorkbench(desk.value) || !props.panelReady || !customization.available.value || securities.selecting) return;
  const version = customization.revision.value?.revision;
  if (version && current.layoutRevision !== version && visible[0]) {
    current.layoutRevision = version;
    current.tab = visible[0].id;
    return;
  }
  if (visible.some(tab => tab.id === current.tab)) return;
  const replaced = visible.find(tab => tab.id.replace(/^custom:/, '') === current.tab.replace(/^custom:/, ''));
  current.tab = replaced?.id ?? visible[0]?.id ?? 'shared';
});
const actions = computed(() => {
  const role = desk.value?.role;
  if (!role) return [];
  return workbenchRecommendations[role].items;
});
const projectSamples: Material[] = [
  { id: 'project-licence', name: '营业执照', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 1 份，已登记 1 份。' },
  { id: 'project-audit', name: '财务审计报告', version: '2025 年度 · 示例', kind: '文件', provenance: 'demo', content: '演示项目：2025 年度报告已登记 1 份。' },
  { id: 'project-contracts', name: '前十大客户合同', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 10 份，已登记 8 份，还缺合同 09 和合同 10。' },
  { id: 'project-signatures', name: '股东签字文件', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 1 套，当前尚未登记。' },
];
const projectSummaries: Record<string, string> = {
  'project-licence': '应交 1 份 / 已登记 1 份',
  'project-audit': '2025 年度 / 已登记 1 份',
  'project-contracts': '已登记 8 / 10 份',
  'project-signatures': '应交 1 套 / 已登记 0 套',
};
const otherSkills = [
  { title: '资料摘要', detail: '归纳所选材料的要点' },
  { title: '事实核对', detail: '整理需要核实的事实和依据' },
  { title: '文字润色', detail: '调整草稿的表述' },
];
function selectSkill(name: string): void {
  if (session.value && !session.value.skills.includes(name)) session.value.skills.push(name);
  modal.value = null;
}
const filteredMaterials = computed(() => {
  const available = [...announcements, ...(desk.value?.shared.filter(visibleShared) ?? [])];
  return available.filter(
    (item, index) =>
      item.name.includes(search.value) &&
      available.findIndex((entry) => entry.id === item.id) === index
  );
});
const selectedDraft = computed(() =>
  session.value?.drafts.find((item) => item.id === session.value?.activeDraftId)
);
const auditWarnings = computed(() => {
  const sheet = selectedDraft.value?.sources?.find(item => item.id === 'case-account');
  return sheet ? checkAmounts(session.value?.draft ?? '', sheet) : [];
});
function reviewCurrentDraft(): void {
  const current = session.value;
  const draft = selectedDraft.value;
  if (!current?.draft || !draft) return;
  const main: Material = {
    id: 'case-manuscript-' + makeId(), name: '主稿', version: draft.name + ' · ' + new Date().toLocaleString('zh-CN', { hour12: false }),
    content: current.draft, kind: '稿件', provenance: 'user', localDraft: true, quotedDraftId: draft.id,
  };
  emit('prepareCase', 'review', [main, ...(draft.sources ?? []).filter(item => item.name !== '主稿')]);
}
const draftTarget = computed(() => selectedDraft.value ?? session.value);
const previewDraft = computed(() => !editingTarget.value || editingTarget.value !== draftTarget.value);
function savedDraftVersion(draft: Draft): string | undefined {
  if (!draft.draftOrigin || !draft.savedRevision) return undefined;
  return desk.value?.shared.find((item) => item.artifactId === draft.draftOrigin && item.revision === draft.savedRevision)?.version;
}
const draftSaved = computed(() => {
  const current = session.value;
  if (!current?.draftOrigin || !current.draftBase || selectedDraft.value?.savedRevision !== current.draftBase) return false;
  return Boolean(desk.value?.shared.some((item) => item.artifactId === current.draftOrigin && item.revision === current.draftBase && item.content === current.draft));
});
const newerSharedDraft = computed(() => {
  const current = session.value;
  if (!current?.draftOrigin || !current.draftBase) return undefined;
  return desk.value?.shared
    .filter((item) => item.kind === '稿件' && item.artifactId === current.draftOrigin && (item.revision ?? 0) > current.draftBase! && (!item.customer || item.customer === current.customer))
    .toSorted((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0];
});
const editingArtifact = computed(() => {
  const mode = session.value?.artifactMode ?? (props.nativePanel ? 'list' : 'edit');
  return mode === 'edit' && Boolean(selectedDraft.value || session.value?.draft);
});
const replyPicker = ref(false);
const artifactError = ref('');
const buildButton = ref<HTMLButtonElement | null>(null);
const visibleDrafts = computed(() => session.value?.drafts.filter(item => item.name.includes(artifactSearch.value)) ?? []);
const sharedGroups = computed(() => {
  const groups = new Map<string, Material[]>();
  for (const item of desk.value?.shared ?? []) {
    if (item.kind !== '稿件' || !visibleShared(item)) continue;
    const key = item.artifactId ?? item.id;
    const versions = groups.get(key) ?? [];
    versions.push(item);
    groups.set(key, versions);
  }
  return Array.from(groups, ([id, versions]) => ({
    id, versions: versions.toSorted((a, b) => (b.revision ?? 0) - (a.revision ?? 0)),
  }));
});
const pageSize = 5;
function groupPage<A, B>(first: A[], second: B[], requested = 1) {
  const total = first.length + second.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, requested));
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  return {
    pager: { page, pages, total },
    first: first.slice(start, end),
    second: second.slice(Math.max(0, start - first.length), Math.max(0, end - first.length)),
  };
}
const evidencePage = computed(() => groupPage(evidenceMaterials.value, props.sentMarket, session.value?.evidencePage));
const artifactPage = computed(() => {
  const matches = sharedGroups.value.filter(group => group.versions.some(item => item.name.includes(artifactSearch.value)));
  return groupPage(visibleDrafts.value, matches, session.value?.artifactPage);
});
function changePage(key: 'evidencePage' | 'artifactPage', page: number): void {
  if (!session.value) return;
  session.value[key] = page;
  if (panelBody.value) panelBody.value.scrollTop = 0;
}
watch(() => artifactPage.value.pager.pages, pages => {
  const current = session.value;
  if (current && (current.artifactPage ?? 1) > pages) current.artifactPage = pages;
});
watch(() => evidencePage.value.pager.pages, pages => {
  const current = session.value;
  if (current && (current.evidencePage ?? 1) > pages && evidencePage.value.pager.total) current.evidencePage = pages;
});
function alignPreview(): void {
  const field = editor.value;
  const preview = draftPreview.value;
  if (!field || !preview || previewDraft.value || !livePreview.value) return;
  const range = field.scrollHeight - field.clientHeight;
  preview.scrollTop = range > 0 ? field.scrollTop / range * (preview.scrollHeight - preview.clientHeight) : 0;
}
watch([livePreview, previewDraft], () => {
  if (!previewDraft.value && livePreview.value) void nextTick(alignPreview);
});
function togglePreview(): void {
  if (!previewDraft.value) editScroll = panelBody.value?.scrollTop ?? 0;
  editingTarget.value = previewDraft.value ? draftTarget.value : undefined;
  void nextTick(() => {
    if (!previewDraft.value) editor.value?.focus({ preventScroll: true });
    if (panelBody.value) panelBody.value.scrollTop = previewDraft.value ? 0 : editScroll;
  });
}
const completedReplies = computed(() => props.realReplies.filter(reply =>
  reply.sessionId === session.value?.kimiSessionId && reply.text.trim()
));
const replyChoices = computed(() => {
  const current = session.value;
  return current ? completedReplies.value.filter(reply => !replyDrafts(current, reply.turnId).length) : [];
});
watch(() => replyChoices.value.length, count => {
  if (count < 2) replyPicker.value = false;
});

function buildReplyDraft(reply: RealReplyCandidate): void {
  const current = session.value;
  if (!current) return;
  artifactError.value = '';
  try {
    const target = createRealReplyDraft(current, reply);
    if (!target) {
      replyPicker.value = false;
      artifactError.value = '无法打开这份稿件，请检查当前会话后重试。';
      return;
    }
    openDraft(target.id);
  } catch {
    replyPicker.value = false;
    artifactError.value = '建稿失败，原回复仍保留，请重试。';
  }
}
function chooseReply(): void {
  artifactError.value = '';
  if (replyChoices.value.length === 1) buildReplyDraft(replyChoices.value[0]!);
  else replyPicker.value = !replyPicker.value;
}
function closePicker(): void {
  replyPicker.value = false;
  buildButton.value?.focus();
}
function openEvidence(item: Material): void {
  if (!session.value || !visibleShared(item)) return;
  const back = session.value.tab === 'artifacts' ? 'artifacts' : 'evidence';
  const index = props.sentMarket.findIndex(sent => sent.id === item.id && sent.version === item.version && sent.content === item.content);
  if (index >= 0) session.value.evidencePage = Math.floor((index + evidenceMaterials.value.length) / pageSize) + 1;
  session.value.tab = 'evidence';
  showSource(item, back);
}
const advisorResultRequest = ref<{ id: string; sessionId: string }>();
const currentAdvisorResultRequest = computed(() => advisorResultRequest.value?.sessionId === session.value?.id
  ? advisorResultRequest.value : undefined);

function openAdvisorResult(id: string, target: 'followups' | 'artifacts' = 'followups'): void {
  if (!session.value || !props.advisorProjectReady) return;
  session.value.tab = target;
  advisorResultRequest.value = { id, sessionId: session.value.id };
  panelHidden.value = false;
}

const advisorEvidenceRequest = ref<{ messageId: string; text: string; sessionId: string }>();
const currentAdvisorEvidenceRequest = computed(() => advisorEvidenceRequest.value?.sessionId === session.value?.id
  ? advisorEvidenceRequest.value : undefined);

function openAdvisorEvidence(messageId: string, text: string): void {
  if (!session.value || !props.advisorProjectReady) return;
  session.value.tab = 'evidence';
  advisorEvidenceRequest.value = { messageId, text, sessionId: session.value.id };
  panelHidden.value = false;
}

defineExpose({ switchWorkbenchMode, openDraft, openEvidence, openNativeDraftQuote, openAdvisorResult, openAdvisorEvidence });

const artifactView = [session, () => session.value?.tab, editingArtifact, selectedDraft] as const;
watch(artifactView, (_, [old, previous, wasEditing, prior]) => {
  replyPicker.value = false;
  if (old !== session.value || session.value?.tab !== 'artifacts') artifactError.value = '';
  if (old && previous === 'artifacts' && panelBody.value) {
    const field = editor.value;
    if (!wasEditing) old.artifactListScroll = panelBody.value.scrollTop;
    else if (field && prior) prior.editorPosition = {
      start: field.selectionStart, end: field.selectionEnd,
      scroll: field.scrollTop, panel: previewDraft.value ? editScroll : panelBody.value.scrollTop,
    };
  }
});
watch(artifactView, ([current, tab, editing, draft]) => {
  if (tab !== 'artifacts' || !panelBody.value) return;
  const pos = draft?.editorPosition;
  editScroll = pos?.panel ?? 0;
  panelBody.value.scrollTop = editing ? (previewDraft.value ? 0 : editScroll) : current?.artifactListScroll ?? 0;
  hasSelection.value = false;
  if (!editing || !pos) return;
  void nextTick(() => {
    const field = editor.value;
    if (!field || draft !== selectedDraft.value || document.activeElement === field) return;
    field.setSelectionRange(pos.start, pos.end);
    field.scrollTop = pos.scroll;
    recordSelection();
  });
}, { flush: 'post' });

const pendingBusinessPanel = ref(false);
watch([() => props.panelReady, building, pendingBusinessPanel], ([ready, builderOpen, businessOpen]) => {
  if (!ready || (!builderOpen && !businessOpen)) return;
  pendingBusinessPanel.value = false;
  emit('showPanel', true);
}, { flush: 'post' });

function switchWorkbenchMode(edit: boolean): boolean {
  const projectId = desk.value?.workspaceId;
  const current = customization.workbench.value;
  if (!projectId || !current || customization.busy.value || (!edit && !current.active)) return false;
  void openSavedWorkbench(projectId, edit);
  return true;
}

async function openSavedWorkbench(projectId: string, edit = false): Promise<void> {
  const project = securities.desks.find(item => !item.archived && item.workspaceId === projectId);
  const current = securities.selecting
    ? savedWorkbenches.value.find(item => item.projectId === projectId)?.workbench
    : customization.workbench.value;
  if (!project || !current) return;
  modal.value = null;
  const sessions = project.sessions.filter(item => !item.archived && item.kimiSessionId);
  const editor = sessions.find(item => item.kimiSessionId === current.authoring_session_id);
  if (editor) editor.workbenchAuthoring = true;
  const candidates = sessions.filter(item => !item.workbenchAuthoring && !item.customer);
  const business = candidates.find(item => item.runtimeWorkbenchId === current.id) ?? candidates[0];
  if (edit) {
    openWorkbenchBuilder(project, editor ?? business ?? newSession(project));
    return;
  }
  const target = await customization.businessSession(project, business, current);
  if (!target || project.archived || target.archived) return;
  pendingBusinessPanel.value = true;
  openSession(project, target);
}

function chooseRole(role: Role, blank = false, base?: NonNullable<typeof customizationBase.value>): void {
  customizationBase.value = base;
  roleChoice.value = role;
  blankPreset.value = blank;
  deskName.value = nextWorkbenchName(blank ? '默认工作台' : `${roleNames[role]}工作台`);
  modal.value = 'create';
  void nextTick(() => {
    if (base) {
      modalDialog.value?.querySelector<HTMLButtonElement>('footer button')?.focus();
      return;
    }
    deskNameInput.value?.focus();
    deskNameInput.value?.select();
  });
}
function confirmCreate(): void {
  if (!roleChoice.value || props.creatingWorkbench) return;
  const name = deskName.value.trim() || (blankPreset.value ? '默认工作台' : `${roleNames[roleChoice.value]}工作台`);
  if (slots.conversation) {
    emit('createWorkbench', roleChoice.value, name, blankPreset.value, Boolean(customizationBase.value), customizationBase.value?.source);
    return;
  }
  const created = createDesk(roleChoice.value, name);
  if (blankPreset.value) created.blank = true;
  modal.value = null;
  void nextTick(() => composer.value?.focus());
}
function fillPrompt(prompt: string, target?: AppAdvisorTaskTarget): void {
  if (!session.value) return;
  if (slots.conversation) {
    if (target) emit('taskPrompt', prompt, session.value.id, target);
    else emit('taskPrompt', prompt, session.value.id);
    return;
  }
  const current = session.value;
  const item = actions.value.find(action => action.prompt === prompt);
  if (item) {
    const previous = actions.value.find(action => current.input.includes(action.prompt));
    if (previous && previous !== item) {
      current.input = '';
      current.materials = [];
      current.attachments = [];
      current.skills = [];
    }
    const name = recommendationSkill(item).title;
    if (!current.skills.includes(name)) current.skills.push(name);
  }
  if (!current.input.includes(prompt)) current.input = [prompt, current.input].filter(Boolean).join('\n\n');
  void nextTick(() => composer.value?.focus());
}
function setTab(tab: Tab): void {
  if (session.value) session.value.tab = tab;
  sourceDetail.value = null;
  panelHidden.value = false;
}
watch(() => props.openSharedRequest, () => setTab('shared'));
const missingReportMessage = '请选择要检查的报告，可选择资料、上传或粘贴正文。';
function isReportReview(input: string): boolean {
  return /(?:检查|核查|核对).{0,12}(?:报告|研报)|(?:报告|研报).{0,12}(?:检查|核查|核对)/.test(
    input
  );
}
function clearMissingReport(current: Session): void {
  if (current.error !== missingReportMessage) return;
  delete current.error;
  if (current.status === 'failed') current.status = 'idle';
}
function addMaterial(material: Material, onSuccess?: () => void): void {
  if (slots.conversation) {
    emit('selectMaterial', { ...material }, (success) => {
      if (!success) return;
      onSuccess?.();
      modal.value = null;
      sourceDetail.value = null;
    });
    return;
  }
  if (
    !session.value ||
    session.value.materials.some(
      (item) => item.id === material.id && item.version === material.version
    )
  )
    return;
  session.value.materials.push({ ...material });
  onSuccess?.();
  modal.value = null;
  if (material.kind === '文件') clearMissingReport(session.value);
}
function selectMarket(): void {
  const record = selectedRecord.value;
  if (!record) return;
  addMaterial({
    id: 'market-' + stock.value.code + '-' + record.date,
    provenance: demo.value ? 'demo' : 'market',
    name: stock.value.name + ' ' + record.date,
    version: stock.value.source + ' · 不复权' + (demo.value ? '' : ' · ' + stock.value.fetched),
    kind: '行情',
    content: `${stock.value.code} ${record.date} 开 ${record.open} 高 ${record.high} 低 ${record.low} 收 ${record.close} CNY`,
  });
}
function evidenceMarketRecord(material: Material): RegExpMatchArray | null {
  if (material.kind !== '行情') return null;
  return material.content.match(/^(\S+) (\d{4}-\d{2}-\d{2}) 开 \S+ 高 \S+ 低 \S+ 收 (\S+) CNY$/);
}
function evidenceTitle(material: Material): string {
  const date = evidenceMarketRecord(material)?.[2];
  return date && material.name.endsWith(` ${date}`) ? material.name.slice(0, -(date.length + 1)) : material.name;
}
function evidenceDescription(material: Material): string {
  const record = evidenceMarketRecord(material);
  if (!record) return materialVersionLabel(material);
  const code = marketCodes.value[record[1]!] ?? record[1];
  const close = /^\d+(?:\.\d{1,2})?$/.test(record[3]!) ? Number(record[3]).toFixed(2) : record[3];
  const version = materialVersionLabel(material).replace(/^示例行情\s*·\s*/, '');
  return `${code} · ${record[2]}\n收盘 ${close} CNY · ${version}`;
}
function showSource(material: Material, from: Tab): void {
  sourceTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  savedPosition.value = editor.value?.selectionStart ?? 0;
  sourceDetail.value = material;
  returnTo.value = from;
  panelHidden.value = false;
}
function chooseStock(name: string): void {
  if (selectedStock.value !== name) selectedDate.value = '';
  selectedStock.value = name;
}
function openMarketFromSource(): void {
  if (!sourceDetail.value || !session.value) return;
  announcementScroll.value = panelBody.value?.scrollTop ?? 0;
  if (panelBody.value) panelBody.value.scrollTop = 0;
  selectedAnnouncement.value = sourceDetail.value.name;
  linkedAnnouncement.value = { ...sourceDetail.value };
  chooseStock(sourceDetail.value.security ?? sourceDetail.value.name);
  sourceDetail.value = null;
  session.value.tab = 'market';
}
function returnAnnouncement(): void {
  const announcement =
    linkedAnnouncement.value ??
    allMaterials.find((item) => item.name === selectedAnnouncement.value);
  if (!announcement) return;
  if (session.value) session.value.tab = returnTo.value;
  sourceDetail.value = announcement;
  panelHidden.value = false;
  selectedAnnouncement.value = '';
  linkedAnnouncement.value = null;
  void nextTick(() => {
    if (panelBody.value) panelBody.value.scrollTop = announcementScroll.value;
  });
}
function trapMaterialsFocus(event: KeyboardEvent): void {
  const controls = [...(modalDialog.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])];
  if (!controls.length) return;
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
function trapSourceFocus(event: KeyboardEvent): void {
  const buttons = [...(sourceDialog.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
  if (!buttons.length) return;
  const first = buttons[0];
  const last = buttons.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
function returnSource(): void {
  const target = returnTo.value;
  sourceDetail.value = null;
  if (session.value) session.value.tab = target;
  if (target === 'artifacts' && editingArtifact.value && !previewDraft.value)
    void nextTick(() => {
      editor.value?.focus();
      editor.value?.setSelectionRange(savedPosition.value, savedPosition.value);
    });
  else void nextTick(() => { if (sourceTrigger?.isConnected) sourceTrigger.focus(); });
}
function attach(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (!session.value) return;
  const files = Array.from(input.files ?? []);
  for (const file of files) session.value.attachments.push(file.name);
  if (files.length) clearMissingReport(session.value);
  input.value = '';
}
function runDemo(
  current: Session,
  role: Role | undefined,
  input: string,
  sentMaterials: Material[],
  attachments: string[] = [],
  skills: string[] = [],
  mode: DemoMode = 'normal'
): void {
  const quotedDraft = sentMaterials.find(
    (item) => item.kind === '稿件' && item.paragraph !== undefined
  );
  const suggestion =
    quotedDraft && /改写|润色/.test(input)
      ? {
          ...(quotedDraft.quotedDraftId ? { draftId: quotedDraft.quotedDraftId } : {}),
          original: quotedDraft.paragraphText ?? quotedDraft.content,
          replacement: `【演示改写】${quotedDraft.paragraphText ?? quotedDraft.content}`,
          paragraph: quotedDraft.paragraph!,
        }
      : undefined;
  current.messages.push({
    id: makeId(),
    role: 'user',
    text: input,
    materials: sentMaterials,
    attachments,
    skills,
  });
  current.activeSkills = [...skills];
  current.status = 'loading';
  const timer = window.setTimeout(() => {
    demoTimers.delete(current.id);
    if (mode === 'failure') {
      current.status = 'failed';
      delete current.activeSkills;
      current.error = '演示失败：任务未完成，可以调整输入后重试。';
      current.messages.push({
        id: makeId(),
        role: 'assistant',
        text: current.error,
        materials: [],
        demoProgress: 'failed',
        retry: {
          id: makeId(),
          text: input,
          materials: sentMaterials,
          attachments,
          skills,
          mode: 'normal',
        },
      });
      if (!current.input) {
        current.input = input;
        current.materials = sentMaterials;
        current.attachments = attachments;
        current.skills = skills;
      }
      return;
    }
    if (mode === 'question') {
      current.status = 'waiting';
      current.messages.push({
        id: makeId(),
        role: 'assistant',
        text: '演示提问：请选择继续处理的范围。',
        materials: [],
        demoProgress: 'waiting',
        question: '继续使用已选资料',
      });
      return;
    }
    const continuingBrief =
      sentMaterials.some((item) => item.kind === '稿件' && item.name === '报告核查清单') &&
      /继续.{0,20}简报/.test(input);
    const multiple =
      mode === 'partial' ||
      (!continuingBrief && /(报告|核查|清单)/.test(input) && /简报/.test(input));
    const names = suggestion
      ? []
      : multiple
      ? mode === 'partial'
        ? ['报告核查清单']
        : ['报告核查清单', '晨会简报']
      : isReportReview(input)
      ? ['报告核查清单']
      : [
          role === 'advisor'
            ? /解释本期账户变化/.test(input)
              ? '账户变化说明'
              : /整理今日回访和待办/.test(input)
              ? '今日回访待办'
              : '客户回访草稿'
            : /梳理关注公司的重要变化/.test(input)
            ? '每日行业情报'
            : '晨会简报',
        ];
    const messageId = makeId();
    const citedMaterials = sentMaterials.slice(0, 2).map((item) => ({ ...item }));
    const created = names.map((name) => {
      const content =
        name === '报告核查清单'
          ? `${name}\n\n【演示稿件】\n\n待补证：请核对报告和依据。`
          : name === '账户变化说明'
          ? `${name}\n\n【演示稿件】\n\n一、账户变化\n待核实：请先核对账户资料。\n\n二、客户说明\n核对完成后再解释收益。`
          : name === '今日回访待办'
          ? `${name}\n\n【演示稿件】\n\n请按回访原因整理待办，优先处理逾期事项。`
          : role === 'advisor'
          ? `${name}\n\n【演示稿件】\n\n一、回访原因\n请在此编辑客户沟通内容。\n\n二、待核实\n待核实：请核对账户资料。`
          : `${name}\n\n【演示稿件】\n\n一、重点内容\n请在此编辑工作内容。\n\n二、待补证\n待补证：请核对相关资料。`;
      const draft = {
        id: makeId(),
        name,
        content,
        created: Date.now(),
        originMessageId: messageId,
        originSessionId: current.id,
        sources: citedMaterials.map((item) => ({ ...item })),
      };
      current.drafts.push(draft);
      return draft;
    });
    current.messages.push({
      id: messageId,
      role: 'assistant',
      text:
        mode === 'partial'
          ? '演示结果：核查清单已生成，简报生成失败。'
          : '演示回复：已整理本次选材。请查看示例稿件与来源，相关业务内容待接入后核实。',
      materials: citedMaterials,
      demoProgress: mode === 'partial' ? 'failed' : 'completed',
      artifacts: created.map((draft) => ({ name: draft.name, draftId: draft.id })),
      ...(mode === 'partial' ? { continuation: sentMaterials } : {}),
      ...(suggestion ? { suggestion } : {}),
    });
    const primary = multiple
      ? /(最终|最后).{0,15}简报/.test(input)
        ? created.find((item) => item.name === '晨会简报')
        : undefined
      : created[0];
    const idle =
      securities.sessionId === current.id &&
      !sourceDetail.value &&
      (current.tab === 'industry' || current.tab === 'customers');
    if (primary && (!current.draft || idle)) {
      syncDraft(current);
      current.activeDraftId = primary.id;
      current.draft = primary.content;
      delete current.draftOrigin;
      delete current.draftBase;
    }
    delete current.activeSkills;
    current.status = mode === 'partial' ? 'failed' : 'idle';
    if (mode === 'partial') current.error = '演示部分失败：简报未生成，核查清单仍可查看。';
    if (primary && idle) {
      current.artifactMode = 'edit';
      current.tab = 'artifacts';
    }
    if (current.status === 'idle' && !current.queuePaused && current.queue.length)
      runQueued(current, role);
  }, 4000);
  demoTimers.set(current.id, timer);
}
function runQueued(current: Session, role: Role | undefined): void {
  const queued = current.queue.shift();
  if (queued)
    runDemo(
      current,
      role,
      queued.text,
      queued.materials,
      queued.attachments,
      queued.skills,
      queued.mode ?? 'normal'
    );
}
function clearComposer(current: Session): void {
  current.input = '';
  current.attachments = [];
  current.skills = [];
  current.materials = [];
}
function retryDemo(prompt: QueuedPrompt): void {
  const current = session.value;
  if (!current || current.status === 'loading') return;
  if (current.input === prompt.text) clearComposer(current);
  delete current.error;
  runDemo(
    current,
    desk.value?.role,
    prompt.text,
    prompt.materials,
    prompt.attachments,
    prompt.skills
  );
}
function hasRequiredReport(current: Session): boolean {
  if (
    !isReportReview(current.input) ||
    current.materials.some((item) => item.kind === '文件') ||
    current.attachments.length > 0
  )
    return true;
  if (current.status !== 'loading') current.status = 'failed';
  current.error = missingReportMessage;
  return false;
}
function sendDemo(): void {
  const current = session.value;
  if (!current || !current.input.trim() || !hasRequiredReport(current)) return;
  const input = current.input;
  const sentMaterials = current.materials.map((item) => ({ ...item }));
  const attachments = [...current.attachments];
  const skills = [...current.skills];
  const mode = current.demoMode;
  current.demoMode = 'normal';
  delete current.error;
  clearComposer(current);
  runDemo(current, desk.value?.role, input, sentMaterials, attachments, skills, mode);
}
function queueDemo(): void {
  const current = session.value;
  if (!current || !current.input.trim() || !hasRequiredReport(current)) return;
  delete current.error;
  current.queue.push({
    id: makeId(),
    text: current.input,
    materials: current.materials.map((item) => ({ ...item })),
    attachments: [...current.attachments],
    skills: [...current.skills],
    mode: current.demoMode,
  });
  current.demoMode = 'normal';
  clearComposer(current);
}
function withdrawQueued(queued: QueuedPrompt): void {
  const current = session.value;
  if (!current) return;
  if (current.input.trim() || current.materials.length || current.attachments.length || current.skills.length) {
    current.error = '输入框已有内容，请先处理当前内容，再撤回队列中的问题。';
    return;
  }
  current.input = queued.text;
  current.materials = queued.materials.map((item) => ({ ...item }));
  current.attachments = [...queued.attachments];
  current.skills = [...queued.skills];
  current.demoMode = queued.mode;
  current.queue = current.queue.filter((item) => item.id !== queued.id);
  delete current.error;
  void nextTick(() => composer.value?.focus());
}
function supplementDemo(): void {
  const current = session.value;
  if (!current || !current.input.trim()) return;
  current.messages.push({
    id: makeId(),
    role: 'user',
    text: `补充：${current.input}`,
    materials: current.materials.map((item) => ({ ...item })),
    attachments: [...current.attachments],
    skills: [...new Set([...(current.activeSkills ?? []), ...current.skills])],
  });
  clearComposer(current);
}
function continueBrief(materials: Material[], draftId: string | undefined): void {
  if (!session.value) return;
  session.value.input = ['请根据这份演示核查清单继续撰写简报。', session.value.input]
    .filter(Boolean)
    .join('\n\n');
  const draft = session.value.drafts.find((item) => item.id === draftId);
  if (draft)
    addMaterial({
      id: draft.id,
      name: draft.name,
      version: '本会话 · 演示',
      kind: '稿件',
      content: draft.content,
    });
  for (const item of materials) addMaterial(item);
  session.value.status = 'idle';
  delete session.value.error;
  void nextTick(() => composer.value?.focus());
}
function answerDemo(messageId: string): void {
  if (!session.value) return;
  const message = session.value.messages.find((item) => item.id === messageId);
  if (!message?.question) return;
  const answer = message.question;
  delete message.question;
  session.value.messages.push({
    id: makeId(),
    role: 'user',
    text: answer,
    materials: [],
    skills: [...(session.value.activeSkills ?? [])],
  });
  delete session.value.activeSkills;
  session.value.messages.push({
    id: makeId(),
    role: 'assistant',
    text: '演示任务已接收补充并继续完成。',
    materials: [],
  });
  session.value.status = 'idle';
  if (!session.value.queuePaused && session.value.queue.length)
    runQueued(session.value, desk.value?.role);
}
function stopDemo(): void {
  if (!session.value) return;
  const timer = demoTimers.get(session.value.id);
  if (timer !== undefined) window.clearTimeout(timer);
  demoTimers.delete(session.value.id);
  session.value.status = 'idle';
  delete session.value.activeSkills;
  session.value.queuePaused = true;
  session.value.messages.push({
    id: makeId(),
    role: 'assistant',
    text: '演示已停止，当前会话的队列已暂停。',
    materials: [],
    demoProgress: 'stopped',
  });
}
function resumeQueue(): void {
  if (!session.value) return;
  session.value.queuePaused = false;
  if (session.value.status !== 'loading') runQueued(session.value, desk.value?.role);
}
function syncDraft(current: Session): void {
  const draft = current.drafts.find((item) => item.id === current.activeDraftId);
  if (!draft) return;
  draft.content = current.draft;
  if (current.draftOrigin) draft.draftOrigin = current.draftOrigin;
  else delete draft.draftOrigin;
  if (current.draftBase) draft.draftBase = current.draftBase;
  else delete draft.draftBase;
}
function openDraft(id: string | undefined): void {
  const current = session.value;
  if (!current || !id) return;
  const draft = current.drafts.find((item) => item.id === id);
  if (!draft) {
    current.artifactMode = 'list';
    setTab('artifacts');
    artifactError.value = '稿件无法打开，请返回原回复重试。';
    return;
  }
  editingTarget.value = undefined;
  current.artifactMode = 'edit';
  syncDraft(current);
  current.activeDraftId = draft.id;
  current.draft = draft.content;
  if (draft.draftOrigin) current.draftOrigin = draft.draftOrigin;
  else delete current.draftOrigin;
  if (draft.draftBase) current.draftBase = draft.draftBase;
  else delete current.draftBase;
  setTab('artifacts');
}
watch(() => props.realReplies, replies => {
  const current = session.value;
  if (!current) return;
  for (const reply of replies.toReversed()) {
    if ((reply.briefSources || reply.taskTitle) && !replyDrafts(current, reply.turnId).length) {
      const created = createRealReplyDraft(current, reply);
      if (created && props.finishedReplyId === reply.turnId && props.panelActive && !sourceDetail.value &&
          (current.tab === 'industry' || current.tab === 'customers')) openDraft(created.id);
    }
  }
}, { immediate: true });
function exportDraft(): void {
  if (!session.value?.draft) return;
  const title = selectedDraft.value?.name ?? '工作台稿件';
  const bytes = createWorkbenchDocx({ title, content: session.value.draft, sources: selectedDraft.value?.sources ?? [] });
  const blob = new Blob([new Uint8Array(bytes).buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = workbenchDocxFilename(title);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function saveDraft(asNew = false): void {
  if (!desk.value || !session.value?.draft) return;
  const current = session.value;
  const artifactId = asNew ? makeId() : current.draftOrigin ?? makeId();
  const latest = desk.value.shared
    .filter((item) => item.artifactId === artifactId)
    .toSorted((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0];
  if (latest && current.draftBase !== latest.revision) {
    conflictingVersion.value = latest;
    modal.value = 'conflict';
    return;
  }
  const revision = (latest?.revision ?? 0) + 1;
  const item: Material = {
    id: makeId(),
    artifactId,
    revision,
    name:
      selectedDraft.value?.name ?? (desk.value.role === 'advisor' ? '客户回访草稿' : '晨会简报'),
    version: `v${revision} · ${new Date().toLocaleString()}`,
    kind: '稿件',
    provenance: selectedDraft.value?.sourceKind === 'model' ? 'model' : 'demo',
    content: current.draft,
    ...(selectedDraft.value?.sources
      ? { sources: selectedDraft.value.sources.map((item) => ({ ...item })) }
      : {}),
    ...(selectedDraft.value?.originSessionId
      ? { originSessionId: selectedDraft.value.originSessionId }
      : {}),
    ...(selectedDraft.value?.originMessageId
      ? { originMessageId: selectedDraft.value.originMessageId }
      : {}),
    ...(current.customer ? { customer: current.customer } : {}),
  };
  desk.value.shared.push(item);
  current.draftOrigin = artifactId;
  current.draftBase = revision;
  if (selectedDraft.value) selectedDraft.value.savedRevision = revision;
  syncDraft(current);
  modal.value = null;
}
function editShared(item: Material): void {
  if (!session.value) return;
  const current = session.value;
  syncDraft(current);
  const draftId = makeId();
  current.drafts.push({
    id: draftId,
    fromShared: true,
    name: item.name,
    content: item.content,
    created: Date.now(),
    ...(item.provenance === 'model' ? { sourceKind: 'model' as const } : {}),
    draftOrigin: item.artifactId ?? item.id,
    draftBase: item.revision ?? 1,
    ...(item.sources ? { sources: item.sources.map((source) => ({ ...source })) } : {}),
    ...(item.originSessionId ? { originSessionId: item.originSessionId } : {}),
    ...(item.originMessageId ? { originMessageId: item.originMessageId } : {}),
  });
  current.artifactMode = 'edit';
  current.activeDraftId = draftId;
  current.draft = item.content;
  editingTarget.value = draftTarget.value;
  current.draftOrigin = item.artifactId ?? item.id;
  current.draftBase = item.revision ?? 1;
  sourceDetail.value = null;
  session.value.tab = 'artifacts';
}
function adoptSuggestion(suggestion: Suggestion, force = false): void {
  if (!session.value) return;
  if (suggestion.draftId && (session.value.activeDraftId !== suggestion.draftId || !editingArtifact.value)) {
    if (!session.value.drafts.some((draft) => draft.id === suggestion.draftId)) return;
    openDraft(suggestion.draftId);
  }
  const paragraphs = session.value.draft.split('\n');
  const index = suggestion.paragraph;
  if (paragraphs[index] !== suggestion.original && !force) {
    conflictingSuggestion.value = suggestion;
    modal.value = 'suggestion-conflict';
    return;
  }
  if (index >= paragraphs.length) return;
  session.value.undoDraft = session.value.draft;
  if (session.value.activeDraftId) session.value.undoDraftId = session.value.activeDraftId;
  else delete session.value.undoDraftId;
  paragraphs[index] = suggestion.replacement;
  session.value.draft = paragraphs.join('\n');
  syncDraft(session.value);
  modal.value = null;
}
function undoDraft(): void {
  if (!session.value?.undoDraft || session.value.undoDraftId !== session.value.activeDraftId)
    return;
  session.value.draft = session.value.undoDraft;
  syncDraft(session.value);
  delete session.value.undoDraft;
  delete session.value.undoDraftId;
}
function viewOrigin(
  originSessionId: string | undefined,
  originMessageId: string | undefined
): void {
  const current = session.value;
  const target = desk.value?.sessions.find((item) => item.id === originSessionId);
  if (!current || !target || !desk.value || !originMessageId) return;
  originReturn.value = {
    sessionId: current.id,
    ...(current.activeDraftId ? { draftId: current.activeDraftId } : {}),
    source: sourceDetail.value,
    editing: !previewDraft.value,
    position: editor.value?.selectionStart ?? savedPosition.value,
  };
  openSession(desk.value, target);
  void nextTick(() => {
    panelHidden.value = true;
    if (slots.conversation && target.kimiSessionId) emit('viewRealOrigin', { sessionId: target.kimiSessionId, turnId: originMessageId });
    else document.getElementById(originMessageId)?.scrollIntoView?.({ block: 'center' });
  });
}
function returnToDraft(): void {
  emit('cancelRealOrigin');
  const saved = originReturn.value;
  const target = desk.value?.sessions.find((item) => item.id === saved?.sessionId);
  if (!saved || !target || !desk.value) return;
  openSession(desk.value, target);
  void nextTick(() => {
    if (saved.draftId) openDraft(saved.draftId);
    if (saved.editing) editingTarget.value = draftTarget.value;
    sourceDetail.value = saved.source;
    panelHidden.value = false;
    void nextTick(() => {
      editor.value?.focus();
      editor.value?.setSelectionRange(saved.position, saved.position);
    });
  });
  originReturn.value = null;
}
function openShared(item: Material): void {
  showSource(item, 'shared');
}
function usePastedReport(): void {
  if (!reportText.value.trim()) return;
  addMaterial({
    id: makeId(),
    name: '粘贴的报告正文',
    version: '本会话',
    provenance: 'user',
    kind: '文件',
    content: reportText.value,
    ...(session.value?.customer ? { customer: session.value.customer } : {}),
  }, () => { reportText.value = ''; });
}
function saveMaterial(item: Material): void {
  if (!desk.value || desk.value.shared.some((entry) => entry.id === item.id)) return;
  desk.value.shared.push({ ...item });
}
function saveAttachment(name: string): void {
  if (!session.value) return;
  saveMaterial({
    id: `attachment-${session.value.id}-${name}`,
    name,
    version: '本地附件 · 演示',
    provenance: 'demo',
    kind: '文件',
    content: '仅演示附件名称；文件内容将在后续接入。',
    ...(session.value.customer ? { customer: session.value.customer } : {}),
  });
}
function showRenameSession(): void {
  if (!session.value) return;
  tempSessionName.value = workbenchSessionTitle(session.value, props.realSessionTitle);
  modal.value = 'rename-session';
}
function saveSessionName(): void {
  const title = tempSessionName.value.trim();
  if (!session.value || !title) return;
  if (slots.conversation) emit('renameSession', session.value, title);
  else session.value.name = title;
  modal.value = null;
}
function showSettings(): void {
  if (!desk.value) return;
  tempName.value = desk.value.name;
  tempHeatmap.value = desk.value.heatmap;
  tempDefault.value = securities.defaultDeskId === desk.value.id;
  modal.value = 'settings';
}
const settingsNameConflict = computed(() => desk.value && isWorkbenchNameTaken(tempName.value, desk.value.id));
function saveSettings(): void {
  if (!desk.value || settingsNameConflict.value) return;
  if (tempName.value.trim()) desk.value.name = tempName.value.trim();
  desk.value.heatmap = tempHeatmap.value;
  if (tempDefault.value) securities.defaultDeskId = desk.value.id;
  else if (securities.defaultDeskId === desk.value.id) securities.defaultDeskId = securities.desks.find((item) => item.id !== desk.value!.id && !item.archived)?.id ?? desk.value.id;
  modal.value = null;
}
function chooseClient(name: string, prompt = false): void {
  if (!desk.value) return;
  selectCustomer(desk.value, name);
  showClients.value = false;
  if (prompt) fillPrompt(prompts.account);
}
function quoteDraft(): void {
  if (!session.value?.draft) return;
  const start = editor.value?.selectionStart ?? 0;
  const end = editor.value?.selectionEnd ?? 0;
  const paragraph = session.value.draft.slice(0, start).split('\n').length - 1;
  const quote = start === end ? session.value.draft : session.value.draft.slice(start, end);
  const paragraphText = session.value.draft.split('\n')[paragraph] ?? '';
  addMaterial({
    id: makeId(),
    name: selectedDraft.value?.name ?? '当前会话草稿',
    version: start === end ? '全文' : '所选段落',
    ...(selectedDraft.value?.sourceKind === 'model' ? { provenance: 'model' as const } : {}),
    kind: '稿件',
    content: quote,
    localDraft: true,
    ...(session.value.activeDraftId ? { quotedDraftId: session.value.activeDraftId } : {}),
    ...(start === end
      ? {}
      : { paragraph, paragraphText, selectionStart: start, selectionEnd: end }),
  });
  if (window.innerWidth < 1050) panelHidden.value = true;
  void nextTick(() => {
    composer.value?.focus();
    composer.value?.setSelectionRange(composer.value.value.length, composer.value.value.length);
  });
}
function openNativeDraftQuote(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const pill = event.target.closest<HTMLElement>('.quote-pill[data-quote-text][data-quote-source]');
  if (!pill || !session.value) return;
  const material = session.value.materialCatalog?.find((item) => {
    if (!item.localDraft || !item.quotedDraftId || !session.value?.drafts.some((draft) => draft.id === item.quotedDraftId)) return false;
    const quote = formatMaterialQuote(item);
    return quote.text === pill.dataset.quoteText && quote.source === pill.dataset.quoteSource;
  });
  if (material) openQuote(material);
}
function openQuote(item: Material): void {
  if (item.quotedDraftId && session.value?.activeDraftId !== item.quotedDraftId) {
    openDraft(item.quotedDraftId);
  }
  if (session.value) session.value.artifactMode = 'edit';
  editingTarget.value = draftTarget.value;
  setTab('artifacts');
  void nextTick(() => {
    editor.value?.focus();
    editor.value?.setSelectionRange(item.selectionStart ?? 0, item.selectionEnd ?? 0);
  });
}
function recordSelection(): void {
  hasSelection.value = (editor.value?.selectionStart ?? 0) !== (editor.value?.selectionEnd ?? 0);
}
function visibleShared(item: Material): boolean {
  return !item.customer || item.customer === session.value?.customer;
}
</script>

<template>
  <main class="workbench yanxu-theme" :class="{ 'external-conversation': externalConversation }" :aria-label="externalConversation ? undefined : '证券工作台演示'">
    <section v-if="securities.selecting || !desk || !session" class="presets-shell yanxu-compact-page conversation-layout" :class="{ 'presets-macos': isMacosDesktop }">
      <div v-if="isMacosDesktop" class="conversation-top-drag macos-desktop" aria-hidden="true" />
      <header v-if="!nativePanel && !isMacosDesktop" class="preset-page-head">
        <div><span>华泰研序</span><span> / </span><strong>工作台</strong></div>
        <button v-if="desk && session" type="button" @click="securities.selecting = false">回到对话 →</button>
      </header>
      <div class="presets conversation-scroll">
        <p v-if="storageError" class="error" role="alert">{{ storageError }}</p>
        <div class="preset-intro">
          <div>
            <div class="eyebrow">按岗位开始工作</div>
            <h1>你的工作，从这里展开。</h1>
            <p class="subtle">选择一个预设，确认后在「我的工作台」中继续对话。</p>
          </div>
          <button v-if="nativePanel" class="preset-hub" type="button" @click="modal = 'workbench-hub'">工作台 Hub ↗</button>
        </div>
        <div class="preset-grid">
          <article v-for="card in visiblePresetCards" :key="card.name" class="preset">
            <div class="preset-cover" aria-hidden="true">
              <span class="preset-icon"><svg viewBox="0 0 24 24"><path v-for="path in card.icon" :key="path" :d="path" /></svg></span>
              <span class="preset-domain">{{ card.domain }}</span>
            </div>
            <div class="preset-copy">
              <h2>{{ card.name }}</h2>
              <p>{{ card.blank ? '适合日常问答、资料整理和文档撰写。' : roleDetails[card.role].description }}</p>
              <small>{{ card.capabilities }}</small>
              <div class="preset-footer">
                <span>{{ card.footer }}</span>
                <div class="preset-actions">
                  <button v-if="nativePanel" type="button" :aria-label="`${card.name} · 自定义工作台`" @click="chooseRole(card.role, card.blank, { title: card.name })">自定义工作台</button>
                  <button type="button" :aria-label="`${card.name} · 选择预设`" @click="chooseRole(card.role, card.blank)">选择预设 ↗</button>
                </div>
              </div>
            </div>
          </article>
        </div>
        <div v-if="failedWorkbenches" class="custom-error" role="alert">
          有 {{ failedWorkbenches }} 个项目的自定义工作台未能加载。
          <button class="link" type="button" @click="reloadWorkbenches">重新加载</button>
        </div>
        <div v-if="customization.error.value" class="custom-error" role="alert">{{ customization.error.value }}</div>
        <template v-if="savedWorkbenches.length">
          <h2 class="saved-workbench-heading">已保存的自定义工作台</h2>
          <div class="preset-grid">
            <article v-for="{ projectId, workbench } in savedWorkbenches" :key="projectId" class="preset">
              <div class="preset-cover">
                <span class="preset-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 6h16v12H4z M4 10h16 M10 10v8" /></svg></span>
                <span class="preset-domain">{{ securities.desks.find(item => item.workspaceId === projectId)?.name }}</span>
              </div>
              <div class="preset-copy">
                <h2>{{ (workbench.active ?? workbench.draft).definition.title }}</h2>
                <small>
                  <template v-if="workbench.active">已启用版本 {{ workbench.active.revision }}</template>
                  <template v-if="workbench.draft.revision !== workbench.active?.revision">
                    {{ workbench.active ? ' · ' : '' }}草稿版本 {{ workbench.draft.revision }}
                    {{ workbench.active && workbench.active.definition.title !== workbench.draft.definition.title ? ' · ' + workbench.draft.definition.title : '' }}
                  </template>
                </small>
                <div class="preset-footer">
                  <div class="preset-actions">
                    <button v-if="workbench.active" type="button" @click="chooseRole(workbench.preset === 'default' ? 'research' : workbench.preset, workbench.preset === 'default', { title: workbench.active.definition.title, source: { project_id: projectId, revision: workbench.active.revision } })">从此版本派生</button>
                    <button type="button" @click="openSavedWorkbench(projectId, true)">继续编辑</button>
                    <button v-if="workbench.active" type="button" :disabled="customization.busy.value" @click="openSavedWorkbench(projectId)">打开工作台 ↗</button>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </template>
        <p class="subtle note">每张工作台可以开启多个对话。资料和产物保存到工作台后可供同台对话使用，客户资料和产物按客户隔离；也可以从同一预设创建不同工作台。</p>
      </div>
    </section>

    <template v-else>
      <section v-if="!externalConversation" class="conversation">
        <p v-if="storageError" class="error" role="alert">{{ storageError }}</p>
        <p v-if="$slots.conversation && !desk.workspaceId && !desk.sessions.some((item) => item.kimiSessionId)" class="real-chat-note">
          旧工作台尚未绑定项目，原有草稿和资料会保留。
          <button type="button" class="link" :disabled="props.creatingWorkbench" @click="emit('bindLegacyWorkbench')">{{ props.creatingWorkbench ? '正在创建项目…' : '创建专属项目并绑定' }}</button>
          <span v-if="props.createError" class="error" role="alert">{{ props.createError }}</span>
        </p>
        <template v-if="$slots.conversation">
          <header class="conversation-head">
            <div><strong>{{ desk.name }}</strong><span> / {{ workbenchSessionTitle(session, props.realSessionTitle) }}</span></div>
            <div class="head-actions">
              <button v-if="originReturn" type="button" @click="returnToDraft">返回稿件</button>
              <button type="button" @click="showRenameSession">改名</button>
              <button type="button" :aria-pressed="securities.defaultDeskId === desk.id" @click="securities.defaultDeskId = desk.id">{{ securities.defaultDeskId === desk.id ? '默认' : '设为默认' }}</button>
              <button type="button" class="workbench-panel-toggle" :aria-expanded="!panelHidden" :disabled="nativePanel && !panelReady" @click="togglePanel">
                {{ panelHidden ? '打开工作台' : '收起工作台' }}
              </button>
            </div>
          </header>
          <p v-if="props.queuePaused" class="real-chat-note" role="status">
            队列已暂停，等待继续。
            <button type="button" class="link" @click="emit('resumeQueue')">继续队列</button>
          </p>
          <p v-if="props.queueStorageFailed" class="real-chat-note" role="alert">队列未能保存到浏览器；刷新或关闭页面可能丢失等待项。</p>
          <p v-if="props.reportError" class="real-chat-note" role="alert">{{ props.reportError }}</p>
          <div class="native-conversation" @click.capture="openNativeDraftQuote"><slot name="conversation" /></div>
        </template>
        <template v-else>
        <header class="conversation-head">
          <div>
            <strong>{{ desk.name }}</strong
            ><span> / {{ session.name }}</span>
          </div>
          <div class="head-actions">
            <button v-if="originReturn" type="button" @click="returnToDraft">返回稿件</button>
            <span class="demo-pill">演示数据</span
            ><button type="button" class="workbench-panel-toggle" :aria-expanded="!panelHidden" :disabled="nativePanel && !panelReady" @click="togglePanel">
              {{ panelHidden ? '打开工作台' : '收起工作台' }}
            </button>
          </div>
        </header>
        <div class="conversation-content">
          <div v-show="!session.messages.length" class="welcome">
            <div class="brand">华泰证券 · 研序</div>
            <p class="brand-caption">让专业有据，让工作有序。</p>
            <div id="securities-welcome-composer"></div>
            <div class="recommend-heading">
              <strong>证券工作推荐</strong
              ><span>{{
                workbenchRecommendations[desk.role].group
              }}</span>
            </div>
            <div class="recommendations">
              <button
                v-for="action in actions"
                :key="action.title"
                type="button"
                class="recommend"
                @click="fillPrompt(action.prompt)"
              >
                <span class="recommend-icon">{{ action.title === '研究报告检查' ? '✓' : '▤' }}</span
                ><span
                  ><strong>{{ action.title }}</strong
                  ><small>{{ action.detail }}</small></span
                ><b>↗</b>
              </button>
            </div>
            <p class="demo-note">
              {{
                desk.role === 'research' ? '公司公告为演示样例，行情来源在行情页显示。'
                  : desk.role === 'advisor' ? '客户、沟通记录和账户金额均为虚构演示样例。'
                  : desk.role === 'banking' ? '项目与资料均为虚构演示样例。'
                  : '客户与研报均为虚构演示样例。'
              }}
            </p>
          </div>
          <div v-if="session.messages.length" class="thread">
            <div
              v-for="message in session.messages"
              :key="message.id"
              :id="message.id"
              class="message"
              :class="message.role"
            >
              <div class="message-label">
                {{ message.role === 'user' ? '你' : '✳ 华泰研序 · 演示回复' }}
              </div>
              <div class="message-text">{{ message.text }}</div>
              <details v-if="message.demoProgress" class="progress">
                <summary>
                  演示进度：{{
                    { completed: '已完成', failed: '未完成', waiting: '等待补充', stopped: '已停止' }[
                      message.demoProgress
                    ]
                  }}
                </summary>
                <span>模拟状态，仅供页面展示，不代表真实处理步骤。</span>
              </details>
              <details v-if="message.materials.length || message.attachments?.length">
                <summary>
                  {{ message.role === 'user' ? '本次发送的资料' : '演示回复引用' }}（{{
                    message.materials.length + (message.attachments?.length ?? 0)
                  }}）
                </summary>
                <span v-for="file in message.attachments" :key="file" class="meta"
                  >附件 · {{ file }} </span
                ><button
                  v-for="item in message.materials"
                  :key="item.id"
                  type="button"
                  class="source-button"
                  @click="showSource(item, session.tab)"
                >
                  {{ item.name }} · {{ item.version }}
                </button>
              </details>
              <p v-if="message.skills?.length" class="meta">
                演示技能：{{ message.skills.join('、') }}
              </p>
              <div v-if="message.suggestion" class="suggestion">
                <b>原段</b>
                <p>{{ message.suggestion.original }}</p>
                <b>演示改写建议</b>
                <p>{{ message.suggestion.replacement }}</p>
                <button type="button" @click="adoptSuggestion(message.suggestion)">采用这段</button>
              </div>
              <button
                v-if="message.question"
                type="button"
                class="outline"
                @click="answerDemo(message.id)"
              >
                {{ message.question }}
              </button>
              <button
                v-if="message.retry"
                type="button"
                class="link"
                @click="retryDemo(message.retry)"
              >
                重试演示 ↗
              </button>
              <button
                v-for="artifact in message.artifacts"
                :key="artifact.draftId"
                class="artifact-card"
                type="button"
                @click="openDraft(artifact.draftId)"
              >
                ▤ {{ artifact.name }} <small>演示稿件 · 点击查看</small> ↗
              </button>
              <button
                v-if="message.artifact"
                class="artifact-card"
                type="button"
                @click="openDraft(message.draftId)"
              >
                ▤ {{ message.artifact }} <small>演示稿件 · 点击查看</small> ↗
              </button>
              <button
                v-if="message.continuation"
                type="button"
                class="link"
                @click="continueBrief(message.continuation, message.artifacts?.[0]?.draftId)"
              >
                用这份清单继续写简报 ↗
              </button>
            </div>
            <details v-if="session.status === 'loading'" class="progress">
              <summary>演示进度：处理中</summary>
              <span>模拟状态，仅供页面展示，不代表真实处理步骤。</span>
            </details>
            <div v-for="queued in session.queue" :key="queued.id" class="queue-item">
              已加入演示队列：{{ queued.text }}
              <button
                type="button"
                @click="withdrawQueued(queued)"
              >
                撤回
              </button>
            </div>
            <button
              v-if="session.queuePaused && session.queue.length"
              class="link"
              type="button"
              @click="resumeQueue"
            >
              继续队列
            </button>
          </div>
        </div>
        <Teleport defer to="#securities-welcome-composer" :disabled="session.messages.length > 0">
          <div class="composer-wrap">
            <div
              v-if="session.materials.length || session.attachments.length || session.skills.length"
              class="chips"
            >
              <span v-for="item in session.materials" :key="item.id" class="chip"
                ><button
                  type="button"
                  @click="
                    item.localDraft || (item.name === '当前会话草稿' && !item.artifactId)
                      ? openQuote(item)
                      : showSource(item, session.tab)
                  "
                >
                  {{ item.name }} · {{ item.version }}</button
                ><button
                  type="button"
                  :aria-label="`移除${item.name}`"
                  @click="
                    session.materials = session.materials.filter((entry) => entry.id !== item.id)
                  "
                >
                  ×
                </button></span
              ><span v-for="file in session.attachments" :key="file" class="chip">
                <span>{{ file }} · 演示附件（仅记录文件名，未读取内容）</span>
                <button
                  type="button"
                  :aria-label="`保存附件${file}到工作台`"
                  @click="saveAttachment(file)"
                >
                  保存到工作台
                </button>
                <button
                  type="button"
                  :aria-label="`移除附件${file}`"
                  @click="
                    session.attachments = session.attachments.filter((entry) => entry !== file)
                  "
                >
                  ×
                </button> </span
              ><button
                v-for="skill in session.skills"
                :key="skill"
                type="button"
                @click="session.skills = session.skills.filter((entry) => entry !== skill)"
              >
                {{ skill }} ×
              </button>
            </div>
            <div class="composer">
              <textarea
                ref="composer"
                v-model="session.input"
                aria-label="输入问题"
                placeholder="描述你的问题或选择一项工作…"
                rows="3"
              />
              <div class="composer-actions">
                <label class="attach" title="添加附件"
                  >＋<input type="file" multiple @change="attach" /></label
                ><button
                  type="button"
                  @click="
                    modal = 'materials';
                    search = '';
                  "
                >
                  选择资料</button
                ><button
                  type="button"
                  @click="
                    modal = 'skills';
                    search = '';
                  "
                >
                  选技能</button
                ><label class="demo-mode"
                  >演示状态
                  <select v-model="session.demoMode" aria-label="演示状态">
                    <option value="normal">正常</option>
                    <option value="failure">失败</option>
                    <option value="partial">部分成功</option>
                    <option value="question">等待补充</option>
                  </select> </label
                ><span>本地演示</span
                ><button v-if="session.status === 'loading'" type="button" @click="stopDemo">
                  停止生成</button
                ><button v-if="session.status === 'loading'" type="button" @click="queueDemo">
                  加入队列</button
                ><button
                  class="send"
                  type="button"
                  :aria-label="session.status === 'loading' ? '补充当前任务' : '发送'"
                  @click="session.status === 'loading' ? supplementDemo() : sendDemo()"
                >
                  ↑
                </button>
              </div>
            </div>
            <p v-if="session.error" class="error">
              {{ session.error }}
            </p>
            <div class="composer-footer">
              <button
                type="button"
                @click="
                  modal = 'materials';
                  search = '';
                "
              >
                ▤ 资料库</button
              ><button
                type="button"
                @click="
                  modal = 'skills';
                  search = '';
                "
              >
                ▧ 插件与技能</button
              ><span>资料仅在明确选择后带入本次提问</span>
            </div>
          </div>
        </Teleport>
        </template>
      </section>

      <Teleport v-if="!desk.blank || building || customization.workbench.value?.active || customization.error.value" defer to="#workbench-panel-target" :disabled="!nativePanel">
      <aside v-if="nativePanel || !panelHidden" class="work-panel" :class="{ 'workbench yanxu-theme embedded-panel': nativePanel, 'advisor-work-panel': props.advisorProjectReady }" :aria-label="building ? '工作台预览' : '工作台右栏'">
        <header class="panel-head">
          <div>
            <h2 :title="customization.revision.value?.definition.title">{{ customization.revision.value?.definition.title ?? (desk.blank ? '通用办公工作台' : desk.role === 'research' ? '行业研究工作台' : desk.role === 'advisor' ? '客户服务工作台' : desk.role === 'banking' ? '项目资料工作台' : '路演工作台') }}</h2>
            <small :title="desk.name">{{ desk.name }}{{ desk.blank ? ' · 通用办公' : desk.name === roleNames[desk.role] + '工作台' ? '' : ' · ' + roleNames[desk.role] + '工作台' }}{{ session.customer ? ' · ' + session.customer : '' }}</small>
          </div>
          <button v-if="building && !sidebarModeSwitch" :disabled="customization.busy.value || !customization.workbench.value?.active" :title="!customization.workbench.value?.active ? '启用后可打开业务工作台' : undefined" class="outline builder-open-project" type="button" @click="openSavedWorkbench(desk.workspaceId ?? '')">打开业务工作台 ↗</button>
          <div v-if="!building" class="panel-tools">
            <button v-if="!sidebarModeSwitch && customization.workbench.value" class="builder-open-project link" type="button" @click="openSavedWorkbench(desk.workspaceId ?? '', true)">继续编辑</button>
            <button type="button" aria-label="布置当前工作台" @click="showSettings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065" /> <path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0" /></svg></button
            ><button v-if="!nativePanel" class="panel-close" type="button" aria-label="关闭工作台右栏" @click="panelHidden = true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg></button>
          </div>
        </header>
        <nav v-if="tabs.length" class="tabs" :aria-label="building ? '页签预览' : '工作台内容'">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            :class="{ active: session.tab === tab.id }"
            :aria-label="tab.label"
            :aria-description="tabCountDescription(tab.id)"
            :title="tabCountDescription(tab.id)"
            @click="setTab(tab.id)"
          >
            {{ tab.label }}<span v-if="tabCount(tab.id)" class="tab-count" aria-hidden="true">{{ tabCount(tab.id) }}</span>
          </button>
        </nav>
        <CustomWorkbench v-if="building" :key="session.id" :controller="customization" :native-tabs="nativeTabs" />
        <div v-else-if="customization.error.value" class="custom-error" role="alert">
          {{ customization.error.value }}
          <button class="link" type="button" @click="customization.load">重新加载</button>
        </div>
        <div ref="panelBody" class="panel-body" :inert="building && !generatedPage" :class="{ 'market-panel': session.tab === 'market', 'customer-panel': session.tab === 'customers', 'shared-panel': session.tab === 'shared', 'evidence-panel': session.tab === 'evidence', 'artifact-panel': session.tab === 'artifacts', 'project-panel': session.tab === 'project', 'reports-panel': session.tab === 'reports' }">
          <div v-if="generatedPage && !building && !session.kimiSessionId" class="custom-error">
            使用项目数据需要关联当前对话。
            <button type="button" class="link" :disabled="customization.busy.value" @click="customization.businessSession(desk, session)">开启工作台会话</button>
          </div>
          <CustomWorkbenchPage
            v-else-if="generatedPage"
            :key="session.id + ':' + session.tab"
            :controller="customization"
            :session-id="session.kimiSessionId"
            :page="generatedPage"
            :preview="building"
            :refresh-key="props.finishedReplyId"
            @task-prompt="fillPrompt"
          />
          <p v-else-if="layout?.length === 0" class="subtle">此工作台没有业务页签。</p>
          <template v-else-if="session.tab === 'project'">
            <div class="hero"><span class="meta">投行项目人员工作台 · 示例数据</span><h2>演示文件夹</h2><p><strong>2 项待补</strong></p><p>按完整目录，合同 09、10 和股东签字文件尚未登记。</p></div>
            <div class="panel-actions"><button v-for="action in actions" :key="action.title" type="button" @click="fillPrompt(action.prompt)">{{ action.title }} ↗</button></div>
            <template v-if="slots.conversation">
              <DealMaterials v-for="task in (['missing', 'crosscheck'] as const)" :key="session.id + task" :task="task" @prepare="(id, items) => emit('prepareCase', id, items)" @preview="item => showSource(item, 'project')" />
            </template>
            <div class="stats project-stats"><div><b>4</b><span>资料项目</span></div><div><b>2</b><span>已齐备</span></div><div><b>2</b><span>待补充</span></div></div>
            <div class="section-title"><strong>演示项目资料</strong><span>模拟</span></div>
            <button v-for="(item, index) in projectSamples" :key="item.id" type="button" class="list-card project-row" @click="showSource(item, 'project')"><span><b>{{ item.name }}</b><small>{{ projectSummaries[item.id] }}</small></span><em :class="{ warning: index >= 2 }">{{ index < 2 ? '已收到' : index === 2 ? '缺少 2 份' : '尚未提供' }}</em></button>
            <button class="outline project-sample" type="button" @click="showSource(announcements[2]!, 'project')">查看报告检查样稿 ↗</button>
            <button class="link project-market" type="button" @click="setTab('market')">打开多股行情图表 ↗</button>
            <p class="demo-note">以上为虚构演示项目。实际检查请先选择或上传资料。</p>
          </template>
          <template v-else-if="session.tab === 'reports'">
            <div class="hero"><h2>机构客户路演</h2><p>景明基金 · 先进制造主题 · 演示数据</p></div>
            <DealMaterials v-if="slots.conversation" :key="session.id" task="roadshow" @prepare="(id, items) => emit('prepareCase', id, items)" @preview="item => showSource(item, 'reports')" />
            <div class="section-title"><strong>待核对资料</strong><span>演示材料</span></div>
            <button v-for="(item, index) in salesSamples" :key="item.id" type="button" class="list-card report-row" @click="showSource(item, 'reports')"><span><b>{{ item.name }}</b><small>{{ item.version.replace(/(\d{4})-(\d{2})-(\d{2})$/, '$2/$3') }}</small></span><em :class="{ warning: index === 2 }">{{ index === 2 ? '限内部' : '候选稿' }}</em></button>
            <button v-if="actions[0]" class="outline" type="button" @click="fillPrompt(actions[0].prompt)">核对版本，整理路演资料 →</button>
            <p class="demo-note">客户和研报均为虚构样例，分发范围不代表真实授权。</p>
          </template>
          <template v-else-if="session.tab === 'industry'"
            ><div class="hero">
              <span class="meta">证券分析师工作台 · 今日研究关注</span>
              <h2>今日关注</h2>
              <strong>10 家公司</strong>
              <p>演示集 · 3 条重要变化 · 全部内容为虚构样例</p>
            </div>
            <div class="panel-actions">
              <button
                v-for="action in actions"
                :key="action.title"
                type="button"
                @click="fillPrompt(action.prompt)"
              >
                {{ action.title }} ↗
              </button>
            </div>
            <TaskMaterials v-if="slots.conversation" @prepare="(task, items) => emit('prepareCase', task, items)" />
            <div class="stats">
              <div><b>10</b><span>关注公司</span></div>
              <div><b>3</b><span>重要变化</span></div>
              <div><b>3</b><span>待核查报告项</span></div>
            </div>
            <div class="section-title">
              <strong>关注公司 · 演示公告</strong><span>2026-12-10 · 模拟</span>
            </div>
            <button
              v-for="item in industryItems"
              :key="item.id"
              class="list-card industry-card"
              :aria-label="item.name"
              type="button"
              @click="showSource(item, 'industry')"
            >
              <span
                ><b>{{ item.security || item.name }}</b
                ><small>2026-12-10 · {{ companyDetails.find((company) => company[0] === item.security)?.[1] }}（演示原文）</small></span
              ><em>{{ companyDetails.find((company) => company[0] === item.security)?.[2] }}</em></button
            ><button
              class="outline"
              type="button"
              @click="showSource(announcements[2]!, 'industry')"
            >
              查看报告检查样稿 ↗</button
            ><button class="link" type="button" @click="setTab('market')">
              打开多股行情图表 ↗
            </button></template
          >
          <template v-else-if="session.tab === 'market'"
            ><button
              v-if="selectedAnnouncement"
              class="back"
              type="button"
              @click="returnAnnouncement"
            >
              ← 返回公告
            </button>
            <button v-else-if="desk.role === 'banking'" class="back" type="button" @click="setTab('project')">← 返回项目资料</button>
            <div class="section-title">
              <strong>我的关注</strong>
              <span v-if="demo">12/09 收盘 · 合成样例</span>
              <span v-else>{{ busy ? '更新行情中…' : '腾讯财经 · 最近可用行情' }}</span>
            </div>
            <div v-if="props.nativePanel" class="market-tools">
              <button class="link" type="button" @click="demo = !demo">{{ demo ? '切回真实行情' : '查看示例行情' }}</button>
              <button v-if="!demo" class="link" type="button" :disabled="busy" @click="refresh++">刷新行情</button>
            </div>
            <p v-if="!demo && issue" class="meta" role="status">{{ issue }}</p>
            <div class="stats">
              <div><span>关注公司</span><b>03</b></div>
              <div><span>上涨</span><b class="up">{{ String(watchedStocks.filter((item) => item.change.startsWith('+')).length).padStart(2, '0') }}</b></div>
              <div><span>下跌</span><b class="down">{{ String(watchedStocks.filter((item) => item.change.startsWith('-')).length).padStart(2, '0') }}</b></div>
            </div>
            <div class="stock-tabs">
              <button
                v-for="item in stockTabs"
                :key="item.code"
                type="button"
                :class="{ chosen: item.name === selectedStock }"
                @click="chooseStock(item.name)"
              >
                {{ item.name }}
              </button>
            </div>
            <div class="stock-head">
              <div>
                <h2>{{ stock.name }}</h2>
                <small>{{ marketCodes[stock.code] ?? stock.code }} · CNY</small>
              </div>
              <span>日 K / 不复权</span>
            </div>
            <div class="price">
              {{ stock.price }}
              <small :class="stock.change.startsWith('+') ? 'up' : 'down'">{{
                stock.change
              }}</small>
            </div>
            <div v-if="!demo && stock.time" class="meta">{{ stock.source }} · {{ stock.time }} · CNY</div>
            <div v-if="records.length" class="chart-frame" :class="{ 'dense-chart': period === '60D' }">
              <div class="chart-caption"><span>{{ selectedDate && selectedRecord?.date === selectedDate ? `${selectedDate} 收 ${selectedRecord.close.toFixed(2)}` : '日 K · 不复权 · CNY' }}</span><span class="ma-label" title="窗口开始不足五日时，按已有交易日计算">MA5</span></div>
              <div class="chart-row"><div class="chart" :aria-label="demo ? '演示日K图' : '证券日K图'">
              <button
                v-for="point in records"
                :key="point.date"
                type="button"
                :aria-label="`查看 ${point.date} 行情`"
                :aria-pressed="point.date === selectedDate"
                :class="{ 'selected-point': point.date === selectedDate }"
                @click="selectedDate = point.date"
              >
                <i class="wick" :class="point.close >= point.open ? 'wick-up' : 'wick-down'" :style="candleStyle(point.high, point.low)" /><i
                  class="candle"
                  :class="point.close >= point.open ? 'candle-up' : 'candle-down'"
                  :style="
                    candleStyle(
                      Math.max(point.open, point.close),
                      Math.min(point.open, point.close)
                    )
                  "
                /><i v-if="point.date === selectedDate" class="selected-close-dot" :style="{ top: candleStyle(point.close, point.close).top }" aria-hidden="true" />
              </button>
              <div v-if="selectedDate && selectedRecord?.date === selectedDate" class="selected-close-line" :style="{ top: candleStyle(selectedRecord.close, selectedRecord.close).top }" aria-hidden="true" />
              <svg v-if="movingAveragePoints" class="moving-average" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="五日收盘均线"><polyline :points="movingAveragePoints" /></svg>
              </div><div class="chart-axis" aria-label="价格刻度"><span v-for="step in 4" :key="step">{{ (priceRange.high - (priceRange.high - priceRange.low) * (step - 1) / 3).toFixed(2) }}</span></div></div>
              <div class="volume-caption">成交量 · 股</div>
              <div class="volume-chart" :aria-label="demo ? '示例成交量' : '成交量'">
                <button v-for="point in records" :key="point.date" type="button" :aria-label="`查看 ${point.date} 行情`" :aria-pressed="point.date === selectedDate" :class="{ 'selected-point': point.date === selectedDate }" @click="selectedDate = point.date">
                  <i :class="point.close >= point.open ? 'candle-up' : 'candle-down'" :style="{ height: `${Math.max(3, 100 * point.volume / Math.max(...records.map((item) => item.volume)))}%` }" />
                </button>
              </div>
              <div class="chart-dates"><span>{{ records[0]?.date.slice(5) }}</span><span>{{ records[Math.floor(records.length / 2)]?.date.slice(5) }}</span><span>{{ records.at(-1)?.date.slice(5) }}</span></div>
            </div>
            <div v-else class="empty">{{ busy ? '正在获取日线…' : demo ? '暂无该证券行情（日 K 样例）。关注组涨跌为独立演示摘要。' : '暂无该证券行情' }}</div>
            <div v-if="records.length" class="chart-controls">
              <span>点击图上交易日查看证据</span
              ><button
                v-for="value in ['20D', '60D']"
                :key="value"
                type="button"
                :class="{ chosen: period === value }"
                @click="period = value"
              >
                {{ value }}
              </button>
            </div>
            <div v-if="selectedRecord" class="point">
              <div class="point-top"><strong>{{ selectedRecord.date }}</strong><button type="button" @click="selectMarket">＋ 选入本次提问</button></div>
              <div class="point-values"><span>开 {{ selectedRecord.open.toFixed(2) }}</span><span>高 {{ selectedRecord.high.toFixed(2) }}</span><span>低 {{ selectedRecord.low.toFixed(2) }}</span><span>收 {{ selectedRecord.close.toFixed(2) }}</span></div>
            </div>
            <div v-if="desk.heatmap">
              <div class="section-title"><strong>关注组涨跌</strong><span>相对前收</span></div>
              <div class="heatmap">
                <button
                  v-for="item in watchedStocks"
                  :key="item.code"
                  type="button"
                  :class="[item.change.startsWith('+') ? 'heat-up' : 'heat-down', { 'heat-active': item.name === selectedStock }]"
                  @click="chooseStock(item.name)"
                >
                  <b>{{ item.name }}</b><span>{{ item.change }}</span>
                </button>
              </div>
            </div>
            <button class="outline" type="button" @click="toggleCompare">
              {{ compare ? '收起对比' : '对比关注股票' }}</button
            ><template v-if="compare"
              ><div class="compare-form">
                <label
                  >第一只证券<select v-model="compareFirst">
                    <option v-for="item in stocks" :key="item.code">
                      {{ item.name }}
                    </option>
                  </select></label
                ><label
                  >第二只证券<select v-model="compareSecond">
                    <option v-for="item in stocks" :key="item.code">
                      {{ item.name }}
                    </option>
                  </select></label
                ><label>第三只证券（可选）<select v-model="compareThird">
                    <option value="">不添加</option>
                    <option v-for="item in stocks" :key="item.code">{{ item.name }}</option>
                  </select></label>
                <button class="link" type="button" @click="recentRange">最近 20 个共同交易日</button>
                <label>开始日期<input v-model="compareStart" type="date" /></label
                ><label>结束日期<input v-model="compareEnd" type="date" /></label>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>证券</th>
                    <th>期初</th>
                    <th>期末</th>
                    <th>区间涨跌</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(item, index) in comparison.rows" :key="index">
                    <td>{{ item.name }}</td>
                    <td>{{ item.start }}</td>
                    <td>{{ item.end }}</td>
                    <td>{{ item.change }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-if="comparison.error" class="meta" role="alert">{{ comparison.error }}</p>
              <p v-else class="meta">{{ demo ? '示例数据' : '腾讯财经' }} · {{ compareStart }} 至 {{ compareEnd }} · CNY · 不复权</p>
              <button v-if="slots.conversation && desk.role === 'research'" class="primary brief-action" type="button"
                :disabled="busy || !!comparison.error"
                @click="emit('marketBrief', comparison.rows.map(row => row.material))">带入对话，准备晨会简报</button>
            </template>
          </template>
          <AdvisorFollowups
            v-else-if="session.tab === 'followups' && props.advisorProjectReady && desk.workspaceId"
            :key="session.id"
            :workspace-id="desk.workspaceId"
            :refresh-key="props.finishedReplyId"
            :result-request="currentAdvisorResultRequest"
            @prompt="fillPrompt"
          />
          <AdvisorCustomers
            v-else-if="session.tab === 'customers' && props.advisorProjectReady && desk.workspaceId"
            :key="session.id"
            :workspace-id="desk.workspaceId"
            :refresh-key="props.finishedReplyId"
          />
          <template v-else-if="session.tab === 'customers'"
            ><div class="hero">
              <span class="meta">客户服务工作台 · 今日回访优先级</span>
              <h2>
                {{ customer && !showClients ? customer.name + ' · 回访准备' : '今日回访' }}
              </h2>
              <strong>{{ customer && !showClients ? customer.reason : '2 位客户待跟进' }}</strong>
              <p>
                {{ customer && !showClients ? customer.last : '先处理逾期客户，再跟进今日待办。' }}
              </p>
            </div>
            <div class="panel-actions customer-actions"><button v-for="action in actions" :key="action.title" type="button" @click="fillPrompt(action.prompt)">{{ action.title }} ↗</button></div>
            <TaskMaterials v-if="slots.conversation" :key="session.id" :contacts="customers" :customer="session.customer" @prepare="(task, items) => emit('prepareCase', task, items)" />
            <template v-if="customer && !showClients"
              ><div class="info-card customer-detail">
                <span class="meta">上次沟通</span>
                <p>{{ customer.last }}</p>
                <span class="meta">今天待办</span>
                <p>{{ customer.todo }}</p>
              </div>
              <button
                class="outline"
                type="button"
                @click="fillPrompt(prompts.account)"
              >
                解释账户 →</button
              ><button class="link" type="button" @click="showClients = true">
                查看回访名单 ↗
              </button></template
            ><template v-else
              ><div v-if="previewCustomer" class="customer-preview">
                <div class="customer-preview-head"><strong>{{ previewCustomer.name }} · 回访准备</strong><button type="button" @click="chooseClient(previewCustomer.name, true)">账户解释 ↗</button></div>
                <p>{{ previewCustomer.last }} 今天待办：{{ previewCustomer.todo }}</p>
                <small>上次沟通 / 待办摘要 · 选择客户查看记录</small>
              </div>
              <div class="section-title"><strong>回访客户</strong><span>演示名单</span></div>
              <div v-for="item in customers" :key="item.name" class="client-card" :class="{ 'client-previewed': item.name === previewCustomer?.name }">
                <button type="button" @click="chooseClient(item.name)">
                  <span class="client-info"><b>{{ item.name }} <span v-if="item.name === previewCustomer?.name" class="preview-label">预览中</span></b>
                    <small>回访原因 · {{ item.reason }}</small></span>
                  <em :class="{ overdue: item.due === '逾期' }">{{ item.due }}</em>
                </button>
                <p class="client-detail">{{ item.last }} 今天待办：{{ item.todo }}</p>
                <div>
                  <button type="button" @click="chooseClient(item.name)">沟通记录 ↗</button
                  ><button type="button" @click="chooseClient(item.name, true)">解释账户 →</button>
                </div>
              </div></template
            >
            <p class="demo-note">客户及账户信息均为虚构演示数据。</p></template
          >
          <template v-else-if="session.tab === 'shared'"
            ><div class="banner">
              资料属于「{{ desk.name }}」，保存后可在可见范围内由其他会话选择。
            </div>
            <div class="shared-summary">
              <div><b>{{ desk.shared.filter((item) => visibleShared(item) && item.kind !== '稿件').length }}</b><span>共享资料</span></div>
              <div><b>{{ desk.shared.filter((item) => visibleShared(item) && item.kind === '稿件').length }}</b><span>共享产物</span></div>
            </div>
            <div class="section-title">
              <strong>共享资料</strong
              ><button
                class="link"
                type="button"
                @click="
                  modal = 'materials';
                  search = '';
                "
              >
                ＋ 添加资料
              </button>
            </div>
            <div v-if="!desk.shared.filter(visibleShared).length" class="empty">
              还没有共享资料。<br />选择资料后可保存到工作台。
            </div>
            <article v-for="item in desk.shared.filter(visibleShared)" :key="item.id" class="shared-note-card">
              <button class="shared-note-title list-card" type="button" @click="openShared(item)">{{ item.name }}</button>
              <p>{{ item.content }}</p>
              <div class="shared-note-meta">{{ materialVersionLabel(item) }} · {{ item.kind }} · {{ materialProvenanceLabel(item) }}</div>
              <div class="shared-note-actions"><button class="link" type="button" @click="openShared(item)">查看 / 使用 ↗</button></div>
            </article>
            <section class="shared-role-data">
              <h3>{{ roleNames[desk.role] }}岗位数据集</h3>
              <p>{{ desk.role === 'research' ? '演示集 · 3 条重要变化 · 全部内容为虚构样例' : '岗位场景中的数据为演示样例，选择后可在本次提问中使用。' }}</p>
              <button class="link" type="button" @click="setTab(desk.role === 'research' ? 'industry' : desk.role === 'advisor' ? 'customers' : desk.role === 'banking' ? 'project' : 'reports')">{{ desk.role === 'research' ? `查看 ${industryItems.length} 条岗位记录 ↗` : '查看岗位数据 ↗' }}</button>
            </section>
            <button class="outline" type="button" @click="modal = 'materials'; search = ''">选择资料用于本次提问 →</button>
            <p class="demo-note">不同工作台的数据相互独立。资料明确选择后才会带入本次提问。</p></template
          >
          <AdvisorVisits
            v-else-if="session.tab === 'advisor-todos' && props.advisorProjectReady && desk.workspaceId"
            :key="session.id"
            :workspace-id="desk.workspaceId"
            :refresh-key="props.finishedReplyId"
            mode="todos"
            @prompt="fillPrompt"
          />
          <template v-else-if="session.tab === 'evidence'"
          >
            <AdvisorVisits
              v-if="props.advisorProjectReady && desk.workspaceId"
              :key="session.id"
              :workspace-id="desk.workspaceId"
              :session-id="session.kimiSessionId"
              :evidence-request="currentAdvisorEvidenceRequest"
              :refresh-key="props.finishedReplyId"
              mode="evidence"
              @prompt="fillPrompt"
            />
            <ListPager label="证据" v-bind="evidencePage.pager" @change="changePage('evidencePage', $event)" />
            <div v-if="!props.advisorProjectReady && !evidenceMaterials.length && !props.sentMarket.length" class="empty">
              在行情图或资料详情中，<br />明确选择材料后，<br />可在这里查看选材。
            </div>
            <div v-if="props.sentMarket.length && evidencePage.first.length" class="artifact-heading">本次待发送</div>
            <div v-for="item in evidencePage.first" :key="JSON.stringify([item.id, item.version, item.content])" class="info-card evidence-card">
              <span class="meta">{{ item.kind }} · {{ materialProvenanceLabel(item) }}</span>
              <h3>{{ evidenceTitle(item) }}</h3>
              <p>{{ evidenceDescription(item) }}</p>
              <div class="evidence-actions">
                <button class="link" type="button" @click="showSource(item, 'evidence')">查看原始记录 ↗</button>
                <button
                  class="evidence-remove"
                  type="button"
                  aria-label="移除"
                  :title="`移除${item.name}`"
                  @click="
                    slots.conversation ? emit('removeMaterial', item) : session.materials = session.materials.filter((entry) => entry.id !== item.id)
                  "
                >×</button>
              </div>
            </div>
            <div v-if="evidencePage.second.length" class="artifact-heading">本会话已发送的资料</div>
            <div v-for="item in evidencePage.second" :key="item.id + item.version + item.content" class="info-card evidence-card sent-market">
              <span class="meta">{{ materialProvenanceLabel(item) }} · 已发送</span>
              <h3>{{ item.name }}</h3>
              <p>{{ item.content.length > 150 ? item.content.slice(0, 150) + '…' : item.content }}</p>
              <button class="link" type="button" @click="showSource(item, 'evidence')">查看原始记录 ↗</button>
            </div></template
          >
          <template v-else-if="editingArtifact">
            <div class="artifact-view-bar">
              <button type="button" class="link" @click="session.artifactMode = 'list'">← 返回列表</button>
              <div class="draft-controls">
                <label v-if="!previewDraft"><input v-model="livePreview" type="checkbox" />实时预览</label>
                <button type="button" class="markdown-toggle" @click="togglePreview">{{ previewDraft ? '编辑' : '完成编辑' }}</button>
              </div>
            </div>
              <h2>
                {{
                  selectedDraft?.name ?? (desk.role === 'research' ? '晨会简报' : '客户回访草稿')
                }}
              </h2>
              <div v-if="newerSharedDraft" class="draft-update" role="status">
                <span>工作台已有新版（{{ newerSharedDraft.version }}），当前修改会保留。</span>
                <div><button class="link" type="button" @click="showSource(newerSharedDraft, 'artifacts')">查看新版 ↗</button><button class="link" type="button" :disabled="!session.draft" @click="saveDraft(true)">另存一份 ↗</button></div>
              </div>
              <div class="doc-toolbar">
                <span
                  >{{ draftSaved ? '已保存到工作台' : selectedDraft?.savedRevision ? '有未共享的修改' : '未共享' }} · {{ selectedDraft?.sourceKind === 'model' ? '模型生成' : '演示' }}
                  <template v-if="session.draftBase"
                    >· 基于第 {{ session.draftBase }} 版</template
                  ></span
                ><button type="button" :disabled="!session.draft" :title="!session.draft ? '请先输入正文' : undefined" @click="saveDraft()">保存到工作台</button><button class="export-word" type="button" :disabled="!session.draft" :title="!session.draft ? '请先输入正文' : undefined" @click="exportDraft">导出 Word ↓</button>
              </div>
              <button v-if="slots.conversation && desk.role === 'research' && selectedDraft && session.draft" type="button" class="link" @click="reviewCurrentDraft">核查此稿与出处 ↗</button>
              <p v-for="message in auditWarnings" :key="message" class="error" role="alert">待核实 · {{ message }}</p>
              <div class="draft-content" :class="{ 'live-preview': !previewDraft && livePreview }">
                <textarea
                  v-show="!previewDraft"
                  ref="editor"
                  :key="session.activeDraftId"
                  v-model="session.draft"
                  class="editor"
                  aria-label="编辑产物"
                  @input="syncDraft(session)"
                  @select="recordSelection"
                  @scroll="alignPreview"
                />
                <article v-if="previewDraft || livePreview" :key="'preview-' + session.activeDraftId" ref="draftPreview" class="markdown-preview" aria-label="产物预览">
                  <Markdown v-if="session.draft.trim()" :text="session.draft" />
                  <p v-else class="empty">暂无正文</p>
                </article>
              </div>
              <button v-if="!previewDraft" class="link" type="button" :disabled="!session.draft" :title="!session.draft ? '请先输入正文' : undefined" @click="quoteDraft">
                {{ hasSelection ? '用于本次提问 ↗' : '引用整篇 ↗' }}</button
              ><button
                v-if="session.undoDraft && session.undoDraftId === session.activeDraftId"
                class="link"
                type="button"
                @click="undoDraft"
              >
                撤销采用</button
              ><button
                v-if="selectedDraft?.originMessageId"
                class="link"
                type="button"
                @click="viewOrigin(selectedDraft.originSessionId, selectedDraft.originMessageId)"
              >
                {{ session.draftBase ? '查看初稿生成对话 ↗' : '查看生成对话 ↗' }}
              </button>
              <div v-if="selectedDraft?.sources?.length" class="draft-sources">
                <div class="meta">本稿出处</div>
                <button
                  v-for="source in selectedDraft.sources"
                  :key="`${source.id}-${source.version}`"
                  class="link"
                  type="button"
                  @click="showSource(source, 'artifacts')"
                >
                  查看出处：{{ source.name }} · {{ source.version }} · {{ materialProvenanceLabel(source) }} ↗
                </button>
              </div>
              <p v-else class="demo-note">{{ selectedDraft?.sourceKind === 'model' ? '出处待核实：尚未识别实际引用的资料。' : '本稿没有记录演示出处。' }}</p>
              <p class="demo-note">{{ selectedDraft?.sourceKind === 'model' ? '模型生成内容需人工核对。' : '演示稿件。' }}</p>
              <p class="artifact-sharing-note">保存到工作台后{{ session.customer ? '同客户共享' : '本台共享' }}。</p>
          </template>
          <template v-else>
            <div class="section-title">
              <strong>产物</strong>
              <div v-if="slots.conversation && (!completedReplies.length || replyChoices.length)" class="reply-picker" @keydown.esc.stop="closePicker">
                <button ref="buildButton" type="button" class="outline build-draft" :disabled="!replyChoices.length"
                  :aria-expanded="replyPicker" @click="chooseReply">
                  ＋ 从回复建稿
                </button>
                <template v-if="replyPicker">
                  <button type="button" class="reply-dismiss" aria-label="关闭回复选择" @click="closePicker"></button>
                  <section class="reply-options" aria-label="选择未成稿的回复">
                    <div class="section-title"><strong>选择未成稿的回复</strong><button type="button" class="link" @click="closePicker">取消</button></div>
                    <button v-for="reply in replyChoices" :key="reply.turnId" type="button" class="list-card" @click="buildReplyDraft(reply)">
                      <span><b>{{ reply.text.slice(0, 100) }}</b>
                        <small>{{ reply.completedAt ? new Date(reply.completedAt).toLocaleString() : '已完成' }}</small>
                      </span>
                      <em>建稿</em>
                    </button>
                  </section>
                </template>
              </div>
            </div>
            <AdvisorFollowups
              v-if="props.advisorProjectReady && desk.workspaceId"
              :key="session.id"
              :workspace-id="desk.workspaceId"
              :refresh-key="props.finishedReplyId"
              preparations-only
            />
            <AdvisorVisits
              v-if="props.advisorProjectReady && desk.workspaceId"
              :key="session.id + ':visits'"
              :workspace-id="desk.workspaceId"
              :refresh-key="props.finishedReplyId"
              :result-id="currentAdvisorResultRequest?.id"
              mode="artifacts"
              @prompt="fillPrompt"
            />
            <p v-if="artifactError" role="alert" class="artifact-error">{{ artifactError }}</p>
            <p v-if="slots.conversation && !completedReplies.length" class="demo-note">有完整回复后即可建稿。</p>
            <input
              v-model="artifactSearch"
              @input="changePage('artifactPage', 1)"
              class="search"
              placeholder="按稿名搜索"
              aria-label="搜索稿件"
            />
            <ListPager label="产物" v-bind="artifactPage.pager" @change="changePage('artifactPage', $event)" />
            <div v-if="artifactPage.first.length || !artifactPage.pager.total" class="artifact-heading">本会话草稿</div>
            <button
              v-for="draft in artifactPage.first"
              :key="draft.id"
              class="list-card"
              type="button"
              @click="openDraft(draft.id)"
            >
              <span>
                <b>{{ draft.name }}</b>
                <small v-if="visibleDrafts.some(other => other.id !== draft.id && other.name === draft.name)" class="draft-excerpt">
                  {{ draft.content.trim().slice(0, 100) || '暂无正文' }}
                </small>
                <small>
                  {{ draft.sourceKind === 'model' ? '模型生成' : '演示草稿' }} · 创建于 {{ new Date(draft.created).toLocaleString() }}
                  <template v-if="draft.draftBase">· 基于第 {{ draft.draftBase }} 版</template>
                </small>
                <small v-if="savedDraftVersion(draft)">最近保存 {{ savedDraftVersion(draft) }}</small>
              </span>
              <em>查看 ↗</em>
            </button>
            <div v-if="!artifactPage.pager.total" class="empty">
              {{ artifactSearch ? '没有匹配的本会话草稿。' : '本会话还没有稿件。' }}
            </div>
            <div v-if="artifactPage.second.length || !artifactPage.pager.total" class="artifact-heading">工作台已共享</div>
            <div v-for="group in artifactPage.second" :key="group.id">
              <button v-for="item in group.versions.slice(0, 1)" :key="item.id" class="list-card" type="button" @click="showSource(item, 'artifacts')">
                <span><b>{{ item.name }}</b><small>{{ item.version }}</small></span><em>查看 ↗</em>
              </button>
              <details v-if="group.versions.length > 1" class="past-versions">
                <summary>历史版本（{{ group.versions.length - 1 }}）</summary>
                <button v-for="item in group.versions.slice(1)" :key="item.id" type="button" class="list-card" @click="showSource(item, 'artifacts')">
                  <span>{{ item.version }}</span><em>查看 ↗</em>
                </button>
              </details>
            </div>
            <div v-if="!artifactPage.pager.total" class="empty">
              {{ artifactSearch ? '没有匹配的共享稿件。' : '暂无共享稿件。' }}
            </div>
            <button v-if="!session.drafts.length && !sharedArtifactCount && actions[0]" class="outline artifact-start" type="button" @click="fillPrompt(actions[0].prompt)">
              {{ desk.role === 'research' ? '根据已选行情准备一份晨会简报' : actions[0].title }} →
            </button>
          </template>
        </div>
      <div v-if="sourceDetail" class="modal-backdrop source-backdrop" @click.self="returnSource">
        <section ref="sourceDialog" class="modal source-modal detail" role="dialog" aria-modal="true" aria-labelledby="source-title" @keydown.esc.stop="returnSource" @keydown.tab="trapSourceFocus">
          <header class="source-modal-head">
            <h2 id="source-title">{{ sourceDetail.name }}</h2>
            <button type="button" :aria-label="returnTo === 'artifacts' ? '返回简报' : returnTo === 'market' ? '返回行情' : '返回'" @click="returnSource">×</button>
          </header>
          <div class="source-modal-body">
            <p class="source-meta">{{ sourceDetail.kind }} · {{ materialProvenanceLabel(sourceDetail) }} · {{ materialVersionLabel(sourceDetail) }}</p>
            <button type="button" class="markdown-toggle" :aria-pressed="previewSource" @click="previewSource = !previewSource">
              {{ previewSource ? '查看原文' : 'Markdown 预览' }}
            </button>
            <div v-if="previewSource" class="markdown-preview" aria-label="资料预览"><Markdown :text="sourceDetail.content" /></div>
            <div v-else class="source-paper"><p>{{ sourceDetail.content }}</p></div>
            <div class="source-actions">
              <button class="link" type="button" @click="addMaterial(sourceDetail)">用于本次提问 ↗</button>
              <button class="link" type="button" @click="saveMaterial(sourceDetail)">保存到工作台</button>
              <button v-if="sourceDetail.kind === '稿件'" class="link" type="button" @click="editShared(sourceDetail)">编辑为本会话草稿</button>
              <button v-if="sourceDetail.kind === '稿件' && sourceDetail.originMessageId" class="link" type="button" @click="viewOrigin(sourceDetail.originSessionId, sourceDetail.originMessageId)">查看初稿生成对话 ↗</button>
              <button v-if="sourceDetail.kind === '公告' && desk.role === 'research'" class="outline" type="button" @click="openMarketFromSource">查看该证券行情 →</button>
            </div>
          </div>
        </section>
      </div>
      </aside>
      </Teleport>
    </template>

    <div v-if="modal" class="modal-backdrop" :class="{ 'create-backdrop': modal === 'create' || modal === 'settings' || modal === 'materials' }" @click.self="modal === 'materials' ? closeMaterials() : (modal = null)">
      <section ref="modalDialog" class="modal" :class="{ 'create-modal': modal === 'create' || modal === 'settings' || modal === 'materials', 'settings-modal': modal === 'settings', 'create-dialog': modal === 'create', 'materials-dialog': modal === 'materials' }" role="dialog" aria-modal="true" :aria-labelledby="modal === 'materials' ? 'materials-title' : modal === 'create' ? 'workbench-create-title' : undefined" @keydown.esc="modal === 'materials' ? closeMaterials() : modal === 'create' && (modal = null)" @keydown.tab="modal === 'materials' && trapMaterialsFocus($event)">
        <template v-if="modal === 'create'"
          ><header class="create-modal-head"><h2 id="workbench-create-title">{{ customizationBase ? '进入构建者模式' : '确认创建工作台' }}</h2><button type="button" aria-label="关闭" @click="modal = null"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg></button></header>
          <div class="create-modal-body">
            <p v-if="customizationBase">
              确认后将打开新的构建会话，基于「{{ customizationBase.title }}」<template v-if="customizationBase.source">版本 {{ customizationBase.source.revision }}</template>自定义工作台。
            </p>
            <template v-else>
            <div v-if="roleChoice" class="create-role"><span class="create-role-icon"><span v-if="blankPreset" class="preset-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" /></svg></span><template v-else>{{ roleDetails[roleChoice].symbol }}</template></span><div><h3>{{ blankPreset ? '默认工作台' : roleNames[roleChoice] }}</h3><p>{{ blankPreset ? '适合日常问答、资料整理和文档撰写。' : roleDetails[roleChoice].description }}</p></div></div>
            <label>工作台名称<input ref="deskNameInput" v-model="deskName" maxlength="30" /></label>
            <p class="meta create-note">确认后自动创建专属目录、项目和第一个对话。</p>
            </template>
            <p v-if="props.createError" class="error" role="alert">{{ props.createError }}</p>
            <footer>
              <button type="button" @click="modal = null">取消</button
              ><button class="primary" type="button" :disabled="props.creatingWorkbench" @click="confirmCreate">
                {{ customizationBase ? (props.creatingWorkbench ? '正在打开构建者…' : '确认进入构建者') : (props.creatingWorkbench ? '正在创建工作台…' : '确认创建并进入对话 →') }}
              </button>
            </footer>
          </div></template
        ><template v-else-if="modal === 'workbench-hub'">
          <h2>工作台 Hub</h2>
          <p class="subtle">工作台的发布、分发和集中管理待实施。</p>
          <footer><button type="button" @click="modal = null">关闭</button></footer>
        </template><template v-else-if="modal === 'rename-session'">
          <h2>重命名对话</h2>
          <label>对话名称<input v-model="tempSessionName" maxlength="60" autofocus @keydown.enter.prevent="saveSessionName" /></label>
          <footer><button type="button" @click="modal = null">取消</button><button class="primary" type="button" :disabled="!tempSessionName.trim()" @click="saveSessionName">保存</button></footer>
        </template><template v-else-if="modal === 'settings'"
          ><header class="create-modal-head"><h2>布置工作台</h2><button type="button" aria-label="关闭" @click="modal = null"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg></button></header>
          <div class="create-modal-body settings-body">
            <p>为「{{ desk?.name }}」设置常用布局。</p>
            <label class="settings-name">工作台名称<input v-model="tempName" maxlength="30" /></label>
            <label v-if="desk?.role === 'research'" class="settings-row"><span><strong>关注组热力图</strong><small>显示各只自选股相对前收的涨跌</small></span><input v-model="tempHeatmap" type="checkbox" /></label>
            <label class="settings-row"><span><strong>设为默认工作台</strong><small>无法恢复上次会话时，优先进入这张工作台</small></span><input v-model="tempDefault" type="checkbox" /></label>
            <p v-if="settingsNameConflict" class="error" role="alert">已有同名工作台，请换一个名称。</p>
            <footer><button class="primary" type="button" :disabled="settingsNameConflict" @click="saveSettings">保存设置</button></footer>
          </div></template
        ><template v-else-if="modal === 'conflict'"
          ><h2>工作台已有新版</h2>
          <p>当前草稿保留了你的修改。可以查看新版，或将自己的修改另存为一份稿件。</p>
          <footer>
            <button
              type="button"
              @click="
                modal = null;
                conflictingVersion && showSource(conflictingVersion, 'artifacts');
              "
            >
              查看新版</button
            ><button class="primary" type="button" @click="saveDraft(true)">另存为一份稿件</button>
          </footer></template
        ><template v-else-if="modal === 'suggestion-conflict'"
          ><h2>这段文字已修改</h2>
          <p>当前段落：{{ session?.draft.split('\n')[conflictingSuggestion?.paragraph ?? 0] }}</p>
          <p>演示建议：{{ conflictingSuggestion?.replacement }}</p>
          <footer>
            <button type="button" @click="modal = null">保留我的修改</button
            ><button
              class="primary"
              type="button"
              @click="conflictingSuggestion && adoptSuggestion(conflictingSuggestion, true)"
            >
              用建议替换当前段
            </button>
          </footer></template
        ><template v-else-if="modal === 'materials'"
          ><header class="create-modal-head"><h2 id="materials-title">选择资料</h2><button type="button" aria-label="关闭" @click="closeMaterials()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg></button></header>
          <div class="create-modal-body materials-body"><p>选择后用于当前会话；资料来源以条目标签为准。</p>
          <button class="link" type="button" @click="modal = 'paste-report'">粘贴报告正文</button
          ><input v-model="search" class="search" placeholder="搜索资料" />
          <div class="modal-list">
            <p v-if="!filteredMaterials.length" class="materials-empty" role="status">没有找到匹配的资料。</p>
            <div v-for="item in filteredMaterials" :key="item.id" class="modal-item">
              <button
                type="button"
                @click="
                  showSource(item, session?.tab ?? 'shared');
                  modal = null;
                "
              >
                {{ item.name }}<small>{{ item.kind }} · {{ materialVersionLabel(item) }} · {{ materialProvenanceLabel(item) }}</small></button
              ><button
                type="button"
                @click="
                  addMaterial(item);
                "
              >
                选择
              </button>
            </div>
          </div>
          <footer>
            <button type="button" @click="closeMaterials()">关闭</button>
          </footer></div></template
        ><template v-else-if="modal === 'paste-report'"
          ><h2>粘贴报告正文</h2>
          <p>粘贴的内容由用户提供，发送前可调整；请自行核对来源。</p>
          <textarea
            v-model="reportText"
            class="editor"
            aria-label="报告正文"
            placeholder="在此粘贴待检查报告"
          />
          <footer>
            <button type="button" @click="modal = 'materials'">返回</button
            ><button class="primary" type="button" @click="usePastedReport">用于本次提问</button>
          </footer></template
        ><template v-else-if="modal === 'skills'"
          ><h2>选择技能</h2>
          <p>演示技能 · 仅用于本次提问</p>
          <input v-model="search" class="search" placeholder="搜索技能" />
          <div class="modal-list">
            <div v-if="actions.some((item) => item.title.includes(search))" class="meta">
              本岗位常用
            </div>
            <button
              v-for="action in actions.filter((item) => item.title.includes(search))"
              :key="action.title"
              class="skill"
              type="button"
              @click="selectSkill(action.title)"
            >
              {{ action.title }} <small>{{ action.detail }}</small>
            </button>
            <div v-if="otherSkills.some((item) => item.title.includes(search))" class="meta">
              其他可用演示技能
            </div>
            <button
              v-for="skill in otherSkills.filter((item) => item.title.includes(search))"
              :key="skill.title"
              class="skill"
              type="button"
              @click="selectSkill(skill.title)"
            >
              {{ skill.title }} <small>{{ skill.detail }}</small>
            </button>
          </div>
          <footer>
            <button type="button" @click="modal = null">关闭</button>
          </footer></template
        >
      </section>
    </div>
  </main>
</template>

<style scoped src="../components/chat/conversation-layout.css"></style>
<style scoped src="./workbench.css"></style>
