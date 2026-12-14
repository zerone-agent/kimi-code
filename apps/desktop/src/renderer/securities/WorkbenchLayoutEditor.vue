<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { CustomWorkbenchVersion } from '@moonshot-ai/app-core/api';
import { Button, Dialog, Icon, IconButton, Input } from '@moonshot-ai/app-ui';
import type { LayoutEdit } from './useCustomWorkbench';

const props = defineProps<{
  revision: CustomWorkbenchVersion;
  nativeTabs: Readonly<LayoutEdit['tabs']>;
  busy: boolean;
  error: string;
}>();
const emit = defineEmits<{
  save: [payload: LayoutEdit];
  close: [];
}>();

const pages = computed(() => {
  const { tabs, title, web } = props.revision.definition;
  return tabs ?? [{ id: 'overview', label: title.length <= 24 ? title : '概览', web }];
});

function readLayout() {
  const { revision, definition } = props.revision;
  const tabs = pages.value.map(({ id, label, web }) => ({ id, label, custom: web !== undefined, hidden: false }));
  for (const { id, label } of props.nativeTabs) {
    if (!tabs.some(tab => tab.id === id)) tabs.push({ id, label, custom: false, hidden: true });
  }
  return { revision, title: definition.title, tabs };
}

const draft = ref(readLayout());
const stale = computed(() => draft.value.revision !== props.revision.revision);
const visible = computed(() => draft.value.tabs.filter(tab => !tab.hidden));
const hidden = computed(() => draft.value.tabs.filter(tab => tab.hidden));
const removingPage = computed(() => hidden.value.some(tab => tab.custom));
const validation = computed(() => {
  if (!draft.value.title.trim()) return '请输入工作台名称。';
  if (!visible.value.length) return '请至少保留一个页签。';
  if (visible.value.some(tab => !tab.label.trim())) return '请填写所有显示页签的名称。';
  return '';
});
const canSave = computed(() => {
  if (props.busy || stale.value || validation.value) return false;
  return draft.value.title.trim() !== props.revision.definition.title || visible.value.length !== pages.value.length ||
    visible.value.some((tab, index) => tab.id !== pages.value[index]?.id || tab.label.trim() !== pages.value[index]?.label);
});
const list = ref<HTMLOListElement>();

async function move(index: number, step: number) {
  const current = visible.value[index];
  const next = visible.value[index + step];
  if (props.busy || stale.value || !current || !next) return;
  const tabs = draft.value.tabs;
  const from = tabs.indexOf(current);
  const to = tabs.indexOf(next);
  tabs[from] = next;
  tabs[to] = current;
  await nextTick();
  list.value?.querySelectorAll('input')[index + step]?.focus();
}

function save() {
  if (!canSave.value) return;
  emit('save', {
    expected_revision: draft.value.revision,
    title: draft.value.title.trim(),
    tabs: visible.value.map(({ id, label }) => ({ id, label: label.trim() })),
  });
}
</script>

<template>
  <Dialog
    open
    title="编辑工作台布局"
    :description="`草稿版本 ${draft.revision} · 保存后可先预览，启用后才会影响业务会话。`"
    size="lg"
    initial-focus="input"
    :close-on-overlay="false"
    :close-on-esc="!busy"
    :hide-close="busy"
    @close="emit('close')"
  >
    <label class="name">
      工作台名称
      <Input v-model="draft.title" aria-label="工作台名称" :maxlength="120" :error="!draft.title.trim()" :disabled="busy || stale" />
    </label>
    <div class="heading">
      <h3>页签顺序</h3>
      <span>首项是默认页签 · {{ visible.length }} / 12</span>
    </div>
    <ol ref="list" aria-label="显示的页签">
      <li v-for="(tab, index) in visible" :key="tab.id">
        <span class="position">{{ index === 0 ? '默认' : index + 1 }}</span>
        <Input
          v-model="tab.label"
          size="sm"
          :aria-label="`第 ${index + 1} 个页签名称`"
          :maxlength="24"
          :error="!tab.label.trim()"
          :disabled="busy || stale"
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          @keydown.alt.up.prevent="move(index, -1)"
          @keydown.alt.down.prevent="move(index, 1)"
        />
        <IconButton :label="`上移${tab.label}`" tooltip="上移" :disabled="busy || stale || index === 0" @click="move(index, -1)">
          <Icon name="arrow-up" />
        </IconButton>
        <IconButton :label="`下移${tab.label}`" tooltip="下移" :disabled="busy || stale || index === visible.length - 1" @click="move(index, 1)">
          <Icon name="arrow-down" />
        </IconButton>
        <IconButton :label="`隐藏${tab.label}`" tooltip="隐藏" :disabled="busy || stale" @click="tab.hidden = true">
          <Icon name="eye-off" />
        </IconButton>
      </li>
    </ol>
    <template v-if="hidden.length">
      <h3>可添加的页签</h3>
      <div class="options">
        <Button
          v-for="tab in hidden"
          :key="tab.id"
          size="sm"
          variant="secondary"
          icon="plus"
          :aria-label="`添加${tab.label}`"
          :disabled="busy || stale || visible.length >= 12"
          @click="tab.hidden = false"
        >{{ tab.label || '未命名页签' }}</Button>
      </div>
    </template>
    <template #foot>
      <div class="footer">
        <div v-if="stale" class="conflict" role="alert">
          <p>草稿已更新到版本 {{ revision.revision }}。重新载入会放弃本次未保存的修改。</p>
          <Button variant="secondary" size="sm" :disabled="busy" @click="draft = readLayout()">重新载入</Button>
        </div>
        <p v-else-if="validation || error" role="alert">{{ validation || error }}</p>
        <p v-else-if="removingPage" role="status">隐藏的自定义页面将从草稿移除，项目记录保留。若要找回原布局，需恢复启用版或重新生成。</p>
        <Button variant="secondary" :disabled="busy" @click="emit('close')">取消</Button>
        <Button :loading="busy" :disabled="!canSave" @click="save">保存草稿</Button>
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.name, h3 { font-size: var(--text-base); font-weight: 500; }
.name { display: grid; gap: 8px; }
.heading, .options, .footer, .conflict { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.heading { justify-content: space-between; margin-top: 20px; }
.heading span, .position { color: var(--color-text-muted); font-size: var(--text-sm); }
ol { display: grid; gap: 8px; margin: 10px 0 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: 34px minmax(0, 1fr) repeat(3, auto); gap: 4px; align-items: center; }
.position { text-align: center; font-variant-numeric: tabular-nums; }
li:first-child .position { font-weight: 500; color: var(--color-accent); }
ol + h3 { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--color-line); }
.options { margin-top: 8px; }
.options button { max-width: 100%; height: auto; min-height: 32px; white-space: normal; overflow-wrap: anywhere; }
.footer { justify-content: flex-end; width: 100%; }
.footer [role] { flex: 1 1 220px; margin-right: auto; font-size: var(--text-sm); line-height: 1.5; color: var(--color-danger); overflow-wrap: anywhere; }
.conflict p { flex: 1 1 180px; }
</style>
