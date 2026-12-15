<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue';
import type { SessionDisplayStatus } from '@moonshot-ai/app-core/lib';
import { useI18n } from 'vue-i18n';
import { useConfirmDialog } from '@moonshot-ai/app-client/composables';
import { formatTime } from '@moonshot-ai/app-client/stores';
import { measureSidebarSessionTitle } from '@moonshot-ai/app-components/support';
import { Button, Dialog, Icon, Input, SegmentedControl } from '@moonshot-ai/app-ui';
import { WorkbenchModeKey, activeDesk, activeSession, isWorkbenchNameTaken, newSession, openSession, workbenchSessionTitle, securities, setWorkbenchArchived, type Desk, type Session } from './state';
import WorkbenchSessionRow from './WorkbenchSessionRow.vue';

const props = withDefaults(defineProps<{ realStatuses?: Record<string, SessionDisplayStatus>; realTitles?: Record<string, string>; realTimes?: Record<string, string>; desktop?: boolean }>(), { realStatuses: () => ({}), realTitles: () => ({}), realTimes: () => ({}) });

const { t } = useI18n();

function sessionTime(session: Session): string {
  const realTime = session.kimiSessionId ? props.realTimes[session.kimiSessionId] : undefined;
  return realTime ?? formatTime(t, new Date(session.updated).toISOString());
}

const switchCurrentMode = inject(WorkbenchModeKey, null);
const showArchived = ref(false);
const visibleWorkbenches = computed(() => securities.desks.filter(desk => !desk.archived));
const building = computed(() => securities.active && securities.builder === true);
const builderSessions = computed(() => visibleWorkbenches.value.flatMap(desk => desk.sessions
  .filter(session => !session.archived && (session.workbenchAuthoring || (building.value && !securities.selecting && desk.id === securities.deskId && session.id === securities.sessionId)))
  .map(session => ({ desk, session })))
  .toSorted((a, b) => b.session.updated - a.session.updated));
function switchMode(mode: string): void {
  const edit = mode === 'builder';
  if (edit === building.value) return;
  const desk = securities.active && !securities.selecting ? activeDesk() : undefined;
  if (desk && switchCurrentMode?.value?.(edit)) return;
  if (edit) {
    const editors = builderSessions.value.filter(item => item.session.workbenchAuthoring);
    const editor = editors.find(item => item.desk === desk) ?? (!desk ? editors[0] : undefined);
    if (editor) {
      openSession(editor.desk, editor.session);
      return;
    }
  } else if (desk) {
    const business = desk.sessions.find(item => !item.archived && !item.workbenchAuthoring && !item.customer);
    if (business) {
      openSession(desk, business);
      return;
    }
  }
  securities.active = true;
  securities.selecting = true;
  securities.builder = edit;
}

const { confirm } = useConfirmDialog();

const renamingWorkbench = ref<Desk>();
const workbenchName = ref('');
const renameConflict = computed(() => {
  const desk = renamingWorkbench.value;
  return Boolean(desk && isWorkbenchNameTaken(workbenchName.value, desk.id));
});

function startWorkbenchRename(desk: Desk): void {
  workbenchName.value = desk.name;
  renamingWorkbench.value = desk;
}

function saveWorkbenchName(): void {
  const desk = renamingWorkbench.value;
  const name = workbenchName.value.trim();
  if (!desk || desk.archived || !name || renameConflict.value) return;
  desk.name = name;
  renamingWorkbench.value = undefined;
}

async function archiveWorkbench(desk: Desk): Promise<void> {
  await confirm({
    title: '归档工作台',
    message: `确定归档「${desk.name}」？会话和资料会保留，可在「设置 → 已归档的会话」中恢复。`,
    confirmLabel: '归档',
    initialFocus: 'cancel',
    action: () => setWorkbenchArchived(desk, true),
  });
}
const expandedCustomer = ref<{ deskId: string; name: string } | null>(null);
const activeCustomers = computed(() => {
  const desk = securities.desks.find((item) => item.id === securities.deskId);
  const name = desk?.sessions.find((session) => session.id === securities.sessionId)?.customer;
  return desk && name ? { deskId: desk.id, name } : null;
});
watch(
  activeCustomers,
  (customer) => {
    expandedCustomer.value = customer;
  },
  { immediate: true }
);
function isCustomerExpanded(desk: Desk, name: string): boolean {
  return expandedCustomer.value?.deskId === desk.id && expandedCustomer.value.name === name;
}
function toggleCustomer(desk: Desk, name: string): void {
  expandedCustomer.value = isCustomerExpanded(desk, name) ? null : { deskId: desk.id, name };
}
function measureDeskName(event: MouseEvent): void {
  if (!props.desktop || !(event.currentTarget instanceof HTMLElement)) return;
  const box = event.currentTarget.querySelector<HTMLElement>('.sidebar-session-title');
  const text = box?.querySelector<HTMLElement>('.sidebar-session-title-inner') ?? null;
  measureSidebarSessionTitle(box, text);
}

function toggleDesk(desk: Desk): void {
  if (securities.expanded.includes(desk.id))
    securities.expanded = securities.expanded.filter((id) => id !== desk.id);
  else securities.expanded.push(desk.id);
}
function sessions(desk: Desk, customer: string): Session[] {
  return desk.sessions
    .filter((session) => !session.workbenchAuthoring && session.customer === customer && session.archived === showArchived.value)
    .toSorted(
      (a, b) =>
        Number(Boolean(b.isGeneralHome)) - Number(Boolean(a.isGeneralHome))
    );
}
function customers(desk: Desk): string[] {
  return [
    ...new Set(
      desk.sessions
        .filter((item) => !item.workbenchAuthoring && item.customer && item.archived === showArchived.value)
        .map((item) => item.customer)
    ),
  ];
}
function sessionTitle(session: Session): string {
  return workbenchSessionTitle(session, session.kimiSessionId ? props.realTitles[session.kimiSessionId] : undefined);
}
function sessionStatusLabel(session: Session): string {
  if (session.kimiSessionId) {
    switch (props.realStatuses[session.kimiSessionId]) {
      case 'running': return '生成中';
      case 'awaiting-question': return '待回答';
      case 'awaiting-approval': return '待确认';
      case 'aborted': return '执行失败';
      case 'unread': return '有新内容';
      default: return '';
    }
  }
  if (session.status === 'loading') return '演示中';
  if (session.status === 'waiting') return '待回答';
  return '';
}
function rename(session: Session): void {
  const name = window.prompt('对话名称', session.name);
  if (name?.trim()) session.name = name.trim();
}
</script>

<template>
  <section class="securities-nav" :class="{ 'desktop-workbench-list': desktop }" aria-label="证券工作台">
    <SegmentedControl
      class="mode-switch"
      aria-label="工作台模式切换"
      size="sm"
      :model-value="building ? 'builder' : 'business'"
      :options="[{ value: 'business', label: '工作台模式' }, { value: 'builder', label: '构建者模式' }]"
      @update:model-value="switchMode"
    />
    <section v-if="building" aria-label="工作台构建者">
      <div class="nav-heading">
        <h2 class="nav-title">工作台构建者</h2>
      </div>
      <div class="desk-sessions">
        <WorkbenchSessionRow
          v-for="{ desk, session } in builderSessions"
          :key="session.id"
          :archived="false"
          :title="desk.name"
          :status-label="session.workbenchAuthoring ? sessionStatusLabel(session) : '正在准备'"
          :desktop="desktop"
          :time="desktop ? sessionTime(session) : undefined"
          :selected="!securities.selecting && securities.sessionId === session.id"
          @open="session.workbenchAuthoring && openSession(desk, session)"
        />
      </div>
    </section>
    <template v-else>
    <div class="nav-heading">
      <button
        type="button"
        class="nav-title"
        @click="
          securities.active = true;
          securities.selecting = visibleWorkbenches.length === 0;
        "
      >
        <span>我的工作台</span>
      </button>
      <button
        type="button"
        v-if="!desktop"
        class="icon"
        aria-label="新建工作台"
        title="新建工作台"
        @click="
          securities.active = true;
          securities.selecting = true;
        "
      >
        <Icon name="plus" size="sm" />
      </button>
    </div>
    <div v-for="desk in visibleWorkbenches" :key="desk.id" class="desk">
      <div class="desk-line" :class="{ active: securities.active && !securities.selecting && securities.deskId === desk.id && (!desktop || !activeSession()) }">
        <button type="button" class="desk-name" :aria-expanded="securities.expanded.includes(desk.id)" @mouseenter="measureDeskName" @click="toggleDesk(desk)">
          <Icon class="desk-chevron" :name="securities.expanded.includes(desk.id) ? 'chevron-down' : 'chevron-right'" size="sm" />
          <svg class="desk-folder" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" />
          </svg>
          <span :class="{ 'sidebar-session-title': desktop }"><span :class="{ 'sidebar-session-title-inner': desktop }">{{ desk.name }}</span></span>
        </button>
        <button
          v-if="desktop"
          type="button"
          class="icon"
          :aria-label="`重命名${desk.name}`"
          title="重命名工作台"
          @click="startWorkbenchRename(desk)"
        >
          <Icon name="pencil" size="sm" />
        </button>
        <button
          v-if="!desktop"
          type="button"
          class="icon"
          :aria-label="`在${desk.name}新建会话`"
          @click="newSession(desk)"
        >
          <Icon name="plus" size="sm" />
        </button>
        <button
          v-if="desktop"
          type="button"
          class="icon"
          :aria-label="`归档${desk.name}`"
          title="归档工作台"
          @click="archiveWorkbench(desk)"
        >
          <Icon name="archive" size="sm" />
        </button>
      </div>
      <div v-if="securities.expanded.includes(desk.id)" class="desk-sessions">
        <WorkbenchSessionRow
          v-for="session in sessions(desk, '')"
          :key="session.id"
          :archived="session.archived"
          :title="sessionTitle(session)"
          :status-label="sessionStatusLabel(session)"
          :desktop="desktop"
          :time="desktop ? sessionTime(session) : undefined"
          :selected="securities.active && !securities.selecting && securities.sessionId === session.id"
          @open="openSession(desk, session)"
          @rename="rename(session)"
          @archive="session.archived = !session.archived"
        />
        <div v-for="customer in customers(desk)" :key="customer" class="customer">
          <div class="customer-head">
            <button type="button" class="customer-toggle" :aria-expanded="isCustomerExpanded(desk, customer) || showArchived" @click="toggleCustomer(desk, customer)">
              <Icon :name="isCustomerExpanded(desk, customer) ? 'chevron-down' : 'chevron-right'" size="sm" />
              <span>{{ customer }}</span></button
            ><button
              type="button"
              class="icon small"
              :aria-label="`为${customer}新建会话`"
              @click="newSession(desk, customer)"
            >
              <Icon name="plus" size="sm" />
            </button>
          </div>
          <WorkbenchSessionRow
            v-for="session in sessions(desk, customer)"
            v-show="isCustomerExpanded(desk, customer) || showArchived"
            :key="session.id"
            class="customer-session"
            :archived="session.archived"
            :title="sessionTitle(session)"
            :status-label="sessionStatusLabel(session)"
            :desktop="desktop"
            :time="desktop ? sessionTime(session) : undefined"
            :selected="securities.active && !securities.selecting && securities.sessionId === session.id"
            @open="openSession(desk, session)"
            @rename="rename(session)"
            @archive="session.archived = !session.archived"
          />
        </div>
      </div>
    </div>
    <button
      v-if="!desktop && (showArchived || visibleWorkbenches.some((desk) => desk.sessions.some((session) => session.archived)))"
      type="button"
      class="archive"
      @click="showArchived = !showArchived"
    >
      {{ showArchived ? '返回当前会话' : '已归档的会话' }}
    </button>
    <Dialog :open="Boolean(renamingWorkbench)" title="重命名工作台" size="sm" initial-focus="input" @close="renamingWorkbench = undefined">
      <Input v-model="workbenchName" aria-label="工作台名称" :maxlength="30" @keydown.enter.prevent="saveWorkbenchName" />
      <p v-if="renameConflict" class="rename-error" role="alert">已有同名工作台，请换一个名称。</p>
      <template #foot>
        <Button variant="secondary" @click="renamingWorkbench = undefined">取消</Button>
        <Button variant="primary" :disabled="!workbenchName.trim() || renameConflict" @click="saveWorkbenchName">保存</Button>
      </template>
    </Dialog>
    </template>
  </section>
</template>

<style scoped>
.securities-nav {
  flex: none;
  padding: 0 16px 12px;
  color: var(--color-text-muted);
  font-size: 12px;
}
.mode-switch {
  margin-bottom: var(--space-2);
  width: 100%;
}
.nav-heading,
.desk-line,
.customer-head {
  display: flex;
  align-items: center;
  gap: 2px;
}
.nav-heading {
  min-height: 28px;
  margin-bottom: 8px;
  padding: 0 8px;
}
.nav-title,
.desk-name,
.customer-toggle,
.archive,
.icon {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.nav-title {
  flex: 1;
  padding: 0;
  text-align: left;
}
.icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 6px;
  color: var(--color-text-faint);
}
.icon:hover,
.desk-name:hover,
.customer-toggle:hover {
  background: var(--color-hover);
  color: var(--color-accent);
}
.desk + .desk {
  margin-top: 5px;
}
.desk-line {
  min-height: 40px;
  padding: 0 4px;
  border-radius: 7px;
}
.securities-nav:not(.desktop-workbench-list) .desk:has(.session-line.selected) > .desk-line { background: var(--color-accent-soft); color: var(--color-accent); }
.desk-name {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  min-height: 38px;
  padding: 5px 2px;
  border-radius: 5px;
  font-size: 13px;
  text-align: left;
}
.desk-name > span,
.customer-toggle span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.desk-name :deep(svg),
.customer-toggle :deep(svg) {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--color-text-faint);
}
.desk-sessions {
  margin: 4px 2px 10px 29px;
  padding-left: 8px;
  border-left: 1px solid var(--color-line-strong);
}
.customer-head {
  min-height: 35px;
  justify-content: space-between;
}
.customer-toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  min-height: 35px;
  padding: 7px 8px;
  border-radius: 5px;
  text-align: left;
}
.archive {
  padding: 10px 8px;
  font-size: 12px;
  text-align: left;
  color: var(--color-text-faint);
}
.archive:hover {
  color: var(--color-accent);
}
button:focus-visible {
  outline: none;
  box-shadow: var(--p-focus-ring);
}
.desk-line.active {
  color: var(--color-yanxu-accent);
  background: var(--color-yanxu-accent-soft);
  border-radius: 7px;
}
:global(html[data-color-scheme='dark'] .securities-nav .desk-line.active) {
  color: var(--color-yanxu-icon-dark);
  background: var(--color-yanxu-icon-bg-dark);
}
@media (prefers-color-scheme: dark) {
  :global(html[data-color-scheme='system'] .securities-nav .desk-line.active) { color: var(--color-yanxu-icon-dark); background: var(--color-yanxu-icon-bg-dark); }
}
.desk-name {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  padding: 6px 4px;
  border-radius: 5px;
}
.desk-folder {
  flex: 0 0 17px;
  width: 17px;
  height: 17px;
}

.desktop-workbench-list {
  --workbench-session-action-width: 24px;
  padding-inline: var(--sb-inset);
}
.desktop-workbench-list .nav-heading {
  margin-bottom: var(--space-1);
  padding-inline: calc(var(--sb-pad-x) - var(--sb-inset));
}
.desktop-workbench-list .nav-title {
  font-size: var(--text-xs);
  font-weight: var(--weight-medium);
}
.desktop-workbench-list .desk + .desk {
  margin-top: 0;
}
.desktop-workbench-list .desk-line {
  min-height: 34px;
  padding-inline: calc(var(--sb-pad-x) - var(--sb-inset)) 0;
  border-radius: var(--radius-sm);
}
.desktop-workbench-list .desk-line:not(.active):hover {
  background: var(--sb-hover, var(--color-hover));
}
.desktop-workbench-list .desk-line.active {
  background: var(--sb-selected, var(--color-selected));
  color: var(--color-text);
}
.desktop-workbench-list .desk-line > .icon {
  width: var(--workbench-session-action-width, 24px);
}
@media (hover: hover) {
  .desktop-workbench-list .desk-line:not(:hover):not(:has(:focus-visible)) > .icon {
    display: none;
  }
}
.rename-error {
  margin: var(--space-2) 0 0;
  color: var(--color-danger);
}
.desktop-workbench-list .desk-name {
  min-height: 34px;
  padding: 0;
  gap: var(--sb-gap);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}
.desktop-workbench-list .desk-name:not(:hover) .sidebar-session-title-inner {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (prefers-reduced-motion: reduce) {
  .desktop-workbench-list .desk-name .sidebar-session-title-inner {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
.desktop-workbench-list .desk-name:hover {
  background: transparent;
  color: inherit;
}
.desktop-workbench-list .desk-chevron,
.desktop-workbench-list :deep(.session::before) {
  display: none;
}
.desktop-workbench-list .desk-sessions {
  margin: var(--space-1) 0 0;
  --workbench-session-indent: calc(var(--sb-pad-x) - var(--sb-inset) + 24px);
  padding-left: 0;
  border: 0;
}
</style>

<style scoped src="@moonshot-ai/app-components/sidebar-session-row.css" />
