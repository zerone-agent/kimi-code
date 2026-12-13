<script setup lang="ts">
import { ref } from 'vue';
import { measureSidebarSessionTitle } from '@moonshot-ai/app-components/support';
import { Icon } from '@moonshot-ai/app-ui';

defineProps<{ title: string; statusLabel: string; archived: boolean; selected: boolean; desktop?: boolean; time?: string; hideActions?: boolean }>();
const titleBox = ref<HTMLElement | null>(null);
const titleText = ref<HTMLElement | null>(null);
const emit = defineEmits<{ open: []; rename: []; archive: [] }>();
</script>

<template>
  <div class="session-line" :class="{ selected, 'sidebar-session-row': desktop, on: desktop && selected, 'no-actions': hideActions }" @mouseenter="desktop && measureSidebarSessionTitle(titleBox, titleText)">
    <button class="session" type="button" :title="title" :aria-current="selected ? 'true' : undefined" @click="emit('open')">
      <span ref="titleBox" class="session-title" :class="{ 'sidebar-session-title': desktop }"><span ref="titleText" :class="{ 'sidebar-session-title-inner': desktop }">{{ title }}</span></span>
      <small v-if="statusLabel">{{ statusLabel }}</small>
    </button>
    <div class="session-meta">
      <span v-if="desktop && time" class="sidebar-session-time">{{ time }}</span>
      <div v-if="!hideActions" class="session-actions">
        <button class="icon small" type="button" aria-label="重命名会话" @click="emit('rename')"><Icon name="pencil" size="sm" /></button>
        <button class="icon small" type="button" :aria-label="archived ? '恢复会话' : '归档会话'" @click="emit('archive')">
          <Icon :name="archived ? 'undo' : 'archive'" size="sm" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.session-line {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 35px;
  border-radius: 5px;
  color: var(--color-text-muted);
  font-size: 12px;
}
.session-line + .session-line {
  margin-top: 2px;
}
.session-line.selected:not(.sidebar-session-row) {
  background: var(--color-accent-soft);
  color: var(--color-accent);
}
.session-line.customer-session {
  margin-left: 12px;
  padding-left: 8px;
  border-left: 1px solid var(--color-line);
  border-radius: 0 5px 5px 0;
}
.session,
.icon {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.session-line:not(.sidebar-session-row) .session:hover,
.icon:hover {
  background: var(--color-hover);
  color: var(--color-accent);
}
.session {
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
.session::before {
  content: '';
  flex: none;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--color-line-strong);
}
.selected .session::before {
  background: var(--color-accent);
}
.session-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session small {
  flex: none;
  font-size: 10px;
  color: var(--color-text-faint);
}
.icon.small {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 28px;
  padding: 0;
  border-radius: 5px;
  color: var(--color-text-faint);
}
.session-meta,
.session-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
}
.sidebar-session-row {
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}
.sidebar-session-row .session {
  padding-inline-start: var(--workbench-session-indent, 8px);
}
.sidebar-session-row:hover .session-title.scrollable {
  text-overflow: clip;
}
.sidebar-session-row .session-meta {
  display: grid;
  justify-items: end;
}
.sidebar-session-row .session-actions,
.sidebar-session-row .sidebar-session-time {
  grid-area: 1 / 1;
}
.sidebar-session-row .sidebar-session-time {
  margin-inline-end: calc((var(--workbench-session-action-width, 24px) - 14px) / 2);
}
.sidebar-session-row .session-actions {
  opacity: 0;
  pointer-events: none;
}
.sidebar-session-row:is(:hover, :focus-within) .session-actions {
  opacity: 1;
  pointer-events: auto;
}
.sidebar-session-row:not(.no-actions):is(:hover, :focus-within) .sidebar-session-time {
  visibility: hidden;
}
.sidebar-session-row .icon.small {
  width: var(--workbench-session-action-width, 24px);
}
button:focus-visible {
  outline: none;
  box-shadow: var(--p-focus-ring);
}
</style>

<style scoped src="@moonshot-ai/app-components/sidebar-session-row.css" />
