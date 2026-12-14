<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AppAdvisorRecap, AppAdvisorTaskTarget, AppAdvisorVisit } from '@moonshot-ai/app-core/api';
import { useAdvisorVisits } from './useAdvisorVisits';

const props = defineProps<{ workspaceId: string; customerFilter?: string; sessionId?: string; mode: 'evidence' | 'artifacts' | 'todos'; refreshKey?: string; resultId?: string; evidenceRequest?: { messageId: string; text: string } }>();
const emit = defineEmits<{ prompt: [prompt: string, target: AppAdvisorTaskTarget] }>();
const { visits, customers, preparations, loading, saving, error, load, record, edit, download } = useAdvisorVisits(props.workspaceId, () => props.refreshKey);
const customerId = ref('');
const roundId = ref('');
const evidence = ref('');
const sourceMessageId = ref<string>();
watch(() => props.evidenceRequest, (request) => {
  if (!request) return;
  evidence.value = request.text;
  sourceMessageId.value = request.messageId;
}, { immediate: true });
const fileInput = ref<HTMLInputElement>();
const selectedFile = ref<File>();
const fileError = ref('');
const visitTime = ref('');
const editing = ref<{ id: string; revision: number; summary: string; message: string }>();
const taskFilter = ref<'all' | 'pending' | 'completed'>('all');
const archiveId = ref('');
const copyStatus = ref('');
const customerName = (id: string) => customers.value.find(item => item.id === id)?.name ?? '客户';
const rounds = computed(() => [...new Set([
  ...visits.value.filter(visit => visit.customerId === customerId.value).map(visit => visit.id),
  ...preparations.value.filter(result => result.customerId === customerId.value).map(result => result.roundId),
])]);
const linkedRecap = computed(() => props.resultId
  ? visits.value.flatMap(visit => visit.submissions ?? []).find(item => item.id === props.resultId)
  : undefined);
const tasks = computed(() => visits.value.flatMap(visit => visit.tasks.map(task => ({ visit, task }))));
const pendingCount = computed(() => tasks.value.filter(({ task }) => task.status === 'pending').length);
const completedCount = computed(() => tasks.value.length - pendingCount.value);
const visibleTasks = computed(() => tasks.value.filter(({ task }) =>
  taskFilter.value === 'all' || taskFilter.value === task.status));
const archive = computed(() => visits.value.flatMap(visit => visit.archives).find(item => item.id === archiveId.value));

function selectFile(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  fileError.value = '';
  const file = input.files?.[0];
  if (file && file.size > 10 * 1024 * 1024) {
    fileError.value = '请选择 10 MiB 以内的文件。';
    input.value = '';
    selectedFile.value = undefined;
    return;
  }
  selectedFile.value = file;
}

function clearSelectedFile(): void {
  selectedFile.value = undefined;
  fileError.value = '';
  if (fileInput.value) fileInput.value.value = '';
}

async function saveEvidence(): Promise<void> {
  if (!props.sessionId || !customerId.value || (!evidence.value.trim() && !selectedFile.value)) return;
  const saved = await record({
    customerId: customerId.value,
    sessionId: props.sessionId,
    text: evidence.value,
    ...(sourceMessageId.value ? { sourceMessageId: sourceMessageId.value } : {}),
    ...(roundId.value ? { roundId: roundId.value } : {}),
    ...(visitTime.value.trim() ? { actualVisitTime: visitTime.value.trim() } : {}),
  }, selectedFile.value);
  if (!saved) return;
  roundId.value = saved.id;
  evidence.value = '';
  sourceMessageId.value = undefined;
  visitTime.value = '';
  clearSelectedFile();
}

function beginEdit(visit: AppAdvisorVisit): void {
  if (!visit.draft) return;
  editing.value = { id: visit.id, revision: visit.draft.revision, summary: visit.draft.summary, message: visit.draft.message };
}

function downloadFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadEvidence(roundId: string, id: string, name: string): Promise<void> {
  try {
    downloadFile(await download(roundId, id), name);
  } catch {
    copyStatus.value = '无法下载原始附件，请重试。';
  }
}

function exportRecap(recap: AppAdvisorRecap, archivedAt?: string): void {
  const heading = archivedAt ? `归档于 ${new Date(archivedAt).toLocaleString()}` : '当前草稿';
  const markdown = `# 回访纪要 · 第 ${recap.revision} 版

${heading}

## 纪要

${recap.summary}

## 跟进消息草稿

${recap.message}
`;
  downloadFile(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `回访纪要-${recap.id.slice(0, 8)}.md`);
}

async function copyMessage(message: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(message);
    copyStatus.value = '已复制跟进消息草稿。';
  } catch {
    copyStatus.value = '复制失败，请选中文本后手动复制。';
  }
}

async function saveEdit(): Promise<void> {
  const draft = editing.value;
  if (!draft) return;
  if (await edit(draft.id, { summary: draft.summary, message: draft.message, expectedRevision: draft.revision })) editing.value = undefined;
}
</script>

<template>
  <section class="advisor-page advisor-visits">
    <div class="section-title">
      <h2>{{ mode === 'evidence' ? '回访原始记录' : mode === 'artifacts' ? '纪要与归档' : '回访待办' }}</h2>
      <button class="link" type="button" :disabled="loading || saving" @click="load">刷新</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
    <template v-if="mode === 'evidence'">
      <form v-if="sessionId" class="info-card advisor-evidence-form" @submit.prevent="saveEvidence">
        <h3>录入回访记录</h3>
        <div class="advisor-evidence-fields">
          <label>客户
            <select v-model="customerId" aria-label="客户" :disabled="saving || Boolean(selectedFile)" required @change="roundId = ''">
              <option value="" disabled>选择客户</option>
              <option v-for="customer in customers" :key="customer.id" :value="customer.id">{{ customer.name }}</option>
            </select>
          </label>
          <label>回访轮次
            <select v-model="roundId" aria-label="回访轮次" :disabled="saving || Boolean(selectedFile)">
              <option value="">新建回访</option>
              <option v-for="(round, index) in rounds" :key="round" :value="round">回访 {{ index + 1 }} · {{ round.slice(0, 8) }}</option>
            </select>
          </label>
          <label>实际回访时间<input v-model="visitTime" :disabled="saving" maxlength="200" placeholder="时间待确认" /></label>
        </div>
        <p v-if="sourceMessageId" class="meta">来源：当前会话消息。请只保留实际回访记录原文。</p>
        <label>原始回访记录<textarea v-model="evidence" :disabled="saving" rows="4" maxlength="50000" /></label>
        <div class="advisor-upload">
          <label for="advisor-evidence-file">回访附件</label>
          <input id="advisor-evidence-file" ref="fileInput" type="file" :disabled="saving || !customerId" @change="selectFile" />
          <p v-if="!customerId" class="meta">选择客户后可上传附件</p>
          <button v-if="selectedFile" class="link" type="button" :disabled="saving" @click="clearSelectedFile">移除附件</button>
          <p v-if="saving && selectedFile" role="status">正在保存并读取附件…</p>
          <p v-if="fileError" role="alert">{{ fileError }}</p>
        </div>
        <div class="advisor-form-actions">
          <button class="primary" type="submit" :disabled="saving || loading || !customerId || (!evidence.trim() && !selectedFile)">保存原始记录</button>
        </div>
      </form>
      <p v-if="!visits.length && !loading && !error" class="empty">还没有保存的回访记录。</p>
      <div v-else-if="visits.length" class="advisor-card-grid">
        <article v-for="visit in visits" :key="visit.id" class="info-card">
          <h3>{{ customerName(visit.customerId) }} · {{ visit.id.slice(0, 8) }}</h3>
          <details v-for="item in visit.evidence" :key="item.id">
            <summary>原始记录 · {{ item.actualVisitTime ?? '回访时间待确认' }}</summary>
            <p v-if="item.sourceMessageId" class="meta">来源：会话消息</p>
            <p v-if="item.text">{{ item.text }}</p>
            <template v-if="item.attachment">
              <p>{{ item.attachment.name }} · {{ item.attachment.status === 'readable' ? '已读取' : '原件已保留，正文无法读取' }}</p>
              <button class="link" type="button" @click="downloadEvidence(visit.id, item.id, item.attachment.name)">下载原件</button>
              <p v-if="item.attachment.status === 'readable'">{{ item.attachment.extractedText }}</p>
          </template>
        </details>
        <button class="link" type="button" @click="emit('prompt', `请根据回访轮次 ${visit.id} 的原始记录生成纪要和跟进消息草稿，并保存到工作台。`, { operation: 'recap', roundId: visit.id })">生成纪要和跟进消息</button>
      </article>
      </div>
    </template>
    <template v-else-if="mode === 'artifacts'">
      <article v-if="linkedRecap" class="info-card">
        <h3>聊天引用 · 第 {{ linkedRecap.revision }} 版生成结果</h3>
        <h4>纪要</h4><p>{{ linkedRecap.summary }}</p>
        <h4>跟进消息草稿</h4><p>{{ linkedRecap.message }}</p>
      </article>
      <article v-for="visit in visits.filter(item => item.draft && (!customerFilter || item.customerId === customerFilter))" :key="visit.id" class="info-card">
        <h3>{{ customerName(visit.customerId) }} · 纪要与跟进消息草稿</h3>
        <form v-if="editing && editing.id === visit.id" class="advisor-evidence-form" @submit.prevent="saveEdit">
          <label>纪要<textarea v-model="editing.summary" required maxlength="20000" /></label>
          <label>跟进消息草稿<textarea v-model="editing.message" required maxlength="20000" /></label>
          <div>
            <button class="primary" type="submit" :disabled="saving || loading || !editing.summary.trim() || !editing.message.trim()">保存草稿</button>
            <button class="link" type="button" :disabled="saving" @click="editing = undefined">取消编辑</button>
          </div>
        </form>
        <template v-else-if="visit.draft">
          <h4>纪要</h4><p>{{ visit.draft.summary }}</p>
          <h4>跟进消息草稿</h4><p>{{ visit.draft.message }}</p>
          <button class="link" type="button" @click="beginEdit(visit)">编辑草稿</button>
          <button class="link" type="button" @click="copyMessage(visit.draft.message)">复制跟进消息</button>
          <button class="link" type="button" @click="exportRecap(visit.draft)">导出草稿</button>
          <button class="link" type="button" @click="emit('prompt', `请归档回访轮次 ${visit.id} 当前已保存的第 ${visit.draft.revision} 版草稿，并创建正式跟进待办。`, { operation: 'archive', roundId: visit.id, expectedRevision: visit.draft.revision })">归档本次回访</button>
        </template>
        <details v-for="item in visit.archives" :key="item.id" :open="item.id === resultId">
          <summary>第 {{ item.recap.revision }} 版 · 归档于 {{ new Date(item.archivedAt).toLocaleString() }}</summary>
          <p>{{ item.recap.summary }}</p><p>{{ item.recap.message }}</p>
          <button class="link" type="button" @click="exportRecap(item.recap, item.archivedAt)">导出归档</button>
        </details>
      </article>
    </template>
    <template v-else>
      <label>状态
        <select v-model="taskFilter" aria-label="待办状态">
          <option value="all">全部（{{ tasks.length }}）</option>
          <option value="pending">待跟进（{{ pendingCount }}）</option>
          <option value="completed">已完成（{{ completedCount }}）</option>
        </select>
      </label>
      <p v-if="!visibleTasks.length && !loading && !error" class="empty">没有符合条件的回访待办。</p>
      <div v-else class="advisor-task-table">
        <table>
          <thead><tr><th>客户</th><th>事项</th><th>时间</th><th>状态</th><th>最新进展</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="{ visit, task } in visibleTasks" :key="task.id">
              <td>{{ customerName(visit.customerId) }}</td><td>{{ task.description }}</td><td>{{ task.timing }}</td>
              <td>{{ task.status === 'pending' ? '待跟进' : '已完成' }}</td><td>{{ task.progress.at(-1)?.text ?? '待补充' }}</td>
              <td>
                <button class="link" type="button" @click="emit('prompt', `请更新回访轮次 ${visit.id} 的待办 ${task.id}（第 ${task.revision} 版）。实际进展：`, { operation: 'task', roundId: visit.id, taskId: task.id, expectedRevision: task.revision })">更新进展</button>
                <button class="link" type="button" @click="archiveId = task.archiveId">查看归档</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <article v-if="archive" class="info-card">
        <button class="link" type="button" @click="archiveId = ''">关闭归档</button>
        <p>归档于 {{ new Date(archive.archivedAt).toLocaleString() }}</p>
        <p>{{ archive.recap.summary }}</p><p>{{ archive.recap.message }}</p>
      </article>
    </template>
  </section>
</template>

<style scoped src="./advisor-workbench.css"></style>
