<script setup lang="ts">
defineProps<{ label: string; page: number; pages: number; total: number }>();
defineEmits<{ change: [page: number] }>();
</script>

<template>
  <nav v-if="pages > 1" class="list-pager" :aria-label="label + '分页'">
    <span>共 {{ total }} 项</span>
    <button type="button" :disabled="page <= 1" @click="$emit('change', page - 1)">上一页</button>
    <span aria-live="polite">{{ page }} / {{ pages }}</span>
    <button type="button" :disabled="page >= pages" @click="$emit('change', page + 1)">下一页</button>
  </nav>
</template>

<style scoped>
.list-pager { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0 14px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.list-pager span:first-child { margin-right: auto; }
.list-pager button { padding: 6px 9px; border-radius: 6px; border: 1px solid var(--line); color: var(--accent); background: var(--paper); cursor: pointer; }
.list-pager button:hover:not(:disabled) { background: var(--tint); }
.list-pager button:disabled { opacity: .45; cursor: default; }
</style>
