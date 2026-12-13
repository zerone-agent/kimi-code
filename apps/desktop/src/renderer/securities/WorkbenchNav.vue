<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SessionDisplayStatus } from '@moonshot-ai/app-core/lib';
import { Icon } from '@moonshot-ai/app-ui';
import { newSession, openSession, securities, type Desk, type Session } from './state';
import WorkbenchSessionRow from './WorkbenchSessionRow.vue';

const props = withDefaults(defineProps<{ realStatuses?: Record<string, SessionDisplayStatus>; realTitles?: Record<string, string> }>(), { realStatuses: () => ({}), realTitles: () => ({}) });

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
        <span>我的工作台</span>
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
        <Icon name="plus" size="sm" />
      </button>
    </div>
    <div v-for="desk in securities.desks" :key="desk.id" class="desk">
      <div class="desk-line" :class="{ active: securities.active && securities.deskId === desk.id }">
        <button type="button" class="desk-name" :aria-expanded="securities.expanded.includes(desk.id)" @click="toggleDesk(desk)">
          <Icon :name="securities.expanded.includes(desk.id) ? 'chevron-down' : 'chevron-right'" size="sm" />
          <svg class="desk-folder" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2" />
          </svg>
          <span>{{ desk.name }}</span>
        </button>
        <button
          type="button"
          class="icon"
          :aria-label="`在${desk.name}新建会话`"
          @click="newSession(desk)"
        >
          <Icon name="plus" size="sm" />
        </button>
      </div>
      <div v-if="securities.expanded.includes(desk.id)" class="desk-sessions">
        <WorkbenchSessionRow
          v-for="session in sessions(desk, '')"
          :key="session.id"
          :archived="session.archived"
          :title="sessionTitle(session)"
          :status-label="sessionStatusLabel(session)"
          :selected="securities.active && securities.sessionId === session.id"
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
            :selected="securities.active && securities.sessionId === session.id"
            @open="openSession(desk, session)"
            @rename="rename(session)"
            @archive="session.archived = !session.archived"
          />
        </div>
      </div>
    </div>
    <button
      v-if="showArchived || securities.desks.some((desk) => desk.sessions.some((session) => session.archived))"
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
  flex: none;
  padding: 0 16px 12px;
  color: var(--color-text-muted);
  font-size: 12px;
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
.desk:has(.session-line.selected) > .desk-line { background: var(--color-accent-soft); color: var(--color-accent); }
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
.desk-name span,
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
  color: #2b3f94;
  background: #eef1fb;
  border-radius: 7px;
}
:global(html[data-color-scheme='dark'] .securities-nav .desk-line.active) {
  color: #b3c0ff;
  background: #303b58;
}
@media (prefers-color-scheme: dark) {
  :global(html[data-color-scheme='system'] .securities-nav .desk-line.active) { color: #b3c0ff; background: #303b58; }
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
</style>
