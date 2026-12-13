<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { ThinkingBlock } from '@moonshot-ai/app-components';
import type { HostedThinkingGroup } from './events';

const props = defineProps<{ group: HostedThinkingGroup; streamText: string }>();
const { t } = useI18n();
const duration = computed(() => {
  const durations = props.group.items.flatMap((item) => item.role === 'thinking' && item.durationMs !== undefined ? [item.durationMs] : []);
  return durations.length ? durations.reduce((sum, value) => sum + value, 0) : undefined;
});
</script>

<template>
  <ThinkingBlock text="" :duration-ms="duration" :started-at="group.streaming?.startedAt" :streaming="!!group.streaming" mobile v-slot="{ open }">
    <div v-if="open" class="thinking-group-items">
      <template v-for="item in group.items" :key="item.id">
        <pre v-if="item.role === 'thinking'" class="think-text">{{ item.text }}</pre>
        <div v-else class="thinking-group-call">
          <div class="thinking-group-tool-name">{{ item.name ?? t('hostedChat.tool') }}</div>
          <p v-if="item.result?.text || item.result?.isError" :class="{ 'thinking-group-error': item.result.isError }">
            {{ item.result.text || t('hostedChat.toolFailed') }}
          </p>
        </div>
      </template>
      <pre v-if="streamText" class="think-text">{{ streamText }}</pre>
    </div>
  </ThinkingBlock>
</template>

<style scoped>
.thinking-group-items {
  display: grid;
  gap: var(--space-2);
}
.thinking-group-call {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}
.thinking-group-tool-name {
  color: var(--color-text);
  font-weight: var(--weight-medium);
}
.thinking-group-call p {
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.thinking-group-error { color: var(--color-danger); }
</style>
