<script setup lang="ts">
import { computed, inject, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import { track } from '@moonshot-ai/app-client/contracts';
import { panelApiKey } from '@moonshot-ai/app-client/panel';
import { Icon, IconButton } from '@moonshot-ai/app-ui';

const { t } = useI18n();

const panelApi = inject(panelApiKey, undefined);
const panelOpen = computed(() => panelApi?.isVisible() ?? false);

function toggleRightPanel(): void {
  track('session_menu_action', { action: 'togglePanel' });
  panelApi?.togglePanel();
  void nextTick(() => {
    document.querySelector<HTMLElement>('.ptb-hide')?.focus();
  });
}
</script>

<template>
  <div class="ch-toggles">
    <IconButton
      v-if="panelApi && !panelOpen"
      class="ch-panel"
      :label="t('panel.openPanel')"
      :tooltip="t('panel.openPanel')"
      @click="toggleRightPanel"
    >
      <Icon name="panel-expand-right" size="sm" />
    </IconButton>
  </div>
</template>

<style scoped>
.ch-toggles {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.ch-toggles button { -webkit-app-region: no-drag; }
.ch-toggles .ch-panel { width: var(--icon-button-sm); height: var(--icon-button-sm); border-radius: var(--radius-sm); }
.ch-toggles .ch-panel :deep(svg) { width: var(--p-ic-md); height: var(--p-ic-md); }
</style>
