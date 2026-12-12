<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { newSession, openSession, securities, type Desk, type Session } from './state';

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
      <div class="desk-line">
        <button type="button" class="desk-name" @click="toggleDesk(desk)">
          {{ securities.expanded.includes(desk.id) ? '⌄' : '›' }}
          {{ desk.name }}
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
            {{ session.name }}
            <small v-if="session.status === 'loading'">演示中</small>
            <small v-else-if="session.status === 'waiting'">待回答</small>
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
              {{ session.name }}
              <small v-if="session.status === 'loading'">演示中</small>
              <small v-else-if="session.status === 'waiting'">待回答</small>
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
.desk-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 6px 4px;
  border-radius: 5px;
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
