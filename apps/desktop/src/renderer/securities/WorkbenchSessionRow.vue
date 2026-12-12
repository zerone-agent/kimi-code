<script setup lang="ts">
import { Icon } from '@moonshot-ai/app-ui';
import type { Session } from './state';

defineProps<{ session: Session; selected: boolean }>();
const emit = defineEmits<{ open: []; rename: []; archive: [] }>();
</script>

<template>
  <div class="session-line" :class="{ selected }">
    <button class="session" type="button" @click="emit('open')">
      <span class="session-title">{{ session.name }}</span>
      <small v-if="session.status === 'loading'">演示中</small>
      <small v-else-if="session.status === 'waiting'">待回答</small>
    </button>
    <button class="icon small" type="button" aria-label="重命名会话" @click="emit('rename')"><Icon name="pencil" size="sm" /></button>
    <button class="icon small" type="button" :aria-label="session.archived ? '恢复会话' : '归档会话'" @click="emit('archive')">
      <Icon :name="session.archived ? 'undo' : 'archive'" size="sm" />
    </button>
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
.session-line.selected {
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
.session:hover,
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
button:focus-visible {
  outline: none;
  box-shadow: var(--p-focus-ring);
}
</style>
