<script setup lang="ts">
import { toRef } from 'vue';
import { useDashboardBindings } from '@moonshot-ai/app-client/composables';
import type { Dashboard, DashboardApi, DashboardWidget } from '@moonshot-ai/app-core/api';

const props = defineProps<{ board: Dashboard; widget: DashboardWidget; api: DashboardApi; workspaces: { id: string; name: string }[] }>();
const emit = defineEmits<{ saved: [board: Dashboard]; close: [] }>();
const { kind, workspace, slotId, query, selectedPath, matches, tasks, selectedTask, cursor, busy, error, notice, task, moreTasks, bind, reauthorize, remove } = useDashboardBindings({
  board: toRef(props, 'board'), widget: toRef(props, 'widget'), api: toRef(props, 'api'), workspaces: toRef(props, 'workspaces'),
  saved: board => emit('saved', board),
});
</script>

<template>
  <section class="binding-editor" aria-label="卡片数据来源">
    <header><strong>数据来源</strong><button @click="emit('close')">关闭</button></header>
    <p>选择此卡片可以读取的文件或任务。修改来源后需要重新授权，运行任务时会再次确认。</p>
    <ul v-if="widget.config.data_slots.length">
      <li v-for="slot in widget.config.data_slots" :key="slot.id">
        <span>{{ slot.id }} · {{ slot.kind === 'file' ? slot.path : slot.kind === 'task' ? slot.task_id : '行情' }}</span>
        <button v-if="slot.kind !== 'quotes'" :disabled="busy" @click="reauthorize(slot.id)">授权</button>
        <button :disabled="busy" @click="remove(slot.id)">移除</button>
      </li>
    </ul>
    <label>来源类型<select v-model="kind"><option value="file">项目文件</option><option value="task">已有任务</option></select></label>
    <label>项目<select v-model="workspace"><option v-for="item in workspaces" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
    <label>数据名称<input v-model="slotId" placeholder="data" /></label>
    <template v-if="kind === 'file'">
      <label>搜索项目文件<input v-model="query" placeholder="文件名或路径" /></label>
      <div class="matches"><button v-for="item in matches" :key="item.path" :class="{ chosen: selectedPath === item.path }" @click="selectedPath = item.path">{{ item.path }}</button></div>
      <p v-if="selectedPath">已选择：{{ selectedPath }}</p>
    </template>
    <template v-else>
      <label>任务<select v-model="selectedTask"><option value="">请选择任务</option><option v-for="item in tasks" :key="`${item.sessionId}/${item.taskId}`" :value="`${item.sessionId}/${item.taskId}`">{{ item.task.prompt.slice(0, 80) }} · {{ item.task.cron }}</option></select></label>
      <button v-if="cursor" @click="moreTasks">加载更多任务</button>
      <p v-if="!tasks.length">此项目还没有任务，可先在对话中创建。</p>
    </template>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <button class="primary" :disabled="busy || !workspace || (kind === 'file' ? !selectedPath : !task)" @click="bind">{{ busy ? '保存中…' : '保存并授权此来源' }}</button>
  </section>
</template>

<style scoped>
.binding-editor { padding: 14px; display: grid; gap: 10px; background: var(--color-bg, white); color: var(--color-text); overflow: auto; height: 100%; }
header, li { display: flex; align-items: center; gap: 8px; justify-content: space-between; } li span { flex: 1; overflow-wrap: anywhere; }
p { margin: 0; font-size: 12px; line-height: 1.5; color: var(--color-text-muted); }
label { display: grid; gap: 5px; font-size: 12px; }
input, select, button { font: inherit; border: 1px solid var(--color-line); border-radius: 6px; padding: 6px 8px; color: inherit; background: var(--color-bg, white); min-width: 0; }
button { cursor: pointer; } button:disabled { opacity: .5; cursor: default; }
.matches { display: grid; gap: 4px; max-height: 160px; overflow: auto; } .matches button { text-align: left; }
.primary, .chosen { background: var(--color-accent, var(--color-yanxu-link)); color: white; }
.error { color: var(--color-danger, var(--color-yanxu-alert)); } ul { margin: 0; padding: 0; display: grid; gap: 6px; list-style: none; }
</style>
