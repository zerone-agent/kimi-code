<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue';
import { useConfirmDialog } from '@moonshot-ai/app-client/composables';
import { Button, IconButton, Icon } from '@moonshot-ai/app-ui';
import WorkbenchLayoutEditor from './WorkbenchLayoutEditor.vue';
import type { CustomWorkbenchController, LayoutEdit } from './useCustomWorkbench';

const props = defineProps<{
  controller: CustomWorkbenchController;
  nativeTabs: readonly { id: string; label: string }[];
}>();
const { workbench, busy, bound, comparing, error, revision, load, saveLayout, restoreActive, enable } = props.controller;
const { confirm } = useConfirmDialog();
const layoutOpen = ref(false);
let disposed = false;
onScopeDispose(() => { disposed = true; });
const changed = computed(() => workbench.value?.draft.revision !== workbench.value?.active?.revision);
const candidates = computed(() => [...props.nativeTabs, ...(workbench.value?.layout_templates ?? [])]);

async function save(layout: LayoutEdit) {
  if (await saveLayout(layout)) layoutOpen.value = false;
}

async function restore() {
  const current = workbench.value;
  if (!current?.active) return;
  const accepted = await confirm({
    title: '用已启用版本替换草稿？',
    message: `草稿版本 ${current.draft.revision} 的修改会被覆盖。版本 ${current.active.revision} 的布局、页面和工具将另存为新草稿，业务会话和项目记录不受影响。`,
    confirmLabel: '恢复为新草稿', initialFocus: 'cancel',
  });
  if (accepted && !disposed && current.id === workbench.value?.id && current.authoring_session_id === workbench.value.authoring_session_id) {
    await restoreActive(current.draft.revision);
  }
}
</script>

<template>
  <section class="custom-workbench" aria-label="构建者版本管理">
    <div class="toolbar">
      <strong v-if="workbench" role="status">
        {{ !changed || comparing ? '已启用版本' : '草稿版本' }} {{ revision?.revision }}
      </strong>
      <strong v-else>{{ busy ? '正在准备草稿…' : '工作台草稿' }}</strong>
      <IconButton label="刷新版本" tooltip="刷新版本" :disabled="busy" @click="load"><Icon name="refresh" /></IconButton>
      <div v-if="workbench" class="actions">
        <Button v-if="changed && workbench.active" variant="secondary" size="sm" :disabled="busy" @click="comparing = !comparing">
          {{ comparing ? '返回草稿' : '对照启用版' }}
        </Button>
        <Button v-if="!comparing" variant="secondary" size="sm" :disabled="busy || !bound" @click="layoutOpen = true">编辑布局</Button>
        <Button v-if="!comparing && changed" size="sm" :disabled="busy || !bound" @click="enable(workbench.draft.revision)">在项目中启用</Button>
      </div>
    </div>
    <p v-if="error" class="failure" role="alert">{{ error }}</p>
    <p v-if="!bound && error"><button type="button" @click="load">重新连接构建会话</button></p>
    <template v-if="workbench && revision">
      <template v-for="tab in revision.definition.tabs" :key="tab.id">
        <p v-if="tab.refresh_seconds">{{ tab.label }} · 每 {{ tab.refresh_seconds }} 秒刷新</p>
        <p v-for="binding in tab.bindings" :key="binding.id">
          {{ tab.label }} · {{ binding.tool === 'chat' ? '确认后带入对话 ' + binding.name : '启用后从 Kimi Datasource 读取' + (binding.tool === 'kimi.history' ? binding.days + ' 个交易日的日线' : '报价') + ' · ' + binding.symbols.join('、') }}
        </p>
      </template>
      <p v-if="comparing">正在对照已启用的版本，返回草稿后可继续编辑。</p>
      <p v-else-if="!changed">项目会话已共用此版本。请打开业务工作台使用真实数据。</p>
      <p v-else>草稿已保存。预览不会写入项目，启用后同一工作台的会话共用新版。</p>
      <details>
        <summary>技能、提示词与工具</summary>
        <p>{{ revision.definition.system_prompt || '未配置提示词' }}</p>
        <ul>
          <li v-for="skill in revision.definition.skills" :key="skill.id"><b>{{ skill.title }}</b> · {{ skill.instructions }}</li>
          <li v-for="tool in revision.definition.tools" :key="tool.id"><b>{{ tool.id }}</b> · {{ tool.description }}</li>
        </ul>
      </details>
      <button v-if="changed && workbench.active" class="restore" type="button" :disabled="busy || !bound" @click="restore">用已启用版本 {{ workbench.active.revision }} 恢复草稿</button>
      <WorkbenchLayoutEditor
        v-if="layoutOpen"
        :revision="workbench.draft"
        :native-tabs="candidates"
        :busy="busy"
        :error="error"
        @save="save"
        @close="layoutOpen = false"
      />
    </template>
  </section>
</template>

<style scoped>
.custom-workbench { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 12px 18px; overflow: auto; max-height: 40%; flex: none; border-bottom: 1px solid var(--line); background: var(--paper); font-size: 12px; color: var(--muted); }
.toolbar, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.toolbar { width: 100%; }
.toolbar strong { color: var(--ink); font-size: 13px; white-space: nowrap; }
.actions { margin-left: auto; }
p, ul { margin: 0; line-height: 1.6; overflow-wrap: anywhere; }
p, details[open] { width: 100%; }
ul { padding-inline-start: 16px; }
details { min-width: 0; }
summary, .restore, .failure + p button { color: var(--accent); cursor: pointer; }
summary { display: list-item; }
details[open] p { margin: 8px 0; }
.failure { color: var(--color-danger, var(--color-yanxu-critical)); }
.restore { margin-left: auto; }
</style>
