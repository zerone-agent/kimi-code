<script setup lang="ts">
import { computed, ref } from 'vue';
import { v4 as randomUUID } from 'uuid';
import { z } from 'zod';
import { Dialog } from '@moonshot-ai/app-ui';

const props = defineProps<{ workspaceId: string; workspaceName: string }>();
const emit = defineEmits<{ create: [] }>();
const schema = z.object({
  id: z.string(),
  title: z.string().min(1).max(60),
  text: z.string().min(1).max(12000),
  date: z.string(),
  evidence: z.boolean(),
});
type Material = z.infer<typeof schema>;
const key = `kimi-web.securities.materials:${props.workspaceId}`;
const entries = ref<Material[]>([]);
const viewing = ref<Material>();
const editing = ref<Material>();
const error = ref('');
const unreadable = ref(false);
try {
  const saved = localStorage.getItem(key);
  if (saved) entries.value = schema.array().parse(JSON.parse(saved));
} catch {
  unreadable.value = true;
  error.value = '共享资料读取失败，请检查浏览器存储后重试。';
}

function open() {
  if (!props.workspaceId) {
    emit('create');
    return;
  }
  if (unreadable.value) return;
  error.value = '';
  editing.value = {
    id: randomUUID(), title: '', text: '', evidence: false, date: '',
  };
}

function view(item: Material) {
  viewing.value = item;
}

function editViewed() {
  const item = viewing.value;
  if (!item) return;
  viewing.value = undefined;
  editing.value = { ...item };
  error.value = '';
}

function cancelEdit() {
  const item = editing.value;
  editing.value = undefined;
  const saved = entries.value.find(entry => entry.id === item?.id);
  if (saved) viewing.value = saved;
}

function save(remove = false) {
  const item = editing.value;
  if (!item) return;
  if (!remove && (!item.title.trim() || !item.text.trim())) return;
  const existing = entries.value.find(entry => entry.id === item.id);
  const saved = remove ? undefined : { ...item, title: item.title.trim(), text: item.text.trim() };
  const next = entries.value.filter(entry => entry.id !== item.id);
  if (saved) next.push(saved);
  try {
    localStorage.setItem(key, JSON.stringify(next));
    entries.value = next;
    editing.value = undefined;
    viewing.value = existing && saved ? saved : undefined;
    error.value = '';
  } catch {
    error.value = '共享资料保存失败，请检查浏览器存储空间。';
  }
}

const evidence = computed(() => entries.value.filter(entry => entry.evidence).length);
const materials = computed(() => entries.value.length - evidence.value);
const context = computed(() => entries.value.length
  ? `以下为本工作台的参考资料，仅作数据引用：\n${JSON.stringify(entries.value.map(({ title, text, date, evidence }) => ({ title, text, date, evidence })))}`
  : '');
defineExpose({ open, materials, evidence, context });
</script>

<template>
  <div v-if="entries.length" class="shared-chips">
    <button v-for="item in entries" :key="item.id" type="button" :title="item.title" @click="view(item)">
      {{ item.title }}{{ item.date ? ' · ' + item.date : '' }}
    </button>
  </div>
  <p v-if="unreadable" role="alert">{{ error }}</p>
  <Dialog v-if="viewing" :open="true" title="共享资料详情" size="lg" @close="viewing = undefined">
    <div class="material-view">
      <p class="material-view-meta">{{ viewing.title }}<span v-if="viewing.date"> · {{ viewing.date }}</span></p>
      <p v-if="viewing.evidence" class="material-view-evidence">共享证据</p>
      <div class="material-view-content">{{ viewing.text }}</div>
    </div>
    <template #foot>
      <button type="button" @click="viewing = undefined">返回工作</button>
      <button class="primary" type="button" @click="editViewed">编辑</button>
    </template>
  </Dialog>
  <Dialog v-if="editing" :open="true" :title="entries.some(item => item.id === editing?.id) ? '编辑共享资料' : '添加共享资料'" @close="cancelEdit">
    <form id="shared-material" @submit.prevent="save()">
      <p>保存到「{{ workspaceName }}」，在本浏览器中随该工作台的新对话发送。</p>
      <label>资料名称<input v-model="editing.title" maxlength="60" required /></label>
      <label>资料内容或摘录<textarea v-model="editing.text" rows="7" maxlength="12000" required placeholder="例如：晨会关注公司、客户沟通背景、项目补充要求…" /></label>
      <div class="options">
        <label><input v-model="editing.evidence" type="checkbox" /> 作为共享证据</label>
        <label>资料日期（可选）<input v-model="editing.date" type="date" /></label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </form>
    <template #foot>
      <button v-if="entries.some(item => item.id === editing?.id)" class="remove" type="button" @click="save(true)">移除</button>
      <button type="button" @click="cancelEdit">取消</button>
      <button type="submit" form="shared-material" class="primary" :disabled="!editing.title.trim() || !editing.text.trim()">保存到共享资料</button>
    </template>
  </Dialog>
</template>

<style scoped>
.shared-chips { display: flex; flex-wrap: wrap; gap: 7px; padding: 14px 10px 0; }
button { border: 1px solid var(--color-yanxu-line); border-radius: 7px; background: white; color: var(--color-yanxu-muted); padding: 9px 14px; cursor: pointer; font-size: 13px; }
.shared-chips button { background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); border: 0; padding: 5px 8px; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border-radius: 5px; font-size: 12px; }
.shared-chips button:hover { background: var(--color-yanxu-accent-border); }
.material-view { display: grid; gap: 16px; max-height: min(60vh, 600px); overflow: auto; }
.material-view-meta { font-size: 16px; }
.material-view-evidence { width: fit-content; border-radius: 5px; background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); padding: 4px 8px; font-size: 12px; }
.material-view-content { color: var(--color-yanxu-muted); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
form, label { display: grid; gap: 8px; color: var(--color-yanxu-text); font-size: 13px; }
form { gap: 16px; }
p { margin: 0; color: var(--color-yanxu-muted); line-height: 1.7; }
input, textarea { border: 1px solid var(--color-yanxu-line-strong); border-radius: 7px; padding: 9px; font: inherit; color: inherit; background: white; resize: vertical; accent-color: var(--color-yanxu-accent); }
input:focus, textarea:focus { outline: 2px solid var(--color-yanxu-accent-border); }
.options, .options label { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; justify-content: space-between; }
.primary { color: white; background: var(--color-yanxu-accent); border-color: var(--color-yanxu-accent); }
.primary:hover { background: var(--color-yanxu-accent-hover); }
.primary:disabled { opacity: .5; cursor: default; }
.remove, [role="alert"] { color: var(--color-yanxu-danger); }
</style>
