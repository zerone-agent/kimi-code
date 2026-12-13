<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SidebarArea } from '@moonshot-ai/app-client/client';
import SecuritiesIcon from '../components/securities/SecuritiesIcon.vue';

defineProps<{ area: SidebarArea }>();
const emit = defineEmits<{ change: [area: SidebarArea] }>();
const { t } = useI18n();
const options = computed(() => [
  { value: 'work' as const, label: t('hostedChat.workTab'), icon: 'briefcase-2' },
  { value: 'chat' as const, label: t('hostedChat.chatTab'), icon: 'message-circle' },
]);
</script>

<template>
  <div class="sidebar-area-tabs" role="tablist" :aria-label="t('hostedChat.sidebarArea')">
    <button
      v-for="option in options"
      :key="option.value"
      class="sidebar-area-tab"
      type="button"
      role="tab"
      :aria-selected="area === option.value"
      @click="emit('change', option.value)"
    >
      <SecuritiesIcon :name="option.icon" />
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.sidebar-area-tabs {
  display: flex;
  flex: none;
  gap: 2px;
  margin: 0 16px var(--space-2);
  padding: 4px;
  border-radius: 9px;
  background: var(--color-line);
}
.sidebar-area-tab {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  padding: 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 13px;
  line-height: 1.6;
  cursor: pointer;
}
.sidebar-area-tab :deep(svg) { width: 17px; height: 17px; }
.sidebar-area-tab[aria-selected="true"] {
  background: var(--color-bg);
  color: var(--color-accent);
  font-weight: 600;
}
.sidebar-area-tab:hover { color: var(--color-accent); }
.sidebar-area-tab:focus-visible { outline: none; box-shadow: var(--p-focus-ring); }
</style>
