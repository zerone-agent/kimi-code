<script setup lang="ts">
import { computed } from 'vue';
import type { AppAdvisorVisit } from '@moonshot-ai/app-core/api';

const props = defineProps<{ customerId: string; visits: readonly AppAdvisorVisit[] }>();
const visits = computed(() => props.visits.filter(visit => visit.customerId === props.customerId));
const latestArchive = computed(() => visits.value.flatMap(visit => visit.archives)
  .reduce<AppAdvisorVisit['archives'][number] | undefined>((latest, archive) =>
    !latest || archive.archivedAt > latest.archivedAt ? archive : latest, undefined));
const tasks = computed(() => visits.value.flatMap(visit => visit.tasks));
</script>

<template>
  <details v-if="latestArchive || tasks.length">
    <summary>最近归档与待办</summary>
    <template v-if="latestArchive">
      <p class="meta">归档于 {{ new Date(latestArchive.archivedAt).toLocaleString() }}</p>
      <p>{{ latestArchive.recap.summary }}</p>
    </template>
    <ul v-if="tasks.length">
      <li v-for="task in tasks" :key="task.id">
        <strong>{{ task.description }}</strong>
        <span class="meta"> · {{ task.status === 'pending' ? '待跟进' : '已完成' }} · {{ task.timing }}</span>
        <p v-if="task.progress.at(-1)">{{ task.progress.at(-1)?.text }}</p>
      </li>
    </ul>
  </details>
</template>
