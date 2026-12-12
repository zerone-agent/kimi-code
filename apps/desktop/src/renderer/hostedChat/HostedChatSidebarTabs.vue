<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { SegmentedControl } from '@moonshot-ai/app-ui';
import type { SidebarArea } from '@moonshot-ai/app-client/client';

defineProps<{ area: SidebarArea }>();
const emit = defineEmits<{ change: [area: SidebarArea] }>();
const { t } = useI18n();
const options = computed(() => [
  { value: 'work', label: t('hostedChat.workTab') },
  { value: 'chat', label: t('hostedChat.chatTab') },
]);
</script>

<template>
  <SegmentedControl
    class="sidebar-area-tabs"
    size="sm"
    :aria-label="t('hostedChat.sidebarArea')"
    :model-value="area"
    :options="options"
    @update:model-value="emit('change', $event === 'chat' ? 'chat' : 'work')"
  />
</template>

<style scoped>
.sidebar-area-tabs {
  display: flex;
  flex: none;
  flex-wrap: nowrap;
  margin: var(--space-1) var(--space-2) var(--space-2);
}
.sidebar-area-tabs :deep(.ui-seg__item) { flex: 1; }
</style>
