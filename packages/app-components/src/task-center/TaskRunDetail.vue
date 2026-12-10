<script setup lang="ts">
import type { AppWorkspaceTaskRun, AppWorkspaceTaskResultRef } from '@moonshot-ai/app-core/api';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { computed } from 'vue';
import { runStateText } from './runStateText';
const props = defineProps<{ run: AppWorkspaceTaskRun; available: boolean; sourceLoaded?: boolean }>();
const emit = defineEmits<{ result: [ref: AppWorkspaceTaskResultRef]; locate: [target: { turnNumber?: number; toolId?: string }] }>();
const { t, locale } = useKimiI18n();
const timeline = computed(() => Object.entries({
  scheduledAt: props.run.trigger === 'scheduled' ? props.run.scheduledAt : undefined,
  requestedAt: props.run.requestedAt, handedOffAt: props.run.handedOffAt, startedAt: props.run.startedAt, finishedAt: props.run.finishedAt,
}).flatMap(([key, value]) => value === undefined ? [] : [{ key, value }]).toSorted((a, b) => a.value - b.value));
function reference(result: AppWorkspaceTaskResultRef) {
  switch (result.kind) {
    case 'file': return result.artifactId;
    case 'session': return result.turnNumber;
    case 'background': return result.taskId;
    case 'market': return result.cardId + ' / ' + result.runId;
  }
}
</script>

<template>
  <section>
    <h2>{{ run.executionId }}</h2>
    <p>{{ t('workspace.taskCenter.' + run.trigger) }} · {{ runStateText(t, run.state, available && sourceLoaded === true) }}</p>
    <p v-if="run.trigger === 'scheduled'">{{ t('workspace.taskCenter.occurrences', { count: run.coalescedCount }) }} · {{ new Date(run.scheduledAt).toLocaleString(locale) }} – {{ new Date(run.occurrenceEnd).toLocaleString(locale) }}</p>
    <ol><li v-for="event in timeline" :key="event.key">{{ t('workspace.taskCenter.' + event.key) }} · {{ new Date(event.value).toLocaleString(locale) }}</li></ol>
    <p v-if="run.failureKind">{{ t('workspace.taskCenter.' + run.failureKind) }}</p>
    <p v-if="run.error" role="alert">{{ run.error }}</p>
    <p v-for="id in run.turnNumbers" :key="id"><button :disabled="!available" @click="emit('locate', { turnNumber: id })">{{ t('workspace.taskCenter.turn') }} · {{ id }}</button></p>
    <p v-for="id in run.toolCallIds" :key="id"><button :disabled="!available" @click="emit('locate', { toolId: id })">{{ t('workspace.taskCenter.tool') }} · {{ id }}</button></p>
    <h3>{{ t('workspace.taskCenter.results') }}</h3>
    <p v-if="!run.resultRefs.length">{{ t('workspace.taskCenter.noResults') }}</p>
    <ul><li v-for="result in run.resultRefs" :key="JSON.stringify(result)">
      <span v-if="result.kind === 'background'">{{ t('workspace.taskCenter.background') }} · {{ result.taskId }}</span>
      <button v-else :disabled="!available" @click="emit('result', result)">{{ t('workspace.taskCenter.' + result.kind) }} · {{ reference(result) }}</button>
    </li></ul>
  </section>
</template>
