<script setup lang="ts">
import type { Draft, Material } from './state';

defineProps<{ sent: boolean; sources: Material[]; drafts: Draft[] }>();
defineEmits<{ openSource: [item: Material]; openDraft: [id: string] }>();
</script>

<template>
  <div class="reply-results" :class="{ sent }">
    <div class="result-row">
      <span>{{ sent ? (sources.every(source => source.kind === '行情') ? '已发送行情' : '已发送资料') : '引用证据' }}（{{ sources.length }}）</span>
      <span v-if="!sources.length">出处待核实</span>
      <button v-for="source in sources" :key="source.id + source.version" type="button"
        :title="source.name + ' · ' + source.version" @click="$emit('openSource', source)">
        {{ source.name }}
        <small v-if="sent">{{ source.version }}</small>
        <small v-if="source.provenance === 'demo'">示例</small> ↗
      </button>
    </div>
    <div v-if="drafts.length" class="result-row">
      <span>产物（{{ drafts.length }}）</span>
      <button v-for="draft in drafts" :key="draft.id" class="result-draft" type="button" @click="$emit('openDraft', draft.id)">
        {{ draft.name }} <small>{{ draft.savedRevision ? '草稿 · 曾保存 v' + draft.savedRevision : '草稿 · 未共享' }}</small> ↗
      </button>
    </div>
  </div>
</template>

<style scoped>
.reply-results { display: grid; gap: 9px; max-width: 100%; margin: 14px 0 6px; font-size: 13px; }
.result-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; min-width: 0; }
.result-row > span { color: var(--muted); font-size: 12px; }
.result-row > span:first-child { min-width: 82px; }
.result-row button { text-align: left; cursor: pointer; padding: 7px 10px; color: var(--accent); background: var(--tint); border: 1px solid transparent; border-radius: 8px; line-height: 1.55; overflow-wrap: anywhere; max-width: 100%; }
.result-row button:hover, .result-row button:focus-visible { border-color: currentColor; }
.result-row small { font-size: 11px; margin-left: 4px; color: var(--muted); }
.sent { margin: 5px 0; }
.sent .result-row { justify-content: flex-end; }
.sent button { padding: 3px 6px; font-size: 12px; background: transparent; border-color: var(--line); }
.result-row .result-draft { font-weight: 600; }
</style>
