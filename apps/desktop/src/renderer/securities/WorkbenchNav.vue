<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SessionDisplayStatus } from '@moonshot-ai/app-core/lib';
import { clearUnboundWorkbenchSessions, newSession, openSession, securities, type Desk, type Session } from './state';
import { clearOrphanWorkbenchDrafts, orphanWorkbenchDraftKeys } from './orphan-drafts';

const props = withDefaults(defineProps<{ realStatuses?: Record<string, SessionDisplayStatus>; realTitles?: Record<string, string> }>(), { realStatuses: () => ({}), realTitles: () => ({}) });

const orphanDraftResult = ref<string | null>(null);
const liveWorkbenchSessionIds = () => securities.desks.flatMap((desk) => desk.sessions.map((session) => session.id));
function clearOrphanDrafts(): void {
  try {
    const keys = orphanWorkbenchDraftKeys(localStorage, liveWorkbenchSessionIds());
    if (!window.confirm(`将清理 ${keys.length} 条已删除工作台会话的输入框缓存，保留当前会话和真实 Kimi 会话的缓存。`)) return;
    orphanDraftResult.value = `已清理 ${clearOrphanWorkbenchDrafts(localStorage, liveWorkbenchSessionIds())} 条缓存`;
  } catch {
    orphanDraftResult.value = '清理缓存失败，请检查浏览器存储权限';
  }
}
const showArchived = ref(false);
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
function toggleDesk(desk: Desk): void {
  if (securities.expanded.includes(desk.id))
    securities.expanded = securities.expanded.filter((id) => id !== desk.id);
  else securities.expanded.push(desk.id);
}
function sessions(desk: Desk, customer: string): Session[] {
  return desk.sessions
    .filter((session) => session.customer === customer && session.archived === showArchived.value)
    .toSorted(
      (a, b) =>
        Number(Boolean(b.isGeneralHome)) - Number(Boolean(a.isGeneralHome)) || b.updated - a.updated
    );
}
function customers(desk: Desk): string[] {
  return [
    ...new Set(
      desk.sessions
        .filter((item) => item.customer && item.archived === showArchived.value)
        .map((item) => item.customer)
    ),
  ];
}
function confirmClearUnboundSessions(): void {
  if (window.confirm('将删除所有未关联 Kimi 真实会话的工作台会话及其草稿，并移除清理后为空的工作台。已关联真实会话和其所在工作台的共享资料会保留。此操作无法在页面内撤销。')) clearUnboundWorkbenchSessions();
}
function sessionTitle(session: Session): string {
  return session.name === '新对话' && session.kimiSessionId ? props.realTitles[session.kimiSessionId] || session.name : session.name;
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
  <section class="securities-nav" aria-label="证券工作台">
    <div class="nav-heading">
      <button
        type="button"
        class="nav-title"
        @click="
          securities.active = true;
          securities.selecting = securities.desks.length === 0;
        "
      >
        ▦ <span>我的工作台</span>
      </button>
      <button
        type="button"
        class="icon"
        aria-label="新建工作台"
        title="新建工作台"
        @click="
          securities.active = true;
          securities.selecting = true;
        "
      >
        ＋
      </button>
    </div>
    <div v-for="desk in securities.desks" :key="desk.id" class="desk">
      <div class="desk-line" :class="{ active: securities.active && securities.deskId === desk.id }">
        <button type="button" class="desk-name" @click="toggleDesk(desk)">
          <span class="desk-chevron" aria-hidden="true">{{ securities.expanded.includes(desk.id) ? '⌄' : '›' }}</span>
          <svg class="desk-folder" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" />
          </svg>
          <span class="desk-label">{{ desk.name }}</span>
        </button>
        <button
          type="button"
          class="icon"
          :aria-label="`在${desk.name}新建会话`"
          @click="newSession(desk)"
        >
          ＋
        </button>
      </div>
      <template v-if="securities.expanded.includes(desk.id)">
        <div
          v-for="session in sessions(desk, '')"
          :key="session.id"
          class="session-line"
          :class="{
            selected: securities.active && securities.sessionId === session.id,
          }"
        >
          <button class="session" type="button" @click="openSession(desk, session)">
            {{ sessionTitle(session) }}
            <small v-if="sessionStatusLabel(session)">{{ sessionStatusLabel(session) }}</small>
          </button>
          <button class="icon small" type="button" aria-label="重命名会话" @click="rename(session)">
            ⋯
          </button>
          <button
            class="icon small"
            type="button"
            :aria-label="session.archived ? '恢复会话' : '归档会话'"
            @click="session.archived = !session.archived"
          >
            {{ session.archived ? '↶' : '⌑' }}
          </button>
        </div>
        <div v-for="customer in customers(desk)" :key="customer" class="customer">
          <div class="customer-head">
            <button type="button" class="customer-toggle" @click="toggleCustomer(desk, customer)">
              {{ isCustomerExpanded(desk, customer) ? '⌄' : '›' }}
              {{ customer }}</button
            ><button
              type="button"
              class="icon small"
              :aria-label="`为${customer}新建会话`"
              @click="newSession(desk, customer)"
            >
              ＋
            </button>
          </div>
          <div
            v-for="session in sessions(desk, customer)"
            v-show="isCustomerExpanded(desk, customer) || showArchived"
            :key="session.id"
            class="session-line customer-session"
            :class="{
              selected: securities.active && securities.sessionId === session.id,
            }"
          >
            <button class="session" type="button" @click="openSession(desk, session)">
              {{ sessionTitle(session) }}
              <small v-if="sessionStatusLabel(session)">{{ sessionStatusLabel(session) }}</small>
            </button>
            <button
              class="icon small"
              type="button"
              aria-label="重命名会话"
              @click="rename(session)"
            >
              ⋯
            </button>
            <button
              class="icon small"
              type="button"
              :aria-label="session.archived ? '恢复会话' : '归档会话'"
              @click="session.archived = !session.archived"
            >
              {{ session.archived ? '↶' : '⌑' }}
            </button>
          </div>
        </div>
      </template>
    </div>
    <button type="button" class="archive" @click="clearOrphanDrafts">清理已删除会话的输入框缓存</button>
    <div v-if="orphanDraftResult" role="status">{{ orphanDraftResult }}</div>
    <button
      v-if="securities.desks.some((desk) => desk.sessions.some((session) => !session.kimiSessionId))"
      type="button"
      class="archive"
      @click="confirmClearUnboundSessions"
    >
      清理未关联真实会话
    </button>
    <button
      v-if="securities.desks.length"
      type="button"
      class="archive"
      @click="showArchived = !showArchived"
    >
      {{ showArchived ? '返回当前会话' : '已归档的会话' }}
    </button>
  </section>
</template>

<style scoped>
.securities-nav {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 10px 8px;
  color: var(--color-text-primary);
  font-size: 12px;
}
.nav-heading,
.desk-line,
.session-line,
.customer-head {
  display: flex;
  align-items: center;
  gap: 3px;
}
.nav-title,
.desk-name,
.session,
.archive {
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.nav-title {
  font-weight: 600;
  flex: 1;
  padding: 7px 4px;
}
.nav-title span {
  margin-left: 4px;
}
.icon {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  border-radius: 5px;
  font-size: 16px;
  width: 25px;
  height: 25px;
}
.icon:hover,
.desk-name:hover,
.session:hover {
  background: var(--color-bg-hover, rgba(120, 130, 120, 0.12));
}
.desk {
  margin: 3px 0;
}
.desk-line.active {
  color: #2b3f94;
  background: #eef1fb;
  border-radius: 7px;
}
:global(html[data-color-scheme='dark']) .desk-line.active {
  color: #b3c0ff;
  background: #303b58;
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
.desk-chevron {
  flex: 0 0 12px;
  text-align: center;
}
.desk-folder {
  flex: 0 0 17px;
  width: 17px;
  height: 17px;
}
.desk-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-line {
  padding-left: 14px;
  border-radius: 5px;
}
.session-line.selected {
  background: var(--color-bg-hover, rgba(120, 130, 120, 0.15));
}
.session {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 5px 3px;
}
.session small {
  font-size: 9px;
  color: var(--color-text-secondary);
  margin-left: 3px;
}
.small {
  font-size: 13px;
  width: 21px;
  height: 22px;
}
.customer-toggle {
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  flex: 1;
  padding: 0;
}
.customer-head {
  padding: 5px 0 2px 16px;
  color: var(--color-text-secondary);
  justify-content: space-between;
}
.customer-session {
  padding-left: 29px;
}
.archive {
  font-size: 11px;
  color: var(--color-text-secondary);
  padding: 6px 4px;
}
</style>
