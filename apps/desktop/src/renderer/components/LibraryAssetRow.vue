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
.kb-asset-row { width: 100%; display: flex; align-items: center; gap: 8px; box-sizing: border-box; min-height: 40px; border: 0; border-radius: var(--yanxu-control-radius, 10px); background: transparent; padding: 3px 8px; text-align: left; color: var(--color-text); cursor: pointer; }
.kb-asset-row:hover { background: var(--color-fill-1); }
.kb-asset-row.active { background: var(--color-fill-2, var(--color-fill-1)); }
.kb-file-icon { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: var(--color-fill-1); flex: none; }
.kb-file-icon :deep(svg) { width: 15px; height: 15px; }
.kb-asset-copy { min-width: 0; }
.kb-asset-copy strong { display: block; font-size: 13px; line-height: 18px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-asset-copy small { display: block; font-size: 11px; line-height: 16px; color: var(--color-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>