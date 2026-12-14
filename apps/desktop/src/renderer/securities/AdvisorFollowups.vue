<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AppAdvisorFollowup, AppAdvisorTaskTarget } from '@moonshot-ai/app-core/api';

import AdvisorVisits from './AdvisorVisits.vue';
import AdvisorCustomerActivity from './AdvisorCustomerActivity.vue';
import { useAdvisorFollowups } from './useAdvisorFollowups';

const props = defineProps<{ workspaceId: string; refreshKey?: string; resultRequest?: { id: string }; preparationsOnly?: boolean }>();
const emit = defineEmits<{ prompt: [prompt: string, target: AppAdvisorTaskTarget] }>();
const { followups, visits, loading, error, load } = useAdvisorFollowups(props.workspaceId, () => props.refreshKey);
const selectedId = ref('');
const analyses = computed(() => followups.value.filter(row => row.type === 'analysis'));
const analysis = computed(() => analyses.value.find(row => row.id === selectedId.value) ?? analyses.value[0]);
const preparations = computed(() => followups.value.filter(row => row.type === 'preparation'));
watch(() => props.resultRequest, (request) => {
  if (!request) return;
  selectedId.value = request.id;
  void load();
}, { immediate: true });
const selected = computed(() => preparations.value.find(row => row.id === selectedId.value));

function hasNewerActivity(result: AppAdvisorFollowup): boolean {
  return visits.value.some(visit =>
    (result.type === 'analysis' || result.customerId === visit.customerId) &&
    (visit.evidence.some(item => item.createdAt > result.createdAt) ||
      visit.archives.some(item => item.archivedAt > result.createdAt) ||
      visit.tasks.some(task => task.progress.some(item => item.at > result.createdAt))),
  );
}

function prepare(customerId: string, name: string): void {
  emit('prompt', `请为客户「${name}」（客户 ID：${customerId}）准备回访建议。请根据项目资料列出回访目标、开场建议、沟通提纲和待确认事项，并保存到回访工作台。`, { operation: 'preparation', customerId });
}
</script>

<template>
  <section class="advisor-page advisor-followups">
    <div class="section-title">
      <h2>{{ preparationsOnly ? '回访产物' : '回访' }}</h2>
      <button class="link" type="button" :disabled="loading" @click="load">刷新</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="selected">
      <button class="link" type="button" @click="selectedId = ''">{{ preparationsOnly ? '返回产物列表' : '返回客户名单' }}</button>
      <article class="info-card">
        <h3>{{ selected.sources[0]?.name }} · 回访建议</h3>
        <p v-if="hasNewerActivity(selected)" class="meta">客户记录已有更新，这份建议仍保留生成时的依据。</p>
        <AdvisorCustomerActivity v-if="!preparationsOnly" :customer-id="selected.customerId" :visits="visits" />
        <h4>回访目标</h4><p>{{ selected.goal }}</p>
        <h4>开场建议</h4><p>{{ selected.opening }}</p>
        <h4>沟通提纲</h4>
        <ul><li v-for="(item, index) in selected.talkingPoints" :key="index">{{ item }}</li></ul>
        <template v-if="selected.questions.length">
          <h4>待确认问题</h4>
          <ul><li v-for="(item, index) in selected.questions" :key="index">{{ item }}</li></ul>
        </template>
        <details v-if="selected.sources[0]">
          <summary>查看依据</summary>
          <p>{{ selected.sources[0].name }} · 手动录入</p>
          <p>{{ selected.sources[0].notes }}</p>
        </details>
      </article>
      <AdvisorVisits
        v-if="!preparationsOnly && visits.some(visit => visit.customerId === selected?.customerId && visit.draft)"
        :workspace-id="workspaceId"
        :customer-filter="selected.customerId"
        :refresh-key="refreshKey"
        mode="artifacts"
        @prompt="(prompt, target) => emit('prompt', prompt, target)"
      />
    </template>
    <template v-else>
      <p v-if="preparationsOnly && !preparations.length && !loading && !error" class="empty">还没有回访产物。</p>
      <template v-if="!preparationsOnly">
        <button class="primary" type="button" @click="emit('prompt', '请分析今天值得跟进的客户，按优先顺序给出联系原因、时间要求和依据，并保存到回访工作台。', { operation: 'analysis' })">分析今日待跟进客户</button>
        <p v-if="!analysis && !preparations.length && !loading && !error" class="empty">还没有回访分析结果。</p>
        <p v-if="analysis && hasNewerActivity(analysis)" class="meta">回访记录或待办已有更新，可重新分析。</p>
        <p v-if="analysis && !analysis.customers.length" class="empty">本次分析没有找到需要跟进的客户。</p>
        <article v-for="(item, index) in analysis?.customers" :key="item.customerId" class="info-card">
          <h3>{{ index + 1 }}. {{ analysis?.sources[index]?.name }}</h3>
          <p>{{ item.reason }}</p>
          <p class="meta">{{ item.timing }}</p>
          <AdvisorCustomerActivity :customer-id="item.customerId" :visits="visits" />
          <details v-if="analysis?.sources[index]">
            <summary>查看依据</summary><p>{{ analysis.sources[index]?.notes }}</p>
          </details>
          <button
            v-if="preparations.some(result => result.customerId === item.customerId)"
            class="link"
            type="button"
            @click="selectedId = preparations.find(result => result.customerId === item.customerId)?.id ?? ''"
          >查看回访建议</button>
          <button v-else class="link" type="button" @click="prepare(item.customerId, analysis?.sources[index]?.name ?? item.customerId)">准备回访</button>
        </article>
      </template>
      <article v-for="item in preparations" :key="item.id" class="info-card">
        <h3>{{ item.sources[0]?.name }} · 回访建议</h3>
        <button class="link" type="button" @click="selectedId = item.id">查看回访建议</button>
      </article>
    </template>
  </section>
</template>

<style scoped src="./advisor-workbench.css"></style>
