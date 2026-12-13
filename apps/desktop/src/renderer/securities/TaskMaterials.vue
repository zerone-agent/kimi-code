<script setup lang="ts">
import { computed, ref } from 'vue';
import { accountSample, followupMaterial, forecastSample, reportSample, type CaseMode, type Contact } from './roleTasks';
import type { Material } from './state';

const props = defineProps<{ contacts?: Contact[]; customer?: string }>();
const emit = defineEmits<{ prepare: [id: 'morning' | 'followup' | 'account', materials: Material[]] }>();
const forecast = ref(true);
const mode = ref<CaseMode>('complete');
const sheet = computed(() => accountSample(props.customer ?? '', mode.value));
const followup = computed(() => followupMaterial(props.contacts ?? [], props.customer));
</script>

<template>
  <div class="task-materials">
    <template v-if="!contacts">
      <div class="case-title"><strong>星河制造 · 半年报</strong><span>教学演示</span></div>
      <p>本期实绩与去年同期对照{{ forecast ? '，附原团队预测。' : '，未选原预测。' }}</p>
      <div class="case-actions">
        <label><input v-model="forecast" type="checkbox" /> 带入原预测</label>
        <button type="button" @click="emit('prepare', 'morning', forecast ? [reportSample, forecastSample] : [reportSample])">选材准备晨会 ↗</button>
      </div>
    </template>
    <template v-else-if="!customer">
      <div class="case-title"><strong>今日跟进记录</strong><span>演示名单</span></div>
      <div class="case-actions">
        <span>逾期优先 · 仅准备沟通</span>
        <button v-if="followup" type="button" @click="emit('prepare', 'followup', [followup])">带入名单与待办 ↗</button>
      </div>
    </template>
    <template v-else>
      <div class="case-title"><strong>{{ customer }} · 账户核算</strong><span>独立教学样本</span></div>
      <select v-model="mode" aria-label="核算场景">
        <option value="complete">流水完整</option>
        <option value="missing">缺少转账流水</option>
        <option value="unbalanced">损益与流水不符</option>
      </select>
      <p v-for="line in sheet.content.split('\n').slice(1)" :key="line">{{ line }}</p>
      <div class="case-actions">
        <button v-if="followup" type="button" @click="emit('prepare', 'followup', [followup])">仅带入沟通记录</button>
        <button type="button" @click="emit('prepare', 'account', [sheet])">带入核算单解释账户 ↗</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.task-materials { background: var(--tint); border: 1px solid var(--line); border-radius: 12px; padding: 14px; margin: 12px 0; font-size: 13px; line-height: 1.6; }
.case-actions, .case-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.case-title span, .case-actions span { font-size: 12px; color: var(--muted); }
.task-materials p { margin: 6px 0; }
.case-actions { margin-top: 10px; }
.case-actions button { cursor: pointer; color: var(--accent); font-weight: 550; padding: 4px 0; }
.case-actions button:hover { text-decoration: underline; }
.task-materials select { margin-top: 8px; background: var(--bg); color: inherit; border: 1px solid var(--line); padding: 5px; border-radius: 6px; }
</style>
