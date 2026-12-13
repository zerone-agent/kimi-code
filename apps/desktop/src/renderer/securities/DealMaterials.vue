<script setup lang="ts">
import { computed, ref } from 'vue';
import { dealCases, dealSelection, type DealTask } from './dealMaterials';
import type { Material } from './state';

const props = defineProps<{ task: DealTask }>();
const emit = defineEmits<{ prepare: [task: DealTask, items: Material[]]; preview: [item: Material] }>();
const includeProof = ref(true);
const group = computed(() => dealCases[props.task]);
</script>

<template>
  <section class="deal-materials">
    <div class="deal-row">
      <strong>{{ task === 'missing' ? '项目收件' : task === 'crosscheck' ? '合同 08 · 结算核对' : '景明基金 · 会前选材' }}</strong>
      <small>演示材料</small>
    </div>
    <div class="deal-links">
      <button v-for="item in task === 'roadshow' ? group.core.slice(0, 1) : group.core" :key="item.id" type="button" @click="emit('preview', item)">{{ item.name }} ↗</button>
      <button type="button" @click="emit('preview', group.proof)">{{ group.proof.name }} ↗</button>
      <small v-if="task === 'roadshow'">含下方 3 份候选资料</small>
    </div>
    <div class="deal-row">
      <label><input v-model="includeProof" type="checkbox" /> 带入{{ group.proof.name }}</label>
      <button type="button" class="deal-add" @click="emit('prepare', task, dealSelection(task, includeProof))">{{ group.action }} ↗</button>
    </div>
    <small v-if="!includeProof">{{ group.absent }}。重新带入后生效。</small>
  </section>
</template>

<style scoped>
.deal-materials { border: 1px solid var(--line); background: var(--tint); border-radius: 12px; padding: 12px 14px; font-size: 13px; margin: 12px 0; }
.deal-row, .deal-links { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.deal-row { justify-content: space-between; }
.deal-links { margin: 10px 0; }
.deal-materials small { color: var(--muted); font-size: 12px; line-height: 1.7; }
.deal-materials button { background: transparent; border: 0; color: var(--accent); font: inherit; padding: 3px 0; cursor: pointer; }
.deal-materials button:hover { text-decoration: underline; }
.deal-materials label { display: inline-flex; gap: 5px; align-items: center; cursor: pointer; }
.deal-materials .deal-add { font-weight: 550; border-radius: 7px; color: var(--paper); background: var(--accent); padding: 7px 10px; }
.deal-materials .deal-add:hover { text-decoration: none; filter: brightness(1.1); }
.deal-materials button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
