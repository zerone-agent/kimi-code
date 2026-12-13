<script setup lang="ts">
import { Icon } from '@moonshot-ai/app-ui';
import { displayMeta, type KnowledgeAsset } from '@moonshot-ai/app-client/lib';

defineProps<{
  asset: KnowledgeAsset;
  active: boolean;
}>();

const emit = defineEmits<{
  select: [assetId: string];
}>();
</script>

<template>
  <button
    type="button"
    class="kb-asset-row"
    :class="{ active }"
    @click="emit('select', asset.id)"
  >
    <span class="kb-file-icon" :class="asset.type"><Icon :name="asset.type === 'meeting' ? 'microphone' : 'file-text'" /></span>
    <span class="kb-asset-copy">
      <strong :title="asset.title">{{ asset.title }}</strong>
      <small>{{ displayMeta(asset) }}</small>
    </span>
  </button>
</template>

<style scoped>
.kb-asset-row { width: 100%; display: flex; align-items: center; gap: 10px; border: 0; border-radius: 8px; background: transparent; padding: 9px 8px; text-align: left; color: var(--color-text); cursor: pointer; }
.kb-asset-row:hover { background: var(--color-fill-1); }
.kb-asset-row.active { background: var(--color-fill-2, var(--color-fill-1)); }
.kb-file-icon { display: grid; place-items: center; width: 24px; height: 27px; border-radius: 5px; background: var(--color-fill-1); flex: none; }
.kb-file-icon :deep(svg) { width: 15px; height: 15px; }
.kb-asset-copy { min-width: 0; }
.kb-asset-copy strong { display: block; font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-asset-copy small { display: block; font-size: 10px; color: var(--color-text-muted); }
</style>