<script setup lang="ts">
import { computed, ref } from 'vue';
import { AddProviderPage } from '@moonshot-ai/app-components';
import { CUSTOM_INSTALL_ROW_ID, usePlugins } from '@moonshot-ai/app-client/composables';
import { Dialog, SegmentedControl } from '@moonshot-ai/app-ui';
import { businessApiServer, integrationId, mcpServers, stageIntegration } from './integrationImports';
import type { OpenFinancePlugin } from './openFinanceCatalog';

const props = defineProps<{ preset?: OpenFinancePlugin }>();

const emit = defineEmits<{
  close: [];
  imported: [message: string, id?: string];
}>();

type ImportKind = 'plugin' | 'mcp' | 'business' | 'model';
const kind = ref<ImportKind>(props.preset ? 'mcp' : 'plugin');
const options = [
  { value: 'plugin', label: '插件来源' },
  { value: 'mcp', label: 'MCP' },
  { value: 'business', label: '业务 API' },
  { value: 'model', label: '模型 API' },
];
const { rows, state, installSource: installPlugin } = usePlugins();
const source = ref('');
const id = ref(props.preset?.id ?? '');
const title = ref(props.preset?.title ?? '');
const mcpJson = ref(props.preset ? JSON.stringify({
  mcpServers: { [props.preset.id]: props.preset.server },
}, null, 2) : '');
const url = ref('');
const tokenVariable = ref('');
const error = ref('');
const busy = ref(false);
const reading = ref(false);
const formId = 'securities-plugin-import-form';
const model = computed(() => kind.value === 'model');

function selectKind(value: string): void {
  kind.value = value as ImportKind;
  error.value = '';
}

async function readConfig(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  reading.value = true;
  error.value = '';
  try {
    if (file.size > 128 * 1024) throw new Error('MCP 配置文件不能超过 128 KiB。');
    mcpJson.value = await file.text();
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    reading.value = false;
  }
}

async function save(): Promise<void> {
  if (busy.value || reading.value || model.value) return;
  busy.value = true;
  error.value = '';
  try {
    let installSource = source.value.trim();
    if (kind.value !== 'plugin') {
      const name = id.value.trim();
      if (!integrationId.test(name)) throw new Error('标识须以小写字母开头，可包含数字、下划线和连字符，最长 50 个字符。');
      if (rows.value.some((row) => [row.id, row.installId, row.installedPlugin?.id].includes(name))) {
        throw new Error('该插件标识已存在，请使用其他标识。');
      }
      const displayName = title.value.trim();
      if (!displayName) throw new Error('请输入显示名称。');
      const description = props.preset?.description ?? (kind.value === 'mcp' ? '自定义 MCP 服务' : '通过 HTTP GET 查询业务数据');
      const manifest = {
        name,
        description,
        interface: { displayName },
        mcpServers: kind.value === 'mcp'
          ? mcpServers(mcpJson.value)
          : { data: businessApiServer(url.value.trim(), tokenVariable.value.trim()) },
      };
      installSource = await stageIntegration({
        ...manifest,
        ...(props.preset && kind.value === 'mcp' ? { verifyMcp: true } : {}),
      });
    }
    if (!installSource) throw new Error('请输入插件来源。');
    const plugin = await installPlugin(installSource);
    if (!plugin) throw new Error(state.rowErrors[CUSTOM_INSTALL_ROW_ID] ?? '已有插件正在导入，请稍后重试。');
    emit('imported', `已导入「${plugin.displayName ?? plugin.id}」。`, plugin.id);
    emit('close');
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog
    :open="true"
    :title="preset ? `安装 ${preset.title}` : '新增插件与 API'"
    :size="model ? 'lg' : 'md'"
    :close-on-overlay="!busy"
    :close-on-esc="!busy"
    :hide-close="busy"
    @close="emit('close')"
  >
    <p v-if="preset" class="detail-description">
      {{ preset.requirements }} · <a :href="preset.repository" target="_blank" rel="noopener noreferrer">查看源码 ↗</a>
    </p>
    <SegmentedControl
      v-else
      aria-label="导入类型"
      :model-value="kind"
      :options="options"
      :disabled="busy || reading"
      @update:model-value="selectKind"
    />
    <AddProviderPage
      v-if="model"
      @cancel="selectKind('plugin')"
      @added="() => {
        emit('imported', '模型服务已导入，可在模型选择器中使用。');
        emit('close');
      }"
    />
    <form v-else :id="formId" class="upload-form import-form" @submit.prevent="save">
      <fieldset :disabled="busy || reading">
        <label v-if="kind === 'plugin'">
          插件来源
          <input v-model="source" placeholder="ZIP 链接、GitHub 仓库或本机绝对路径" required />
        </label>
        <template v-else>
          <label>显示名称<input v-model="title" maxlength="80" required /></label>
          <label>插件标识<input v-model="id" maxlength="50" placeholder="market-data" required /></label>
          <template v-if="kind === 'mcp'">
            <label>上传 MCP 配置文件<input type="file" accept=".json,application/json" @change="readConfig" /></label>
            <label>
              MCP 配置 JSON
              <textarea v-model="mcpJson" rows="6" maxlength="131072" placeholder="{ &quot;mcpServers&quot;: { &quot;market&quot;: { &quot;url&quot;: &quot;https://example.com/mcp&quot; } } }" required />
            </label>
          </template>
          <template v-else>
            <label>业务 API 地址<input v-model="url" type="url" placeholder="https://example.com/quotes" required /></label>
            <label>Bearer 令牌环境变量（可选）<input v-model="tokenVariable" placeholder="MARKET_API_TOKEN" /></label>
            <p class="detail-description">支持 HTTP GET。运行 Kimi Code 服务端的机器需要在 PATH 中提供 Node.js 18 或更新版本。</p>
          </template>
        </template>
      </fieldset>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>
    <template v-if="!model" #foot>
      <button class="btn" type="button" :disabled="busy" @click="emit('close')">取消</button>
      <button class="btn primary" type="submit" :form="formId" :disabled="busy || reading">
        {{ busy ? (preset ? '正在验证连接…' : '正在导入…') : (preset ? '验证并安装' : '导入') }}
      </button>
    </template>
  </Dialog>
</template>

<style scoped src="./securities.css"></style>
