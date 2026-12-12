<script setup lang="ts">
import { workbenchRecommendations } from './recommendations';
import { computed, nextTick, onMounted, onUnmounted, ref, useSlots, watch } from 'vue';
import quotes from './quotes.json';
import { createRealReplyDraft, materialProvenanceLabel, materialVersionLabel, type RealReplyCandidate } from './real-session';
import {
  activeDesk,
  activeSession,
  createDesk,
  makeId,
  openSession,
  roleNames,
  securities,
  storageError,
  selectCustomer,
  type DemoMode,
  type Material,
  type QueuedPrompt,
  type Role,
  type Session,
  type Suggestion,
  type Tab,
} from './state';

const props = withDefaults(defineProps<{ realReplies?: RealReplyCandidate[]; queuePaused?: boolean; queueStorageFailed?: boolean; reportError?: string; creatingWorkbench?: boolean; createError?: string; realSessionTitle?: string }>(), { realReplies: () => [], queuePaused: false, queueStorageFailed: false, reportError: '', creatingWorkbench: false, createError: '', realSessionTitle: '' });
const emit = defineEmits<{ taskPrompt: [prompt: string]; selectMaterial: [material: Material]; resumeQueue: []; createWorkbench: [role: Role, name: string]; bindLegacyWorkbench: []; renameSession: [session: Session, title: string] }>();
const slots = useSlots();
const desk = computed(activeDesk);
const session = computed(activeSession);
const roleChoice = ref<Role | null>(null);
watch(() => securities.selecting, (selecting) => { if (!selecting) modal.value = null; });
const deskName = ref('');
const modal = ref<
  | 'create'
  | 'settings'
  | 'rename-session'
  | 'materials'
  | 'skills'
  | 'conflict'
  | 'suggestion-conflict'
  | 'paste-report'
  | null
>(null);
const search = ref('');
const reportText = ref('');
const selectedStock = ref('宁德时代');
const period = ref('20D');
const selectedDate = ref('2026-12-09');
const compare = ref(false);
const compareFirst = ref('宁德时代');
const compareSecond = ref('贵州茅台');
const compareStart = ref('2026-11-12');
const compareEnd = ref('2026-12-09');
const selectedAnnouncement = ref('');
const linkedAnnouncement = ref<Material | null>(null);
const sourceDetail = ref<Material | null>(null);
const returnTo = ref<Tab>('industry');
const panelHidden = ref(false);
let lastViewportWidth = window.innerWidth;
function protectConversationOnResize(): void {
  const width = window.innerWidth;
  if (width < 1050 && width < lastViewportWidth) panelHidden.value = true;
  lastViewportWidth = width;
}
onMounted(() => {
  if (slots.conversation && window.innerWidth < 1050) panelHidden.value = true;
  window.addEventListener('resize', protectConversationOnResize);
});
onUnmounted(() => window.removeEventListener('resize', protectConversationOnResize));
const showClients = ref(false);
const artifactSearch = ref('');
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
const conflictingVersion = ref<Material | null>(null);
const conflictingSuggestion = ref<Suggestion | null>(null);
const originReturn = ref<{
  sessionId: string;
  draftId?: string;
  source: Material | null;
  position: number;
} | null>(null);
function saveView(current: Session): void {
  current.view = {
    source: sourceDetail.value,
    returnTab: returnTo.value,
    announcement: selectedAnnouncement.value,
    announcementSource: linkedAnnouncement.value,
    panelHidden: panelHidden.value,
    stock: selectedStock.value,
    date: selectedDate.value,
    period: period.value,
    compare: compare.value,
    compareFirst: compareFirst.value,
    compareSecond: compareSecond.value,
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
    panelHidden.value = saved?.panelHidden ?? false;
    selectedStock.value = saved?.stock ?? '宁德时代';
    selectedDate.value = saved?.date ?? '2026-12-09';
    period.value = saved?.period ?? '20D';
    compare.value = saved?.compare ?? false;
    compareFirst.value = saved?.compareFirst ?? '宁德时代';
    compareSecond.value = saved?.compareSecond ?? '贵州茅台';
    compareStart.value = saved?.compareStart ?? '2026-11-12';
    compareEnd.value = saved?.compareEnd ?? '2026-12-09';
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
    panelHidden,
    selectedStock,
    selectedDate,
    period,
    compare,
    compareFirst,
    compareSecond,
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

const stocks = [
  {
    name: '宁德时代',
    code: '300750',
    price: '280.12',
    change: '+0.05%',
    start: '279.97',
    trend: [25, 35, 27, 42, 39, 48, 43, 55, 51, 58, 62, 59, 67, 64, 72, 68, 78, 73, 81, 76],
  },
  {
    name: '贵州茅台',
    code: '600519',
    price: '1498.80',
    change: '+4.52%',
    start: '1434.01',
    trend: [26, 30, 28, 35, 39, 33, 40, 45, 43, 49, 46, 54, 57, 52, 61, 66, 62, 69, 73, 80],
  },
  {
    name: '比亚迪',
    code: '002594',
    price: '95.46',
    change: '-0.82%',
    start: '96.25',
    trend: [76, 70, 73, 69, 71, 62, 65, 58, 61, 54, 56, 51, 48, 53, 44, 46, 39, 42, 36, 33],
  },
];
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
    last: '上次沟通希望了解本期资产变化。',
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
    id: 'report',
    provenance: 'demo',
    name: '新能源行业研究报告样稿',
    version: 'v1',
    kind: '文件',
    content: '研究报告演示样稿：营收由 2.00 亿元增长至 2.40 亿元，文中标记增长 25%。',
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
  ['比亚迪', '经营数据更新', '利润变化', '本地构造的虚构样例：样例季度营业收入由 100.00 亿元增加至 110.00 亿元，增幅为 10.00%。该数据不代表公司实际披露。'],
  ['宁德时代', '重大合同公告', '重大合同'],
  ['亿纬锂能', '产线扩建公告', '扩建计划', '本地构造的虚构样例：拟增加年产能 10 GWh，计划于 2028 年底投产，时间和产能均待核实。该数据不代表公司实际披露。'],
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
      id: `industry-${name}`,
      provenance: 'demo',
      name: `${name} ${title}`,
      version: `v1 · 2026-12-10 · ${status}`,
      kind: '公告',
      security: name,
      content: sample || `${name}的${title}。本条为本地构造的虚构演示资料，供页面操作使用。`,
    }
  );
});
const allMaterials = [...announcements, ...industryItems];
const stock = computed(
  () =>
    stocks.find((item) => item.name === selectedStock.value) ?? {
      name: selectedStock.value,
      code: '—',
      price: '—',
      change: '—',
      start: '—',
      trend: [],
    }
);
const records = computed(
  () =>
    (
      quotes as Record<
        string,
        {
          date: string;
          open: number;
          high: number;
          low: number;
          close: number;
          volume: number;
        }[]
      >
    )[selectedStock.value] ?? []
);
const selectedRecord = computed(
  () => records.value.find((item) => item.date === selectedDate.value) ?? records.value.at(-1)
);
const priceRange = computed(() => ({
  low: Math.min(...records.value.map((item) => item.low)),
  high: Math.max(...records.value.map((item) => item.high)),
}));
function candleStyle(high: number, low: number): { top: string; height: string } {
  const span = priceRange.value.high - priceRange.value.low || 1;
  return {
    top: `${(100 * (priceRange.value.high - high)) / span}%`,
    height: `${Math.max(2, (100 * (high - low)) / span)}%`,
  };
}
const comparison = computed(() =>
  [compareFirst.value, compareSecond.value].map((name) => {
    const history = (quotes as Record<string, { date: string; close: number }[]>)[name] ?? [];
    const start = history.find((point) => point.date === compareStart.value);
    const end = history.find((point) => point.date === compareEnd.value);
    const valid = start && end && compareStart.value <= compareEnd.value;
    return {
      name,
      start: valid ? start.close.toFixed(2) : '—',
      end: valid ? end.close.toFixed(2) : '—',
      change: valid ? `${((end.close / start.close - 1) * 100).toFixed(2)}%` : '暂无区间数据',
    };
  })
);
const customer = computed(() => customers.find((item) => item.name === session.value?.customer));
const tabs = computed<{ id: Tab; label: string }[]>(() => [
  ...(desk.value?.role === 'research'
    ? [{ id: 'industry' as const, label: '行业情报' }]
    : desk.value?.role === 'advisor' ? [{ id: 'customers' as const, label: '客户' }]
    : desk.value?.role === 'banking' ? [{ id: 'project' as const, label: '项目资料' }]
    : desk.value?.role === 'sales' ? [{ id: 'reports' as const, label: '研报' }] : []),
  ...(desk.value?.role === 'research' ? [{ id: 'market' as const, label: '行情' }] : []),
  { id: 'shared', label: '共享' },
  { id: 'evidence', label: '证据' },
  { id: 'artifacts', label: '产物' },
]);
const actions = computed(() => {
  const role = desk.value?.role;
  if (!role) return [];
  const items = workbenchRecommendations[role].items;
  return role === 'advisor'
    ? [...items.map((item, index) => ({ ...item, title: index === 0 ? '准备客户回访' : '解释账户变化' })), { title: '整理今日待办', detail: '按回访原因梳理今日工作', prompt: '请整理今日回访和待办事项。' }]
    : items;
});
const projectSamples: Material[] = [
  { id: 'project-licence', name: '营业执照', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 1 份，已登记 1 份。' },
  { id: 'project-audit', name: '财务审计报告', version: '2025 年度 · 示例', kind: '文件', provenance: 'demo', content: '演示项目：2025 年度报告已登记 1 份。' },
  { id: 'project-contracts', name: '前十大客户合同', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 10 份，已登记 8 份，还缺合同 09 和合同 10。' },
  { id: 'project-signatures', name: '股东签字文件', version: '示例', kind: '文件', provenance: 'demo', content: '演示项目：应交 1 套，当前尚未登记。' },
];
const salesSamples: Material[] = [
  { id: 'sales-weekly', name: '先进制造行业周报', version: 'v2 · 示例', kind: '文件', provenance: 'demo', content: '演示材料：已发布，样例客户景明基金可分发。' },
  { id: 'sales-energy', name: '新能源产业链跟踪', version: 'v1 · 示例', kind: '文件', provenance: 'demo', content: '演示材料：已发布，样例客户景明基金可分发。' },
  { id: 'sales-note', name: '重点公司内部调研笔记', version: '内部草稿 · 示例', kind: '文件', provenance: 'demo', content: '演示材料：标记为限内部使用。' },
];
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
const canShowArtifact = computed(
  () =>
    Boolean(session.value?.draft) &&
    (!artifactSearch.value ||
      (selectedDraft.value?.name ?? '晨会简报 回访草稿').includes(artifactSearch.value))
);

function chooseRole(role: Role): void {
  roleChoice.value = role;
  deskName.value = `${roleNames[role]}工作台`;
  modal.value = 'create';
}
function confirmCreate(): void {
  if (!roleChoice.value) return;
  if (slots.conversation) {
    emit('createWorkbench', roleChoice.value, deskName.value.trim() || `${roleNames[roleChoice.value]}工作台`);
    return;
  }
  createDesk(roleChoice.value, deskName.value);
  modal.value = null;
  void nextTick(() => composer.value?.focus());
}
function fillPrompt(prompt: string): void {
  if (!session.value) return;
  if (slots.conversation) {
    emit('taskPrompt', prompt);
    return;
  }
  session.value.input = [prompt, session.value.input].filter(Boolean).join('\n\n');
  void nextTick(() => composer.value?.focus());
}
function setTab(tab: Tab): void {
  if (session.value) session.value.tab = tab;
  sourceDetail.value = null;
  panelHidden.value = false;
}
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
function addMaterial(material: Material): void {
  if (slots.conversation) {
    emit('selectMaterial', { ...material });
    modal.value = null;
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
  if (material.kind === '文件') clearMissingReport(session.value);
}
function selectMarket(): void {
  const record = selectedRecord.value;
  if (!record) return;
  addMaterial({
    id: `market-${stock.value.code}-${record.date}`,
    provenance: 'demo',
    name: `${stock.value.name} ${record.date}`,
    version: '示例行情 · 不复权',
    kind: '行情',
    content: `${stock.value.code} ${record.date} 开 ${record.open} 高 ${record.high} 低 ${record.low} 收 ${record.close} CNY`,
  });
}
function showSource(material: Material, from: Tab): void {
  savedPosition.value = editor.value?.selectionStart ?? 0;
  sourceDetail.value = material;
  returnTo.value = from;
  panelHidden.value = false;
}
function openMarketFromSource(): void {
  if (!sourceDetail.value || !session.value) return;
  announcementScroll.value = panelBody.value?.scrollTop ?? 0;
  selectedAnnouncement.value = sourceDetail.value.name;
  linkedAnnouncement.value = { ...sourceDetail.value };
  selectedStock.value = sourceDetail.value.security ?? sourceDetail.value.name;
  sourceDetail.value = null;
  session.value.tab = 'market';
}
function returnAnnouncement(): void {
  const announcement =
    linkedAnnouncement.value ??
    allMaterials.find((item) => item.name === selectedAnnouncement.value);
  if (!announcement) return;
  sourceDetail.value = announcement;
  panelHidden.value = false;
  selectedAnnouncement.value = '';
  linkedAnnouncement.value = null;
  void nextTick(() => {
    if (panelBody.value) panelBody.value.scrollTop = announcementScroll.value;
  });
}
function returnSource(): void {
  const target = returnTo.value;
  sourceDetail.value = null;
  if (session.value) session.value.tab = target;
  if (target === 'artifacts')
    void nextTick(() => {
      editor.value?.focus();
      editor.value?.setSelectionRange(savedPosition.value, savedPosition.value);
    });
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
    if (primary && idle) current.tab = 'artifacts';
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
  if (!draft) return;
  syncDraft(current);
  current.activeDraftId = draft.id;
  current.draft = draft.content;
  if (draft.draftOrigin) current.draftOrigin = draft.draftOrigin;
  else delete current.draftOrigin;
  if (draft.draftBase) current.draftBase = draft.draftBase;
  else delete current.draftBase;
  setTab('artifacts');
}
function importRealReply(reply: RealReplyCandidate): void {
  if (!session.value) return;
  const draft = createRealReplyDraft(session.value, reply);
  if (draft) openDraft(draft.id);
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
    ...(selectedDraft.value?.sourceKind === 'model' ? { provenance: 'model' as const } : {}),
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
  current.activeDraftId = draftId;
  current.draft = item.content;
  current.draftOrigin = item.artifactId ?? item.id;
  current.draftBase = item.revision ?? 1;
  sourceDetail.value = null;
  session.value.tab = 'artifacts';
}
function adoptSuggestion(suggestion: Suggestion, force = false): void {
  if (!session.value) return;
  if (suggestion.draftId && session.value.activeDraftId !== suggestion.draftId) {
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
    position: editor.value?.selectionStart ?? savedPosition.value,
  };
  openSession(desk.value, target);
  void nextTick(() => {
    panelHidden.value = true;
    document.getElementById(originMessageId)?.scrollIntoView?.({ block: 'center' });
  });
}
function returnToDraft(): void {
  const saved = originReturn.value;
  const target = desk.value?.sessions.find((item) => item.id === saved?.sessionId);
  if (!saved || !target || !desk.value) return;
  openSession(desk.value, target);
  void nextTick(() => {
    if (saved.draftId) openDraft(saved.draftId);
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
  });
  reportText.value = '';
  modal.value = null;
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
  tempSessionName.value = session.value.name === '新对话' && props.realSessionTitle ? props.realSessionTitle : session.value.name;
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
  modal.value = 'settings';
}
function saveSettings(): void {
  if (!desk.value) return;
  if (tempName.value.trim()) desk.value.name = tempName.value.trim();
  desk.value.heatmap = tempHeatmap.value;
  modal.value = null;
}
function chooseClient(name: string, prompt = false): void {
  if (!desk.value) return;
  selectCustomer(desk.value, name);
  showClients.value = false;
  if (prompt) fillPrompt('请解释本期账户变化并列出待核实项。');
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
function openQuote(item: Material): void {
  if (item.quotedDraftId && session.value?.activeDraftId !== item.quotedDraftId) {
    openDraft(item.quotedDraftId);
  }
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
  <main class="workbench" aria-label="证券工作台演示">
    <section v-if="securities.selecting || !desk || !session" class="presets-shell">
      <header class="preset-page-head">
        <div><span>华泰研序</span><span> / </span><strong>工作台</strong></div>
        <button v-if="desk && session" type="button" @click="securities.selecting = false">回到对话 →</button>
      </header>
      <div class="presets">
        <p v-if="storageError" class="error" role="alert">{{ storageError }}</p>
        <div class="eyebrow">按岗位开始工作</div>
        <h1>你的工作，从这里展开。</h1>
        <p class="subtle">选择一个预设，确认后在「我的工作台」中继续对话。</p>
        <div class="preset-grid">
          <button class="preset" type="button" @click="chooseRole('research')">
            <div class="preset-cover" aria-hidden="true"><span class="preset-icon"><svg viewBox="0 0 24 24"><path d="M4 19l16 0" /><path d="M4 15l4 -6l4 2l4 -5l4 4" /></svg></span><span class="preset-domain">市场与公司</span></div>
            <div class="preset-copy"><h2>证券分析师</h2><p>准备投研晨会，跟踪十家公司情报，并检查研究报告。</p><small>投研晨会 · 行业情报 · 报告检查</small><div class="preset-footer"><span>行业情报与报告检查清单</span><strong>选择预设 ↗</strong></div></div>
          </button>
          <button class="preset" type="button" @click="chooseRole('advisor')">
            <div class="preset-cover" aria-hidden="true"><span class="preset-icon"><svg viewBox="0 0 24 24"><path d="M5 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0" /><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /><path d="M21 21v-2a4 4 0 0 0 -3 -3.85" /></svg></span><span class="preset-domain">客户与账户</span></div>
            <div class="preset-copy"><h2>投资顾问</h2><p>先看该回访的客户，再用清楚的语言解释账户变化。</p><small>客户回访 · 沟通待办 · 账户解释</small><div class="preset-footer"><span>客户回访与账户说明</span><strong>选择预设 ↗</strong></div></div>
          </button>
          <button class="preset" type="button" @click="chooseRole('banking')">
            <div class="preset-cover" aria-hidden="true"><span class="preset-icon"><svg viewBox="0 0 24 24"><path d="M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8" /><path d="M14 19l2 2l4 -4" /><path d="M9 8h4" /><path d="M9 12h2" /></svg></span><span class="preset-domain">资料与核验</span></div>
            <div class="preset-copy"><h2>投行项目经理</h2><p>检查项目资料缺件，核对多份文件中的数字与出处。</p><small>演示文件夹 · 缺件检查 · 跨文件核对</small><div class="preset-footer"><span>资料检查与数据核对</span><strong>选择预设 ↗</strong></div></div>
          </button>
          <button class="preset" type="button" @click="chooseRole('sales')">
            <div class="preset-cover" aria-hidden="true"><span class="preset-icon"><svg viewBox="0 0 24 24"><path d="M3 21l18 0" /><path d="M9 8l1 0" /><path d="M9 12l1 0" /><path d="M9 16l1 0" /><path d="M14 8l1 0" /><path d="M14 12l1 0" /><path d="M14 16l1 0" /><path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16" /></svg></span><span class="preset-domain">研究与路演</span></div>
            <div class="preset-copy"><h2>机构销售</h2><p>核对研报与客户分发范围，整理路演资料。</p><small>已发布研报 · 分发范围 · 路演准备</small><div class="preset-footer"><span>路演资料清单</span><strong>选择预设 ↗</strong></div></div>
          </button>
        </div>
        <p class="subtle note">每张工作台可以开启多个对话。同台对话共享资料、证据和产物；也可以从同一预设创建不同工作台。</p>
      </div>
    </section>

    <template v-else>
      <section class="conversation">
        <p v-if="storageError" class="error" role="alert">{{ storageError }}</p>
        <p v-if="$slots.conversation && !desk.workspaceId && !desk.sessions.some((item) => item.kimiSessionId)" class="real-chat-note">
          旧工作台尚未绑定项目，原有草稿和资料会保留。
          <button type="button" class="link" :disabled="props.creatingWorkbench" @click="emit('bindLegacyWorkbench')">{{ props.creatingWorkbench ? '正在创建项目…' : '创建专属项目并绑定' }}</button>
          <span v-if="props.createError" class="error" role="alert">{{ props.createError }}</span>
        </p>
        <template v-if="$slots.conversation">
          <header class="conversation-head">
            <div><strong>{{ desk.name }}</strong><span> / {{ session.name === '新对话' && props.realSessionTitle ? props.realSessionTitle : session.name }}</span></div>
            <div class="head-actions">
              <button type="button" @click="showRenameSession">改名</button>
              <button type="button" :aria-pressed="securities.defaultDeskId === desk.id" @click="securities.defaultDeskId = desk.id">{{ securities.defaultDeskId === desk.id ? '默认' : '设为默认' }}</button>
              <button type="button" @click="panelHidden = !panelHidden">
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
          <div class="native-conversation"><slot name="conversation" /></div>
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
            ><button type="button" @click="panelHidden = !panelHidden">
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
                desk.role === 'research' ? '晨会 · 行业 · 公司' : '客户回访 · 账户服务'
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
                desk.role === 'research'
                  ? '行情与公司公告为本地演示样例。'
                  : '客户、沟通记录和账户金额均为虚构演示样例。'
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

      <aside v-if="!panelHidden" class="work-panel" aria-label="工作台右栏">
        <header class="panel-head">
          <div>
            <strong>{{ roleNames[desk.role] }}工作台</strong
            ><small>{{ desk.name }} · 演示数据</small>
          </div>
          <div class="panel-tools">
            <button type="button" aria-label="布置当前工作台" @click="showSettings">⊞</button
            ><button type="button" aria-label="关闭工作台右栏" @click="panelHidden = true">
              ×
            </button>
          </div>
        </header>
        <nav class="tabs" aria-label="工作台内容">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            :class="{ active: session.tab === tab.id && !sourceDetail }"
            @click="setTab(tab.id)"
          >
            {{ tab.label }}
          </button>
        </nav>
        <div ref="panelBody" class="panel-body">
          <template v-if="sourceDetail"
            ><button class="back" type="button" @click="returnSource">
              ←
              {{
                returnTo === 'artifacts' ? '返回简报' : returnTo === 'market' ? '返回行情' : '返回'
              }}
            </button>
            <div class="detail">
              <span class="meta"
                >{{ sourceDetail.kind }} · {{ materialProvenanceLabel(sourceDetail) }} · {{ materialVersionLabel(sourceDetail) }}</span
              >
              <h2>{{ sourceDetail.name }}</h2>
              <p>{{ sourceDetail.content }}</p>
              <button class="link" type="button" @click="addMaterial(sourceDetail)">
                用于本次提问 ↗</button
              ><button class="link" type="button" @click="saveMaterial(sourceDetail)">
                保存到工作台</button
              ><button
                v-if="sourceDetail.kind === '稿件'"
                class="link"
                type="button"
                @click="editShared(sourceDetail)"
              >
                编辑为本会话草稿</button
              ><button
                v-if="sourceDetail.kind === '稿件' && sourceDetail.originMessageId"
                class="link"
                type="button"
                @click="viewOrigin(sourceDetail.originSessionId, sourceDetail.originMessageId)"
              >
                查看初稿生成对话 ↗</button
              ><button
                v-if="sourceDetail.kind === '公告' && desk.role === 'research'"
                class="outline"
                type="button"
                @click="openMarketFromSource"
              >
                查看该证券行情 →
              </button>
            </div></template
          >
          <template v-else-if="session.tab === 'project'">
            <div class="hero"><span class="meta">投行项目经理工作台 · 示例数据</span><h2>项目资料检查</h2><strong>2 项待补</strong><p>对照资料清单检查收件，核对合同和报表中的数字。</p></div>
            <div class="panel-actions"><button v-for="action in actions" :key="action.title" type="button" @click="fillPrompt(action.prompt)">{{ action.title }} ↗</button></div>
            <div class="section-title"><strong>演示项目资料</strong><span>模拟</span></div>
            <button v-for="(item, index) in projectSamples" :key="item.id" type="button" class="list-card" @click="showSource(item, 'project')"><span><b>{{ item.name }}</b><small>{{ item.content }}</small></span><em>{{ index < 2 ? '已收到' : index === 2 ? '缺少 2 份' : '尚未提供' }}</em></button>
            <p class="demo-note">以上为虚构演示项目。实际检查请先选择或上传资料。</p>
          </template>
          <template v-else-if="session.tab === 'reports'">
            <div class="hero"><span class="meta">机构销售工作台 · 示例数据</span><h2>机构客户路演</h2><strong>景明基金</strong><p>先进制造主题 · 核对研报版本和客户分发范围。</p></div>
            <div class="section-title"><strong>待核对资料</strong><span>演示材料</span></div>
            <button v-for="(item, index) in salesSamples" :key="item.id" type="button" class="list-card" @click="showSource(item, 'reports')"><span><b>{{ item.name }}</b><small>{{ item.version }}</small></span><em>{{ index === 2 ? '限内部' : '可分发' }}</em></button>
            <div class="panel-actions"><button v-for="action in actions" :key="action.title" type="button" @click="fillPrompt(action.prompt)">{{ action.title }} ↗</button></div>
            <p class="demo-note">客户和研报均为虚构样例，分发范围不代表真实授权。</p>
          </template>
          <template v-else-if="session.tab === 'industry'"
            ><div class="hero">
              <span class="meta">证券分析师工作台 · 今日研究关注</span>
              <h2>行业情报</h2>
              <strong>3 条重要变化</strong>
              <p>跟踪关注公司的公告和行业动态，整理有出处的研究要点。</p>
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
              class="list-card"
              type="button"
              @click="showSource(item, 'industry')"
            >
              <span
                ><b>{{ item.name }}</b
                ><small>{{ item.version }} · 示例</small></span
              ><em>查看 ↗</em></button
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
            <div class="section-title">
              <strong>我的关注</strong><span>12/09 收盘 · 合成样例</span>
            </div>
            <div class="stats">
              <div><span>关注公司</span><b>03</b></div>
              <div><span>上涨</span><b class="up">02</b></div>
              <div><span>下跌</span><b class="down">01</b></div>
            </div>
            <div class="stock-tabs">
              <button
                v-for="item in stocks"
                :key="item.code"
                type="button"
                :class="{ chosen: item.name === selectedStock }"
                @click="selectedStock = item.name"
              >
                {{ item.name }}
              </button>
            </div>
            <div class="stock-head">
              <div>
                <h2>{{ stock.name }}</h2>
                <small>{{ stock.code }} · CNY</small>
              </div>
              <span>日 K / 不复权</span>
            </div>
            <div class="price">
              {{ records.length ? stock.price : '—' }}
              <small :class="stock.change.startsWith('+') ? 'up' : 'down'">{{
                records.length ? stock.change : ''
              }}</small>
            </div>
            <div v-if="records.length" class="chart" aria-label="演示日K图">
              <button
                v-for="point in records"
                :key="point.date"
                type="button"
                :aria-label="`查看 ${point.date} 行情`"
                @click="selectedDate = point.date"
              >
                <i class="wick" :style="candleStyle(point.high, point.low)" /><i
                  class="candle"
                  :class="point.close >= point.open ? 'candle-up' : 'candle-down'"
                  :style="
                    candleStyle(
                      Math.max(point.open, point.close),
                      Math.min(point.open, point.close)
                    )
                  "
                />
              </button>
            </div>
            <div v-else class="empty">暂无该证券行情（日 K 样例）。关注组涨跌为独立演示摘要。</div>
            <div class="chart-controls">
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
              <strong>{{ selectedRecord.date }}</strong
              ><span
                >开 {{ selectedRecord.open }} 高 {{ selectedRecord.high }} 低
                {{ selectedRecord.low }} 收 {{ selectedRecord.close }} CNY · 示例</span
              ><button type="button" @click="selectMarket">＋ 选入本次提问</button>
            </div>
            <p v-if="period === '60D'" class="meta">暂无完整 60 日样例，当前显示已有交易日。</p>
            <div v-if="desk.heatmap">
              <div class="section-title"><strong>关注组涨跌</strong><span>相对前收</span></div>
              <div class="heatmap">
                <button
                  v-for="item in stocks"
                  :key="item.code"
                  type="button"
                  :class="item.change.startsWith('+') ? 'heat-up' : 'heat-down'"
                  @click="selectedStock = item.name"
                >
                  {{ item.name }}<br />{{ item.change }}
                </button>
              </div>
            </div>
            <button class="outline" type="button" @click="compare = !compare">
              {{ compare ? '收起对比' : '对比两只股票' }}</button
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
                ><label>开始日期<input v-model="compareStart" type="date" /></label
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
                  <tr v-for="(item, index) in comparison" :key="index">
                    <td>{{ item.name }}</td>
                    <td>{{ item.start }}</td>
                    <td>{{ item.end }}</td>
                    <td>{{ item.change }}</td>
                  </tr>
                </tbody>
              </table>
              <p class="meta">
                示例数据 · {{ compareStart }} 至 {{ compareEnd }} · CNY · 不复权
              </p></template
            ></template
          >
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
            <template v-if="customer && !showClients"
              ><div class="info-card">
                <span class="meta">上次沟通</span>
                <p>{{ customer.last }}</p>
                <span class="meta">今天待办</span>
                <p>{{ customer.todo }}</p>
              </div>
              <button
                class="outline"
                type="button"
                @click="fillPrompt('请解释本期账户变化并列出待核实项。')"
              >
                解释账户 →</button
              ><button class="link" type="button" @click="showClients = true">
                查看回访名单 ↗
              </button></template
            ><template v-else
              ><div class="section-title"><strong>回访客户</strong><span>演示名单</span></div>
              <div v-for="item in customers" :key="item.name" class="client-card">
                <button type="button" @click="chooseClient(item.name)">
                  <b>{{ item.name }}</b
                  ><em>{{ item.due }}</em
                  ><small>{{ item.reason }}</small>
                </button>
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
            <button
              v-for="item in desk.shared.filter(visibleShared)"
              :key="item.id"
              class="list-card"
              type="button"
              @click="openShared(item)"
            >
              <span
                ><b>{{ item.name }}</b
                ><small>{{ materialVersionLabel(item) }} · {{ item.kind }} · {{ materialProvenanceLabel(item) }}</small></span
              ><em>查看 ↗</em>
            </button></template
          >
          <template v-else-if="session.tab === 'evidence'"
            ><div class="section-title"><strong>本次提问的资料</strong><span>演示</span></div>
            <div v-if="!session.materials.length" class="empty">
              在行情或资料详情中明确选择后，<br />可在这里查看选材。
            </div>
            <div v-for="item in session.materials" :key="item.id" class="info-card">
              <b>{{ item.name }}</b>
              <p class="meta">{{ materialVersionLabel(item) }} · {{ materialProvenanceLabel(item) }}</p>
              <button class="link" type="button" @click="showSource(item, 'evidence')">
                查看原始记录 ↗</button
              ><button
                class="link"
                type="button"
                @click="
                  session.materials = session.materials.filter((entry) => entry.id !== item.id)
                "
              >
                移除
              </button>
            </div></template
          >
          <template v-else
            ><div class="section-title"><strong>产物</strong><span>本会话与工作台</span></div>
            <template v-if="slots.conversation && props.realReplies.length">
              <div class="artifact-heading">选择已完成的回复作为草稿</div>
              <button v-for="reply in props.realReplies" :key="reply.turnId" class="list-card" type="button" @click="importRealReply(reply)">
                <span><b>{{ reply.text.slice(0, 80) }}</b><small>模型回复 · 点击创建或打开草稿</small></span>
              </button>
            </template>
            <input
              v-model="artifactSearch"
              class="search"
              placeholder="按稿名搜索"
              aria-label="搜索稿件"
            />
            <div class="artifact-heading">本会话草稿</div>
            <button
              v-for="draft in session.drafts.filter((item) => item.name.includes(artifactSearch))"
              :key="draft.id"
              class="list-card"
              type="button"
              @click="openDraft(draft.id)"
            >
              <span>
                <b>{{ draft.name }}</b>
                <small>
                  {{ draft.sourceKind === 'model' ? '模型生成' : '演示草稿' }} · {{ new Date(draft.created).toLocaleString() }}
                  <template v-if="draft.draftBase">· 基于第 {{ draft.draftBase }} 版</template>
                </small>
              </span>
              <em>{{ session.activeDraftId === draft.id ? '当前打开' : '查看 ↗' }}</em>
            </button>
            <template v-if="canShowArtifact"
              ><div class="doc-toolbar">
                <span
                  >{{ selectedDraft?.sourceKind === 'model' ? '未共享 · 模型生成' : '未共享 · 演示' }}
                  <template v-if="session.draftBase"
                    >· 基于第 {{ session.draftBase }} 版</template
                  ></span
                ><button type="button" @click="saveDraft()">保存到工作台</button>
              </div>
              <h2>
                {{
                  selectedDraft?.name ?? (desk.role === 'research' ? '晨会简报' : '客户回访草稿')
                }}
              </h2>
              <textarea
                ref="editor"
                v-model="session.draft"
                class="editor"
                aria-label="编辑产物"
                @input="syncDraft(session)"
                @select="recordSelection"
              /><button class="link" type="button" @click="quoteDraft">
                {{ hasSelection ? '用于本次提问 ↗' : '引用整篇 ↗' }}</button
              ><button
                v-if="session.undoDraft && session.undoDraftId === session.activeDraftId"
                class="link"
                type="button"
                @click="undoDraft"
              >
                撤销采用</button
              ><button
                v-if="selectedDraft?.originMessageId && selectedDraft.sourceKind !== 'model'"
                class="link"
                type="button"
                @click="viewOrigin(selectedDraft.originSessionId, selectedDraft.originMessageId)"
              >
                {{ session.draftBase ? '查看初稿生成对话 ↗' : '查看生成对话 ↗' }}
              </button>
              <div v-if="selectedDraft?.sources?.length" class="draft-sources">
                <div class="meta">本稿演示出处</div>
                <button
                  v-for="source in selectedDraft.sources"
                  :key="`${source.id}-${source.version}`"
                  class="link"
                  type="button"
                  @click="showSource(source, 'artifacts')"
                >
                  查看出处：{{ source.name }} · {{ source.version }} ↗
                </button>
              </div>
              <p v-else class="demo-note">{{ selectedDraft?.sourceKind === 'model' ? '出处待核实：尚未识别实际引用的资料。' : '本稿没有记录演示出处。' }}</p>
              <p class="demo-note">{{ selectedDraft?.sourceKind === 'model' ? '模型生成内容需人工核对。' : '演示稿件。' }}导出 Word 将在后续接入。</p></template
            >
            <div v-else class="empty">
              {{
                session.drafts.length
                  ? artifactSearch
                    ? '当前打开的稿件不符合搜索条件。'
                    : '请选择稿件查看。'
                  : '本会话还没有稿件。'
              }}
            </div>
            <div class="artifact-heading">工作台已共享</div>
            <button
              v-for="item in desk.shared.filter(
                (entry) =>
                  entry.kind === '稿件' &&
                  visibleShared(entry) &&
                  entry.name.includes(artifactSearch)
              )"
              :key="item.id"
              class="list-card"
              type="button"
              @click="showSource(item, 'artifacts')"
            >
              <span
                ><b>{{ item.name }}</b
                ><small>{{ item.version }}</small></span
              ><em>查看 ↗</em>
            </button>
            <div
              v-if="
                !desk.shared.some(
                  (entry) =>
                    entry.kind === '稿件' &&
                    visibleShared(entry) &&
                    entry.name.includes(artifactSearch)
                )
              "
              class="empty"
            >
              {{ artifactSearch ? '没有匹配的共享稿件。' : '暂无共享稿件。' }}
            </div></template
          >
        </div>
      </aside>
    </template>

    <div v-if="modal" class="modal-backdrop" @click.self="modal = null">
      <section class="modal" role="dialog" aria-modal="true">
        <template v-if="modal === 'create'"
          ><h2>确认创建工作台</h2>
          <p>{{ roleChoice ? roleNames[roleChoice] : '' }} · 岗位预设</p>
          <label>工作台名称<input v-model="deskName" maxlength="30" autofocus /></label>
          <p class="meta">确认后自动创建专属目录、项目和第一个对话。</p><p v-if="props.createError" class="error" role="alert">{{ props.createError }}</p>
          <footer>
            <button type="button" @click="modal = null">取消</button
            ><button class="primary" type="button" :disabled="props.creatingWorkbench" @click="confirmCreate">
              {{ props.creatingWorkbench ? '正在创建工作台…' : '确认创建并进入对话 →' }}
            </button>
          </footer></template
        ><template v-else-if="modal === 'rename-session'">
          <h2>重命名对话</h2>
          <label>对话名称<input v-model="tempSessionName" maxlength="60" autofocus @keydown.enter.prevent="saveSessionName" /></label>
          <footer><button type="button" @click="modal = null">取消</button><button class="primary" type="button" :disabled="!tempSessionName.trim()" @click="saveSessionName">保存</button></footer>
        </template><template v-else-if="modal === 'settings'"
          ><h2>布置当前工作台</h2>
          <label>工作台名称<input v-model="tempName" maxlength="30" /></label
          ><label v-if="desk?.role === 'research'" class="check"
            ><input v-model="tempHeatmap" type="checkbox" /> 显示关注组热力图</label
          >
          <footer>
            <button type="button" @click="modal = null">取消</button
            ><button class="primary" type="button" @click="saveSettings">保存</button>
          </footer></template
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
          ><h2>选择资料</h2>
          <p>选择后用于当前会话；资料来源以条目标签为准。</p>
          <button class="link" type="button" @click="modal = 'paste-report'">粘贴报告正文</button
          ><input v-model="search" class="search" placeholder="搜索资料" />
          <div class="modal-list">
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
                  modal = null;
                "
              >
                选择
              </button>
            </div>
          </div>
          <footer>
            <button type="button" @click="modal = null">关闭</button>
          </footer></template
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

<style scoped src="./workbench.css"></style>
