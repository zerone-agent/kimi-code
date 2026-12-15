<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch, type CSSProperties } from 'vue';
import { v4 as uuid } from 'uuid';
import { Dialog } from '@moonshot-ai/app-ui';
import { useCustomDashboard, usePointerDragSession } from '@moonshot-ai/app-client/composables';
import { createDashboard, createDashboardWidget, type Dashboard, type DashboardApi, type DashboardEditTarget, type DashboardPlacement, type DashboardWidget, type DashboardWidgetKind } from '@moonshot-ai/app-core/api';
import DashboardWidgetContent from './DashboardWidgetContent.vue';
import DashboardWidgetEditor from './DashboardWidgetEditor.vue';
import { arrangeDashboardCards, DASHBOARD_GAP, DASHBOARD_ROW_HEIGHT, placeDashboardCard } from './dashboardLayout';

const props = withDefaults(defineProps<{ api: DashboardApi; workspaceId?: string; executionWorkspaces?: { id: string; name: string }[]; active?: boolean; openingConversation?: boolean }>(), { executionWorkspaces: () => [], active: true });
const emit = defineEmits<{ modify: [request: { board: Dashboard; target: DashboardEditTarget }]; }>();
const foreground = ref(typeof document === 'undefined' || !document.hidden);
const showAllBoards = defineModel<boolean>('showAllBoards', { default: false });
const visible = computed(() => props.active && foreground.value && !showAllBoards.value);
const data = useCustomDashboard(props.api, computed(() => props.workspaceId), visible);
const { board, boards, activeId, loading, saving, error, quotes, watchlistQuotes, series, marketErrors, refreshing, now } = data;
const closedTabsKey = 'kimi-code.dashboard.closed-tabs';
const closedBoardIds = ref(readClosedTabs());

function readClosedTabs(): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(closedTabsKey) ?? '[]');
    if (Array.isArray(stored)) return new Set(stored.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
  return new Set();
}

function saveClosedTabs() {
  try {
    localStorage.setItem(closedTabsKey, JSON.stringify([...closedBoardIds.value]));
  } catch {
    error.value = '无法保存标签状态，本次打开期间仍可关闭和重新打开标签。';
  }
}
const openBoards = computed(() => boards.value.filter(item => !closedBoardIds.value.has(item.id)));

function openBoard(id: string) {
  if (closedBoardIds.value.delete(id)) saveClosedTabs();
  showAllBoards.value = false;
  activeId.value = id;
}

function closeBoard(id: string) {
  const index = openBoards.value.findIndex(item => item.id === id);
  closedBoardIds.value.add(id);
  saveClosedTabs();
  if (activeId.value !== id || showAllBoards.value) return;
  const next = openBoards.value[index] ?? openBoards.value[index - 1];
  if (next) openBoard(next.id);
  else showAllBoards.value = true;
}

const canvas = ref<HTMLElement>();
const width = ref(1000);
const narrow = computed(() => width.value < 740);
const preview = shallowRef<DashboardPlacement[]>();
const placements = computed(() => preview.value ?? board.value?.placements ?? []);
const cardRows = computed(() => placements.value.flatMap(placement => {
  const widget = board.value?.widgets.find(item => item.id === placement.widget_id);
  return widget ? [{ placement, widget }] : [];
}));
const selected = ref<DashboardEditTarget>({});
const selecting = ref(false);
const editing = shallowRef<DashboardWidget | null>(null);
const expanded = ref<string>();
const expandedCard = computed(() => cardRows.value.find(row => row.placement.id === expanded.value));
const modal = ref<'new' | 'board' | 'add' | 'restore' | 'arrange' | 'delete' | null>(null);
const boardTitle = ref('');
const boardDescription = ref('');
const newPreset = ref(true);
const undo = shallowRef<{ board: Dashboard; revision: number; label: string }>();
const menu = ref<string>();
const widgetTypes: { kind: DashboardWidgetKind; title: string; description: string; mark: string }[] = [
  { kind: 'indices', title: '指数概览', description: 'A 股、港股与美股市场概况', mark: '↗' },
  { kind: 'watchlist', title: '自选证券', description: '把感兴趣的股票放在一起', mark: '☷' },
  { kind: 'candles', title: '价格与成交量', description: '日 K 线、均线与成交量', mark: '⌁' },
  { kind: 'heatmap', title: '样本热力图', description: '观察一组证券的涨跌分布', mark: '▦' },
  { kind: 'clock', title: '市场时钟', description: '上海、香港与纽约当地时间', mark: '◷' },
  { kind: 'note', title: '便签', description: '记录研究线索和交易观察', mark: '≡' },
  { kind: 'todo', title: '待办清单', description: '跟进你今天关注的事情', mark: '☑' },
  { kind: 'html', title: '自定义卡片', description: '用一句话创建自己的小工具', mark: '✧' },
];
const canvasHeight = computed(() => Math.max(240, ...placements.value.map(item => board.value?.layout === 'free' ? item.free.y + item.free.h + DASHBOARD_GAP : (item.grid.y + item.grid.h) * DASHBOARD_ROW_HEIGHT)));
function cardStyle(placement: DashboardPlacement): CSSProperties {
  if (narrow.value) return { minHeight: `${Math.max(170, Math.min(540, placement.grid.h * DASHBOARD_ROW_HEIGHT))}px` };
  const rect = board.value?.layout === 'free' ? placement.free : {
    x: placement.grid.x * (width.value + DASHBOARD_GAP) / 12,
    y: placement.grid.y * DASHBOARD_ROW_HEIGHT,
    w: placement.grid.w * (width.value + DASHBOARD_GAP) / 12 - DASHBOARD_GAP,
    h: placement.grid.h * DASHBOARD_ROW_HEIGHT - DASHBOARD_GAP,
  };
  return { position: 'absolute', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px`, zIndex: menu.value === placement.id ? 1200 : drag.active.value && dragContext?.placement.id === placement.id ? 1000 : placement.z + 1 };
}
let dragContext: { placement: DashboardPlacement; placements: DashboardPlacement[]; origin: { x: number; y: number }; mode: 'move' | 'resize'; layout: 'grid' | 'free'; boardId: string; revision: number } | undefined;
const drag = usePointerDragSession<{ id: string; mode: 'move' | 'resize' }>({
  allowTouch: true,
  enabled: () => !narrow.value && !saving.value,
  begin: ({ data: target, origin }) => {
    const placement = board.value?.placements.find(item => item.id === target.id);
    if (!placement || !board.value) return false;
    dragContext = { placement: structuredClone(placement), placements: structuredClone(board.value.placements), origin, mode: target.mode, layout: board.value.layout, boardId: board.value.id, revision: board.value.revision };
    menu.value = undefined;
    return true;
  },
  move: point => {
    if (!dragContext) return;
    const { placement, origin, mode, layout } = dragContext;
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    if (layout === 'grid') {
      const cx = Math.round(dx / ((width.value + DASHBOARD_GAP) / 12));
      const cy = Math.round(dy / DASHBOARD_ROW_HEIGHT);
      const grid = mode === 'move'
        ? { ...placement.grid, x: placement.grid.x + cx, y: placement.grid.y + cy }
        : { ...placement.grid, w: Math.max(2, Math.min(12 - placement.grid.x, placement.grid.w + cx)), h: Math.max(2, Math.min(40, placement.grid.h + cy)) };
      try { preview.value = placeDashboardCard(dragContext.placements, placement.id, grid); }
      catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
    } else {
      const free = mode === 'move'
        ? { ...placement.free, x: Math.max(0, Math.min(10000, placement.free.x + dx)), y: Math.max(0, Math.min(10000, placement.free.y + dy)) }
        : { ...placement.free, w: Math.max(240, Math.min(2400, placement.free.w + dx)), h: Math.max(160, Math.min(2400, placement.free.h + dy)) };
      preview.value = dragContext.placements.map(item => item.id === placement.id ? { ...item, free } : item);
    }
  },
  end: dropped => {
    const next = preview.value;
    const context = dragContext;
    preview.value = undefined;
    dragContext = undefined;
    if (dropped && next && board.value) {
      if (context?.boardId !== board.value.id || context.revision !== board.value.revision) { error.value = '拖动期间看板已更新，本次布局调整已取消，请重试。'; return; }
      void data.save({ ...board.value, placements: next });
    }
  },
});

function keyMove(event: KeyboardEvent, placement: DashboardPlacement) {
  if (narrow.value || saving.value || !board.value || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
  const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  if (board.value.layout === 'grid') {
    const rect = event.shiftKey
      ? { ...placement.grid, w: Math.max(2, Math.min(12 - placement.grid.x, placement.grid.w + dx)), h: Math.max(2, Math.min(40, placement.grid.h + dy)) }
      : { ...placement.grid, x: placement.grid.x + dx, y: placement.grid.y + dy };
    void data.save({ ...board.value, placements: placeDashboardCard(board.value.placements, placement.id, rect) });
  } else {
    const free = event.shiftKey
      ? { ...placement.free, w: Math.max(240, Math.min(2400, placement.free.w + dx * 20)), h: Math.max(160, Math.min(2400, placement.free.h + dy * 20)) }
      : { ...placement.free, x: Math.max(0, Math.min(10000, placement.free.x + dx * 20)), y: Math.max(0, Math.min(10000, placement.free.y + dy * 20)) };
    void data.save({ ...board.value, placements: board.value.placements.map(item => item.id === placement.id ? { ...item, free } : item) });
  }
}

function openModal(value: typeof modal.value) {
  modal.value = value;
  menu.value = undefined;
  boardTitle.value = value === 'new' ? '我的看板' : board.value?.title ?? '';
  boardDescription.value = board.value?.description ?? '';
}
async function saveBoardDetails() {
  if (!boardTitle.value.trim()) return;
  const ok = modal.value === 'new'
    ? await data.create(boardTitle.value.trim(), newPreset.value)
    : board.value && await data.save({ ...board.value, title: boardTitle.value.trim(), description: boardDescription.value });
  if (ok) {
    if (modal.value === 'new') openBoard(activeId.value);
    modal.value = null;
  }
}
async function changeExecution(value: string) {
  if (!board.value) return;
  const next = { ...board.value, execution_workspace_id: value || undefined };
  await data.save(next);
}
async function addWidget(kind: DashboardWidgetKind) {
  if (!board.value) return;
  const definition = widgetTypes.find(item => item.kind === kind)!;
  const widget = createDashboardWidget(kind, definition.title);
  if (['candles', 'watchlist', 'heatmap'].includes(kind)) widget.config.symbols = ['sh600519'];
  if (kind === 'indices') widget.config.symbols = ['sh000001', 'sz399001', 'sz399006'];
  if (kind === 'html') {
    const placeholder = getComputedStyle(document.documentElement).getPropertyValue('--color-yanxu-placeholder').trim();
    widget.config.html = `<!doctype html><html lang="zh"><body style="font-family:system-ui;padding:24px;color:${placeholder || "dimgray"}"><h2>你的自定义卡片</h2><p>选中这张卡片，描述你想创建的工具。</p></body></html>`;
  }
  const y = Math.max(0, ...board.value.placements.map(item => item.grid.y + item.grid.h));
  const freeY = Math.max(0, ...board.value.placements.map(item => item.free.y + item.free.h + DASHBOARD_GAP));
  const placement: DashboardPlacement = { id: uuid(), widget_id: widget.id, grid: { x: 0, y, w: kind === 'candles' ? 8 : 4, h: 7 }, free: { x: 0, y: freeY, w: kind === 'candles' ? 760 : 380, h: 340 }, z: board.value.placements.length, view: {} };
  const ok = await data.save({ ...board.value, widgets: [...board.value.widgets, widget], placements: [...board.value.placements, placement] });
  if (!ok) return;
  modal.value = null;
  if (kind === 'html') { selected.value = { widget_id: widget.id, widget_revision: 0 }; selecting.value = true; }
  else editing.value = board.value?.widgets.find(item => item.id === widget.id) ?? null;
}
async function updateWidget(widget: DashboardWidget) {
  if (!board.value) return;
  const original = board.value.widgets.find(item => item.id === widget.id);
  if (!original) return;
  if (original.revision !== widget.revision) { error.value = '这张卡片已在其他位置更新。请重新打开编辑后再保存。'; return; }
  const symbolsChanged = JSON.stringify(original.config.symbols) !== JSON.stringify(widget.config.symbols);
  const periodChanged = original.config.period !== widget.config.period;
  const nextPlacements = board.value.placements.map(item => item.widget_id === widget.id ? { ...item, view: {
    ...item.view,
    ...(symbolsChanged ? { symbol: undefined } : {}),
    ...(periodChanged ? { period: undefined } : {}),
  } } : item);
  const ok = await data.save({ ...board.value, widgets: board.value.widgets.map(item => item.id === widget.id ? widget : item), placements: nextPlacements });
  if (ok) editing.value = null;
}
async function removeCard(placement: DashboardPlacement) {
  if (!board.value) return;
  const previous = structuredClone(board.value);
  const nextPlacements = board.value.placements.filter(item => item.id !== placement.id);
  const removedWidget = !nextPlacements.some(item => item.widget_id === placement.widget_id);
  const widgets = board.value.widgets.filter(item => !removedWidget || item.id !== placement.widget_id).map(item => item.config.linked_widget_id === placement.widget_id && removedWidget ? { ...item, config: { ...item.config, linked_widget_id: undefined } } : item);
  if (await data.save({ ...board.value, widgets, placements: nextPlacements })) undo.value = { board: previous, revision: board.value.revision, label: '已移除卡片' };
  menu.value = undefined;
}
async function undoRemoval() {
  if (!undo.value || !board.value || board.value.id !== undo.value.board.id) return;
  if (board.value.revision !== undo.value.revision) { error.value = '看板已有新的修改，无法直接撤销。请重新添加需要的卡片。'; undo.value = undefined; return; }
  if (await data.save({ ...undo.value.board, revision: board.value.revision })) undo.value = undefined;
}
async function duplicateCard(placement: DashboardPlacement, widget: DashboardWidget) {
  if (!board.value) return;
  const duplicate = { ...structuredClone(widget), id: uuid(), title: `${widget.title} 副本`, revision: 0, previous: undefined };
  const bottom = Math.max(0, ...board.value.placements.map(item => item.grid.y + item.grid.h));
  const nextPlacement = { ...structuredClone(placement), id: uuid(), widget_id: duplicate.id, grid: { ...placement.grid, y: bottom }, free: { ...placement.free, x: placement.free.x + 24, y: placement.free.y + 24 }, z: board.value.placements.length };
  await data.save({ ...board.value, widgets: [...board.value.widgets, duplicate], placements: [...board.value.placements, nextPlacement] });
  menu.value = undefined;
}
async function restoreWidget(widget: DashboardWidget) {
  if (widget.previous) await updateWidget({ ...widget, kind: widget.previous.kind, title: widget.previous.title, config: structuredClone(widget.previous.config) });
  menu.value = undefined;
}
async function confirmAction() {
  if (!board.value) return;
  let ok = false;
  if (modal.value === 'delete') {
    ok = await data.remove(board.value);
    if (ok) {
      const next = openBoards.value[0];
      if (next) openBoard(next.id);
      else showAllBoards.value = true;
    }
  }
  else if (modal.value === 'restore') {
    const fresh = createDashboard(board.value.title, true, board.value.workspace_id);
    ok = await data.save({ ...board.value, widgets: fresh.widgets, placements: fresh.placements, preset: fresh.preset, layout: 'grid' });
  } else if (modal.value === 'arrange') {
    const arranged = arrangeDashboardCards(board.value.placements);
    ok = await data.save({ ...board.value, placements: board.value.layout === 'grid' ? arranged : arranged.map(item => ({ ...item, grid: board.value!.placements.find(previous => previous.id === item.id)!.grid, free: { x: item.grid.x * 90, y: item.grid.y * DASHBOARD_ROW_HEIGHT, w: Math.max(240, item.grid.w * 90 - DASHBOARD_GAP), h: Math.max(160, item.grid.h * DASHBOARD_ROW_HEIGHT - DASHBOARD_GAP) } })) });
  }
  if (ok) { modal.value = null; undo.value = undefined; }
}
async function updateView(placement: DashboardPlacement, view: DashboardPlacement['view']) {
  if (board.value) await data.save({ ...board.value, placements: board.value.placements.map(item => item.id === placement.id ? { ...item, view } : item) });
}
async function selectSymbol(widget: DashboardWidget, symbol: string) {
  if (!board.value || !widget.config.linked_widget_id) return;
  await data.save({ ...board.value,
    widgets: quotes.value[symbol]?.security.kind === 'index' ? board.value.widgets.map(item => item.id === widget.config.linked_widget_id ? { ...item, config: { ...item.config, adjustment: 'none' } } : item) : board.value.widgets,
    placements: board.value.placements.map(item => item.widget_id === widget.config.linked_widget_id ? { ...item, view: { ...item.view, symbol } } : item),
  });
}
function selectTarget(widget: DashboardWidget) { selected.value = { widget_id: widget.id, widget_revision: widget.revision }; selecting.value = true; menu.value = undefined; }
function onHtmlTarget(target: DashboardEditTarget) { selected.value = target; selecting.value = true; }
function onHtmlError(message: string) { error.value = message; }
function modify() {
  if (!board.value || saving.value || props.openingConversation) return;
  if (!board.value.execution_workspace_id) { error.value = '请先选择用于对话修改的项目。'; return; }
  emit('modify', { board: board.value, target: selected.value });
}
function visibilityChanged() { foreground.value = !document.hidden; }
watch(activeId, id => {
  drag.cancel();
  editing.value = null;
  selected.value = {};
  selecting.value = false;
  expanded.value = undefined;
  undo.value = undefined;
  menu.value = undefined;
  if (!showAllBoards.value && closedBoardIds.value.has(id)) {
    const next = openBoards.value[0];
    if (next) openBoard(next.id);
    else showAllBoards.value = true;
  }
});
watch(narrow, value => { if (value) drag.cancel(); });
watch(canvas, element => {
  if (element) width.value = element.clientWidth;
}, { flush: 'post' });
onMounted(() => {
  document.addEventListener('visibilitychange', visibilityChanged);
  const observer = new ResizeObserver(entries => { if (entries[0]) width.value = entries[0].contentRect.width; });
  const stop = watch(canvas, (element, previous) => { if (previous) observer.unobserve(previous); if (element) observer.observe(element); }, { immediate: true });
  onScopeDispose(() => { observer.disconnect(); stop(); });
});
onScopeDispose(() => document.removeEventListener('visibilitychange', visibilityChanged));
</script>

<template>
  <section class="custom-dashboard" :class="{ 'is-dragging': drag.active.value, 'is-narrow': narrow }" aria-label="自定义看板">
    <nav class="board-tabs" aria-label="看板">
      <button :class="{ current: showAllBoards }" :aria-pressed="showAllBoards" @click="showAllBoards = true">全部看板</button>
      <div v-for="item in openBoards" :key="item.id" class="board-tab" :class="{ current: !showAllBoards && activeId === item.id }">
        <button :aria-pressed="!showAllBoards && activeId === item.id" @click="openBoard(item.id)"><span class="tab-icon">▦</span>{{ item.title }}</button>
        <button class="tab-close" :aria-label="`关闭看板标签：${item.title}`" :disabled="saving" @click="closeBoard(item.id)">×</button>
      </div>
      <button class="new-board" aria-label="新建看板" @click="openModal('new')">＋</button>
    </nav>
    <div v-if="error" class="board-message error" role="alert">{{ error }}<button aria-label="关闭提示" @click="error = ''">×</button></div>
    <div v-if="undo && board?.id === undo.board.id" class="board-message" role="status">{{ undo.label }}<button :disabled="saving" @click="undoRemoval">撤销</button><button aria-label="关闭撤销提示" @click="undo = undefined">×</button></div>
    <section v-if="showAllBoards" class="board-directory" aria-label="全部看板">
      <h1>全部看板</h1>
      <p v-if="loading && !boards.length" role="status">正在加载看板…</p>
      <p v-else-if="!boards.length">暂无看板</p>
      <ul v-else>
        <li v-for="item in boards" :key="item.id">
          <button @click="openBoard(item.id)">
            <strong>{{ item.title }}</strong>
            <span>{{ item.placements.length }} 张卡片</span>
          </button>
        </li>
      </ul>
      <slot name="directory-footer" />
    </section>
    <div v-else-if="loading && !board" class="board-empty" role="status">正在打开看板…</div>
    <div v-else-if="!board" class="board-empty"><span class="empty-symbol">▦</span><h1>从一个看板开始</h1><p>选择证券观察预设，或搭建属于你的工作台。</p><button class="primary" @click="openModal('new')">新建看板</button><button v-if="error" @click="data.reload">重新加载</button></div>
    <template v-if="board && !showAllBoards">
      <header class="board-header"><div class="board-heading"><span class="eyebrow">YOUR DAILY OBSERVATORY</span><h1>{{ board.title }}<span class="live-dot" :class="{ loading: refreshing }" /></h1><p>{{ board.description || '你的观察、数据与想法，都在这里。' }}</p></div><div class="board-tools"><span class="save-status" role="status">{{ saving ? '保存中…' : '已保存' }}</span><button class="tool-button" :disabled="saving" @click="openModal('add')">＋ 添加卡片</button><button class="tool-button" :class="{ chosen: selecting }" @click="selecting = !selecting">选择修改目标</button><button class="tool-button" :disabled="saving || openingConversation" @click="modify">{{ openingConversation ? '正在打开聊天…' : '用对话修改 ↗' }}</button><button class="icon-button" :disabled="refreshing" aria-label="刷新行情" @click="data.refresh()">↻</button><div class="menu-anchor"><button class="icon-button" aria-label="看板更多操作" :aria-expanded="menu === 'board'" @click="menu = menu === 'board' ? undefined : 'board'">•••</button><div v-if="menu === 'board'" class="action-menu"><button @click="openModal('board')">编辑名称与说明</button><button :disabled="saving" @click="data.save({ ...board, layout: board.layout === 'grid' ? 'free' : 'grid' }); menu = undefined">切换为{{ board.layout === 'grid' ? '自由' : '网格' }}布局</button><button @click="openModal('arrange')">整理当前布局</button><button @click="openModal('restore')">恢复证券预设…</button><button class="danger" @click="openModal('delete')">删除看板…</button></div></div></div></header>
      <div class="board-subline"><span>{{ board.layout === 'grid' ? '网格布局' : '自由布局' }}<span class="separator">/</span>{{ board.placements.length }} 张卡片</span><span>{{ narrow ? '窄屏自动排列，保留桌面布局' : '拖动标题移动 · 拖动右下角缩放' }}</span><label class="conversation-workspace">对话项目<select :value="board.execution_workspace_id ?? ''" aria-label="对话修改使用的项目" :disabled="saving" @change="changeExecution(($event.target as HTMLSelectElement).value)"><option value="">选择项目</option><option v-for="workspace in executionWorkspaces" :key="workspace.id" :value="workspace.id">{{ workspace.name }}</option></select></label></div>
      <div v-if="selecting || selected.widget_id" class="selection-notice"><span>{{ selected.widget_id ? `已选择：${board.widgets.find(widget => widget.id === selected.widget_id)?.title ?? '卡片'}${selected.selector ? ' · 已标注元素' : ''}` : '点击卡片或自定义内容中的元素，选择修改目标。' }}</span><button v-if="selected.widget_id" @click="selected = {}">改为整个看板</button><button @click="selecting = false; selected = {}">取消选择</button></div>
      <div ref="canvas" class="dashboard-canvas" :class="{ narrow }" :style="narrow ? undefined : { height: `${canvasHeight}px` }">
        <article v-for="{ placement, widget } in cardRows" :key="placement.id" class="dashboard-card" :class="{ selected: selected.widget_id === widget.id, 'card-html': widget.kind === 'html', 'card-indices': widget.kind === 'indices' }" :style="cardStyle(placement)" :data-widget-id="widget.id" :data-placement-id="placement.id">
          <header class="card-header"><button class="card-handle" :aria-label="`移动 ${widget.title}，方向键移动，Shift 加方向键缩放`" :title="narrow ? widget.title : '拖动移动；方向键移动，Shift + 方向键缩放'" @pointerdown="drag.onPointerDown($event, { id: placement.id, mode: 'move' })" @keydown="keyMove($event, placement)" @click="drag.consumeClick()"><span class="card-indicator" />{{ widget.title }}</button><div class="card-actions"><button class="icon-button" :aria-label="`放大 ${widget.title}`" @click="expanded = placement.id">⛶</button><div class="menu-anchor"><button class="icon-button" :aria-label="`${widget.title} 更多操作`" :aria-expanded="menu === placement.id" @click="menu = menu === placement.id ? undefined : placement.id">•••</button><div v-if="menu === placement.id" class="action-menu"><button @click="editing = widget; menu = undefined">编辑卡片</button><button @click="selectTarget(widget); modify()">用对话修改</button><button :disabled="saving" @click="duplicateCard(placement, widget)">复制卡片</button><button v-if="widget.previous" :disabled="saving" @click="restoreWidget(widget)">恢复上一次内容</button><button class="danger" :disabled="saving" @click="removeCard(placement)">移除卡片</button></div></div></div></header>
          <div class="card-content"><DashboardWidgetContent :widget="widget" :placement="placement" :quotes="widget.kind === 'watchlist' ? watchlistQuotes[widget.id] ?? {} : quotes" :series="series[placement.id]" :now="now" :loading="refreshing" :error="marketErrors[widget.kind === 'candles' ? placement.id : widget.id]" @edit="editing = widget" @update="updateWidget" @view="updateView(placement, $event)" @select="selectSymbol(widget, $event)"><slot name="html-widget" :board="board" :widget="widget" :placement="placement" :selecting="selecting" v-bind="{ onTarget: onHtmlTarget, onSaved: data.accept, onError: onHtmlError }"><div class="html-placeholder">自定义卡片正在准备…</div></slot></DashboardWidgetContent><button v-if="selecting && widget.kind !== 'html'" class="select-overlay" :aria-label="`选择 ${widget.title} 进行修改`" @click="selectTarget(widget)"><span>选择这张卡片</span></button></div>
          <button v-if="!narrow" class="resize-handle" :disabled="saving" :aria-label="`调整 ${widget.title} 大小`" @pointerdown="drag.onPointerDown($event, { id: placement.id, mode: 'resize' })" @keydown="keyMove($event, placement)">⌟</button>
        </article>
        <button v-if="!cardRows.length" class="empty-canvas" @click="openModal('add')"><span>＋</span>添加第一张卡片<small>行情、便签、待办，或用对话创建新内容</small></button>
      </div>

      <div class="board-footnote"><span>行情时间以数据源为准 · 不代表最终收盘价</span><span>仅在看板打开时自动刷新</span></div>
      <DashboardWidgetEditor :widget="editing" :board="board" :api="api" :quotes="quotes" :busy="saving" @close="editing = null" @save="updateWidget" />
    </template>
    <Dialog :open="!!modal" size="md" :aria-label="modal === 'add' ? '添加卡片' : '看板设置'" @close="modal = null"><div class="board-dialog"><template v-if="modal === 'new' || modal === 'board'"><span class="eyebrow">DASHBOARD</span><h2>{{ modal === 'new' ? '创建你的看板' : '编辑看板' }}</h2><form @submit.prevent="saveBoardDetails"><label>看板名称<input v-model="boardTitle" maxlength="120" required autofocus /></label><label v-if="modal === 'board'">说明<textarea v-model="boardDescription" maxlength="2000" rows="3" /></label><div v-if="modal === 'new'" class="preset-options"><button type="button" :class="{ picked: newPreset }" @click="newPreset = true"><span class="preset-preview">▥ ▦ ⌁</span><strong>证券观察</strong><small>指数、自选、日 K、热力图与市场时钟</small></button><button type="button" :class="{ picked: !newPreset }" @click="newPreset = false"><span class="preset-preview">＋</span><strong>空白看板</strong><small>从你的第一个想法开始</small></button></div><footer><button type="button" class="secondary" @click="modal = null">取消</button><button class="primary" :disabled="saving || !boardTitle.trim()">{{ saving ? '保存中…' : modal === 'new' ? '创建看板' : '保存' }}</button></footer></form></template>
      <template v-else-if="modal === 'add'"><span class="eyebrow">MAKE IT YOURS</span><h2>添加卡片</h2><div class="widget-library"><button v-for="item in widgetTypes" :key="item.kind" :disabled="saving" @click="addWidget(item.kind)"><span>{{ item.mark }}</span><strong>{{ item.title }}</strong><small>{{ item.description }}</small></button></div></template>
      <template v-else><span class="eyebrow">{{ board?.title }}</span><h2>{{ modal === 'restore' ? '恢复证券预设？' : modal === 'arrange' ? '整理当前布局？' : '删除这张看板？' }}</h2><p v-if="modal === 'restore'">当前 {{ board?.widgets.length }} 张卡片及其内容将被替换为 5 张默认证券卡片，包括自定义内容与自选列表。其他看板不受影响。</p><p v-else-if="modal === 'arrange'">重新排列当前 {{ board?.placements.length }} 张卡片，保留内容与证券配置。另一个布局模式的位置不变。</p><p v-else>删除“{{ board?.title }}”及其中 {{ board?.placements.length }} 张卡片。项目中的原有行情记录不会被删除。</p><ul v-if="modal === 'restore' || modal === 'delete'" class="affected-cards"><li v-for="widget in board?.widgets" :key="widget.id">{{ widget.title }}</li></ul><footer><button class="secondary" @click="modal = null">取消</button><button class="primary" :disabled="saving" @click="confirmAction">{{ saving ? '处理中…' : modal === 'restore' ? '替换并恢复预设' : modal === 'arrange' ? '整理布局' : '删除看板' }}</button></footer></template></div></Dialog>
    <Dialog :open="!!expandedCard" size="xl" :aria-label="expandedCard?.widget.title" :panel-style="{ width: 'min(1280px, 95vw)' }" @close="expanded = undefined"><div v-if="expandedCard && board" class="expanded-card"><h2>{{ expandedCard.widget.title }}</h2><DashboardWidgetContent :widget="expandedCard.widget" :placement="expandedCard.placement" :quotes="expandedCard.widget.kind === 'watchlist' ? watchlistQuotes[expandedCard.widget.id] ?? {} : quotes" :series="series[expandedCard.placement.id]" :now="now" :loading="refreshing" :error="marketErrors[expandedCard.widget.kind === 'candles' ? expandedCard.placement.id : expandedCard.widget.id]" @edit="editing = expandedCard.widget" @update="updateWidget" @view="updateView(expandedCard.placement, $event)" @select="selectSymbol(expandedCard.widget, $event)"><slot name="html-widget" :board="board" :widget="expandedCard.widget" :placement="expandedCard.placement" :selecting="selecting" v-bind="{ onTarget: onHtmlTarget, onSaved: data.accept, onError: onHtmlError }" /></DashboardWidgetContent></div></Dialog>
  </section>
</template>

<style scoped>
.custom-dashboard { --dashboard-paper: var(--color-bg, #fff); --dashboard-ink: var(--color-text, var(--color-yanxu-charcoal)); color: var(--dashboard-ink); min-height: 100%; padding: 0 var(--yanxu-page-gutter, 16px) 24px; position: relative; isolation: isolate; }
button, input, textarea, select { font: inherit; color: inherit; }button { cursor: pointer; }button:disabled { opacity: .45; cursor: default; }button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline: 2px solid var(--color-accent, var(--color-yanxu-sky)); outline-offset: 3px; }
.board-tab { display: flex; flex: none; align-items: center; border-radius: var(--yanxu-control-radius, 10px); }
.board-tab.current { background: color-mix(in srgb, var(--color-text) 6%, transparent); }
.board-tab.current button { color: var(--color-text); }
.board-tabs .tab-close { padding-inline: 8px; margin-right: 4px; font-size: 16px; }
.board-tabs .tab-close:hover:not(:disabled) { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
.board-directory { max-width: calc(var(--yanxu-page-width, 832px) - 2 * var(--yanxu-page-gutter, 16px)); margin-inline: auto; padding-block: 24px; }
.board-directory h1 { margin: 0 0 16px; font-size: 26px; font-weight: 600; }
.board-directory ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: var(--yanxu-card-gap, 12px); margin: 0; padding: 0; list-style: none; }
.board-directory li button { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 4px; box-sizing: border-box; width: 100%; height: 76px; padding: 10px 12px; text-align: left; border: 1px solid var(--color-line); border-radius: var(--yanxu-card-radius, 14px); background: var(--color-bg); color: var(--color-text); }
.board-directory li button:hover { background: color-mix(in srgb, var(--color-text) 6%, transparent); }
.board-directory li { min-width: 0; }
.board-directory li strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.board-directory li span { color: var(--color-text-muted); font-size: 12px; }
.board-tabs { display: flex; align-items: center; gap: 4px; margin: 0 calc(var(--yanxu-page-gutter, 16px) * -1); padding: 6px var(--yanxu-page-gutter, 16px); border-bottom: 1px solid var(--color-line); overflow-x: auto; }.board-tabs button { white-space: nowrap; border: 0; border-radius: var(--yanxu-control-radius, 10px); min-height: var(--yanxu-control-height, 32px); background: transparent; padding: 4px 10px; font-size: 13px; color: var(--color-text-muted); }.board-tabs button.current { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 6%, transparent); }.tab-icon { margin-right: 8px; }.board-tabs .new-board { font-size: 20px; padding: 4px 12px; }
.board-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 16px 0 10px; }.eyebrow { color: var(--color-text-muted); font-size: 9px; font-weight: 550; letter-spacing: .17em; }.board-heading h1 { font-size: clamp(22px, 3vw, 28px); font-weight: 580; letter-spacing: -.05em; margin: 8px 0; display: flex; align-items: center; gap: 12px; }.board-heading p { margin: 0; color: var(--color-text-muted); font-size: 11px; line-height: 1.7; max-width: 600px; }.live-dot { width: 5px; height: 5px; background: var(--color-yanxu-coral); }.live-dot.loading { opacity: .35; }
.board-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }.save-status { font-size: 9px; color: var(--color-text-muted); margin-right: 6px; }.tool-button { border: 1px solid var(--color-line); border-radius: var(--yanxu-control-radius, 10px); min-height: var(--yanxu-control-height, 32px); background: transparent; padding: 4px 10px; font-size: 13px; }.tool-button:hover, .tool-button.chosen { background: color-mix(in srgb, var(--color-text) 5%, transparent); }.icon-button { display: inline-grid; place-items: center; border: 0; background: transparent; width: var(--yanxu-control-height, 32px); height: var(--yanxu-control-height, 32px); border-radius: var(--yanxu-control-radius, 10px); font-size: 17px; color: var(--color-text-muted); }.icon-button:hover { background: color-mix(in srgb, var(--color-text) 6%, transparent); color: var(--color-text); }
.board-subline { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; font-size: 10px; color: var(--color-text-muted); }.separator { margin: 0 8px; opacity: .5; }.dashboard-canvas { position: relative; min-height: 240px; }.dashboard-card { display: flex; flex-direction: column; border: 1px solid var(--color-line); background-color: var(--dashboard-paper); background-image: linear-gradient(color-mix(in srgb, var(--color-line) 30%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--color-line) 30%, transparent) 1px, transparent 1px); background-size: 27px 27px; border-radius: var(--yanxu-card-radius, 14px); box-sizing: border-box; min-width: 0; transition: border-color .15s; }.dashboard-card.selected { border-color: var(--color-accent, var(--color-yanxu-sky)); box-shadow: 0 0 0 1px var(--color-accent, var(--color-yanxu-sky)); }.is-dragging { user-select: none; }.is-dragging .dashboard-card { transition: none; }.card-header { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px 4px 12px; flex-shrink: 0; gap: 8px; }.card-handle { display: flex; align-items: center; gap: 9px; font-size: 10px; letter-spacing: .035em; color: var(--color-text-muted); font-weight: 550; background: none; border: 0; padding: 2px 0; cursor: grab; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; touch-action: none; text-align: start; }.card-indicator { width: 5px; height: 5px; background: var(--color-yanxu-indicator); flex-shrink: 0; }.card-actions { display: flex; align-items: center; gap: 2px; }.card-actions .icon-button { font-size: 15px; width: 26px; height: 26px; border-radius: 8px; }.card-content { padding: 2px 12px 10px; flex: 1; min-height: 0; position: relative; overflow: auto; }.card-indices .card-content { padding-bottom: 10px; }.card-html .card-content { padding: 0; overflow: hidden; border-radius: 0 0 calc(var(--yanxu-card-radius, 14px) - 1px) calc(var(--yanxu-card-radius, 14px) - 1px); }.card-html :deep(.widget-body) { gap: 0; }.resize-handle { position: absolute; right: 2px; bottom: 0; width: 18px; height: 20px; background: transparent; border: 0; font-size: 20px; line-height: 1; color: var(--color-text-muted); cursor: nwse-resize; opacity: .45; touch-action: none; }.resize-handle:hover { opacity: 1; }
.menu-anchor { position: relative; }.action-menu { position: absolute; right: 0; top: 100%; z-index: 1200; min-width: 165px; background: var(--color-bg); padding: 5px; border: 1px solid var(--color-line); border-radius: 8px; box-shadow: 0 5px 18px #00000012; }.action-menu button { display: block; text-align: start; white-space: nowrap; width: 100%; padding: 9px 10px; font-size: 11px; border: 0; border-radius: 5px; background: transparent; }.action-menu button:hover { background: color-mix(in srgb, var(--color-text) 5%, transparent); }.action-menu .danger { color: var(--color-yanxu-menu-danger); }
.select-overlay { position: absolute; inset: 0; background: transparent; border: 0; z-index: 2; }.select-overlay:hover { background: color-mix(in srgb, var(--color-accent, var(--color-yanxu-sky)) 5%, transparent); }.select-overlay span { display: none; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); padding: 7px 12px; border-radius: 5px; background: var(--color-text); color: var(--color-bg); font-size: 11px; }.select-overlay:hover span { display: block; }
.conversation-workspace { display: flex; align-items: center; gap: 7px; margin-left: auto; }.conversation-workspace select { max-width: 180px; border: 1px solid var(--color-line); border-radius: 5px; background: var(--color-bg); padding: 5px 8px; font-size: 10px; }.selection-notice { display: flex; align-items: center; gap: 12px; border: 1px solid var(--color-line); border-radius: 7px; padding: 8px 12px; margin-bottom: 12px; font-size: 11px; color: var(--color-text-muted); }.selection-notice button { border: 0; background: transparent; color: var(--color-accent); padding: 3px; }.selection-notice button:last-child { margin-left: auto; }
.board-footnote { display: flex; justify-content: space-between; gap: 10px; margin-top: 13px; color: var(--color-text-muted); font-size: 8px; }
.board-message { display: flex; align-items: center; gap: 12px; border: 1px solid var(--color-line); border-radius: 8px; padding: 10px 14px; font-size: 11px; margin-top: 12px; background: var(--color-bg); }.board-message.error { color: var(--color-yanxu-board-error); }.board-message button { border: 0; background: transparent; font-size: 12px; }.board-message button:last-child { margin-left: auto; }.board-empty { min-height: 55vh; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 10px; }.board-empty h1 { font-size: 28px; font-weight: 550; letter-spacing: -.04em; margin: 0; }.board-empty p { color: var(--color-text-muted); font-size: 12px; }.empty-symbol { font-size: 45px; color: var(--color-text-muted); }.empty-canvas { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 10px; background: transparent; border: 1px dashed var(--color-line); border-radius: 12px; color: var(--color-text-muted); font-size: 13px; }.empty-canvas > span { font-size: 30px; }.empty-canvas small { font-size: 11px; }.html-placeholder { display: grid; place-content: center; height: 100%; min-height: 80px; font-size: 12px; color: var(--color-text-muted); }
.board-dialog { color: var(--color-text); padding: 8px; }.board-dialog h2 { margin: 8px 0 24px; font-size: 24px; font-weight: 550; letter-spacing: -.04em; }.board-dialog form { display: flex; flex-direction: column; gap: 20px; }.board-dialog label { display: flex; flex-direction: column; gap: 8px; font-size: 12px; }.board-dialog input, .board-dialog textarea { border: 1px solid var(--color-line); border-radius: 7px; padding: 10px; background: var(--color-bg); }.board-dialog p { font-size: 12px; color: var(--color-text-muted); line-height: 1.8; }.board-dialog footer { display: flex; justify-content: end; gap: 8px; margin-top: 22px; }.primary, .secondary { border-radius: var(--yanxu-control-radius, 10px); min-height: var(--yanxu-control-height, 32px); padding: 4px 10px; font-size: 13px; }.primary { background: var(--color-accent); color: var(--color-text-on-accent, white); border: 1px solid var(--color-accent); }.secondary { background: transparent; border: 1px solid var(--color-line); }.preset-options { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }.preset-options button { border: 1px solid var(--color-line); border-radius: 10px; background: transparent; padding: 16px; text-align: start; }.preset-options .picked { border-color: var(--color-text); }.preset-options strong, .preset-options small { display: block; }.preset-options strong { font-size: 14px; margin: 13px 0 7px; font-weight: 550; }.preset-options small { font-size: 10px; color: var(--color-text-muted); line-height: 1.6; }.preset-preview { display: block; height: 65px; border-radius: 5px; display: grid; place-content: center; background-color: color-mix(in srgb, var(--color-text) 4%, transparent); background-image: linear-gradient(var(--color-line) 1px, transparent 1px), linear-gradient(90deg, var(--color-line) 1px, transparent 1px); background-size: 15px 15px; font-size: 23px; color: var(--color-text-muted); }.widget-library { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }.widget-library button { border: 1px solid var(--color-line); background: transparent; border-radius: 9px; padding: 14px; text-align: start; }.widget-library button:hover { background: color-mix(in srgb, var(--color-text) 4%, transparent); }.widget-library span { display: block; color: var(--color-text-muted); font-size: 21px; margin-bottom: 12px; }.widget-library strong { display: block; font-weight: 550; font-size: 13px; }.widget-library small { display: block; color: var(--color-text-muted); font-size: 10px; margin-top: 7px; line-height: 1.5; }.affected-cards { list-style: none; padding: 0; display: flex; gap: 6px; flex-wrap: wrap; }.affected-cards li { border: 1px solid var(--color-line); border-radius: 4px; padding: 4px 8px; color: var(--color-text-muted); font-size: 10px; }.expanded-card { height: min(80vh, 800px); display: flex; flex-direction: column; padding: 6px 12px 12px; }.expanded-card h2 { margin: 5px 0 22px; font-size: 20px; font-weight: 550; }.expanded-card > :deep(.widget-body) { flex: 1; }
.dashboard-canvas.narrow { display: flex; flex-direction: column; gap: var(--yanxu-card-gap, 12px); }.narrow .dashboard-card { position: relative; width: 100%; }.is-narrow .board-header { align-items: start; flex-direction: column; gap: 16px; }.is-narrow .board-tools { width: 100%; }.is-narrow .save-status { margin-left: auto; order: 4; }.is-narrow .board-subline { font-size: 8px; }.is-narrow .card-handle { cursor: default; touch-action: auto; }.is-narrow .board-subline { flex-wrap: wrap; gap: 10px; }.is-narrow .conversation-workspace { margin-left: 0; }.is-narrow .board-footnote { flex-wrap: wrap; }
</style>
