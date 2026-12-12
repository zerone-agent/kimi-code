<script setup lang="ts">
import type { Session } from './state';

defineProps<{ session: Session; selected: boolean }>();
const emit = defineEmits<{ open: []; rename: []; archive: [] }>();
</script>

<template>
  <div class="session-line" :class="{ selected }">
    <button class="session" type="button" @click="emit('open')">
      {{ session.name }}
      <small v-if="session.status === 'loading'">演示中</small>
      <small v-else-if="session.status === 'waiting'">待回答</small>
    </button>
    <button class="icon small" type="button" aria-label="重命名会话" @click="emit('rename')">⋯</button>
    <button class="icon small" type="button" :aria-label="session.archived ? '恢复会话' : '归档会话'" @click="emit('archive')">
      {{ session.archived ? '↶' : '⌑' }}
    </button>
  </div>
</template>

<style scoped>
.session-line {
  display: flex;
  align-items: center;
  gap: 3px;
  padding-left: 14px;
  border-radius: 5px;
}
.session-line.selected {
  background: var(--color-bg-hover, rgba(120, 130, 120, 0.15));
}
.session-line.customer-session {
  padding-left: 29px;
}
.session,
.icon {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.session:hover,
.icon:hover {
  background: var(--color-bg-hover, rgba(120, 130, 120, 0.12));
}
.session {
  text-align: left;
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
.icon.small {
  border-radius: 5px;
  font-size: 13px;
  width: 21px;
  height: 22px;
}
</style>
