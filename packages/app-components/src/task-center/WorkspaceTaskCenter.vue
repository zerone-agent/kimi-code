<script setup lang="ts">
import type { AppWorkspaceTask, AppWorkspaceTaskRef, AppWorkspaceTaskRun } from '@moonshot-ai/app-core/api';
import type { TaskCenterTarget } from '@moonshot-ai/app-core/lib';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { runStateText } from './runStateText';

defineProps<{ tasks: AppWorkspaceTask[]; taskRef?: AppWorkspaceTaskRef; detail?: AppWorkspaceTask; runs: AppWorkspaceTaskRun[];
  names: ReadonlyMap<string, string>; available: boolean; pending: boolean; canRun: (task: AppWorkspaceTask) => boolean }>();
const emit = defineEmits<{ open: [target: TaskCenterTarget]; session: [id: string]; run: [task: AppWorkspaceTask]; cancel: [task: AppWorkspaceTask] }>();
const { t, locale } = useKimiI18n();
function date(value: number, timeZone: string) {
  return new Date(value).toLocaleString(locale, { timeZone });
}
</script>

<template>
  <ul class="tasks">
    <li v-for="row in detail ? [detail] : taskRef ? [] : tasks" :key="JSON.stringify([row.sessionId, row.taskId])">
      <h2 v-if="detail">{{ row.task.prompt }}</h2>
      <button v-else class="instruction" @click="emit('open', { workspaceId: row.workspaceId, sessionId: row.sessionId, taskId: row.taskId })">{{ row.task.prompt }}</button>
      <button :disabled="!available" @click="emit('session', row.sessionId)">{{ names.get(row.sessionId) || row.sessionId }}</button>
      <p>{{ t('workspace.taskCenter.' + (row.task.recurring === false ? 'oneTime' : 'recurring')) }} · {{ row.task.cron }} · {{ row.timeZone }} · {{ t('workspace.taskCenter.' + row.planState) }}</p>
      <p v-if="row.planState === 'active' && row.task.recurring === false">{{ t('workspace.taskCenter.singleHandoff') }}</p>
      <p v-else-if="row.staleThresholdAt != null">{{ t('workspace.taskCenter.staleThreshold', { time: date(row.staleThresholdAt, row.timeZone) }) }}</p>
      <p v-else-if="row.planState === 'active' && row.staleThresholdAt === null">{{ t('workspace.taskCenter.noAgeLimit') }}</p>
      <p v-if="row.nextFireAt != null">{{ t('workspace.taskCenter.next') }} · {{ date(row.nextFireAt, row.timeZone) }}</p>
      <p v-if="row.endedAt != null">{{ t('workspace.taskCenter.end') }} · {{ date(row.endedAt, row.timeZone) }}</p>
      <p>{{ t('workspace.taskCenter.' + (row.runCondition === 'disabled' ? 'schedulingDisabled' : row.runCondition)) }}</p>
      <p v-if="row.planState === 'active' && !row.sourceLoaded">{{ t('workspace.taskCenter.openSource') }}</p>
      <p v-if="row.historyIncomplete">{{ t('workspace.taskCenter.gap') }}</p>
      <p v-if="row.latestExecution">{{ t('workspace.taskCenter.latest') }} · {{ runStateText(t, row.latestExecution.state, available && row.sourceLoaded) }}</p>
      <p v-else-if="!row.historyIncomplete">{{ t('workspace.taskCenter.noRuns') }}</p>
      <button :disabled="!available || pending || !canRun(row)" @click="emit('run', row)">{{ t('workspace.taskCenter.run') }}</button>
      <button :disabled="!available || pending || row.planState !== 'active' || !row.sourceLoaded" @click="emit('cancel', row)">{{ t('workspace.taskCenter.cancel') }}</button>
    </li>
  </ul>
  <section v-if="taskRef">
    <h2>{{ t('workspace.taskCenter.history') }}</h2>
    <ul><li v-for="run in runs" :key="run.executionId"><button @click="emit('open', { ...taskRef, executionId: run.executionId })">{{ run.executionId }} · {{ runStateText(t, run.state, available && detail?.sourceLoaded === true) }}</button></li></ul>
  </section>
</template>

<style scoped>
.tasks { list-style: none; padding: 0; }
.tasks > li { border-bottom: 1px solid var(--color-line); padding: var(--space-4) 0; }
.instruction, h2 { display: block; font-weight: 600; white-space: pre-wrap; overflow-wrap: anywhere; }
p { color: var(--color-text-muted); }
button { cursor: pointer; margin-inline-end: var(--space-2); }
button:disabled { cursor: default; opacity: .5; }
</style>
