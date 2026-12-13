<script setup lang="ts">
import SecuritiesIcon from './SecuritiesIcon.vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { unzipSync, strFromU8 } from 'fflate';
import { v4 as randomUUID } from 'uuid';
import { useI18n } from 'vue-i18n';
import { Dialog, Icon, Switch } from '@moonshot-ai/app-ui';
import { PluginsPanel } from '@moonshot-ai/app-components';
import {
  Markdown,
  frontmatterMetadata,
  splitFrontmatter,
} from '@moonshot-ai/app-markdown';
import {
  CUSTOM_INSTALL_ROW_ID,
  pluginRowShowsInstall,
  useMcpAuthorization,
  usePlugins,
  type PluginViewModel,
} from '@moonshot-ai/app-client/composables';
import type {
  AppMcpAuthState,
  AppPluginCapabilities,
} from '@moonshot-ai/app-core/api';
import { hasDesktopBridge, isMacosDesktop } from '@moonshot-ai/app-core/lib';
import { connectEventsIfNeeded } from '@moonshot-ai/app-client/client';
import {
  kimiFinancePlugins,
  kimiFinanceSkills,
  kimiPluginStore,
  kimiSkillStore,
  securitiesCategories,
  securitiesPlugins,
  securitiesTaskPrompt,
  workbenchPluginId,
  workbenchSkillName,
  type SecuritiesSkill,
} from './catalog';
import { useSecurities } from './useSecurities';
import { listZeroneSkills, readZeroneSkill, zeroneSite, type ZeroneSkill } from './zeroneSkills';
import SecuritiesImportDialog from './SecuritiesImportDialog.vue';
import {
  financeSkillLicense,
  openFinancePlugins,
  openFinanceSkills,
  readOpenFinanceFile,
  type OpenFinancePlugin,
} from './openFinanceCatalog';
import { stageIntegration } from './integrationImports';

const props = defineProps<{ mobile?: boolean }>();
const desktopHeader = computed(() => hasDesktopBridge() && !props.mobile);
const macosHeader = computed(() => isMacosDesktop && desktopHeader.value);
const emit = defineEmits<{
  prompt: [skill: SecuritiesSkill, text: string];
  plugin: [title: string, text: string];
  back: [];
}>();
const { locale } = useI18n();
const { rows, state, refresh, loadPluginCapabilities, installSource, installRow, setEnabled, busyKey } = usePlugins({ locale });
const authorization = useMcpAuthorization();
const pluginCapabilities = ref<Record<string, AppPluginCapabilities>>({});
const capabilityErrors = ref<Record<string, string>>({});
const authorizationError = ref('');
const { skills, installed, uninstall, upload, error } =
  useSecurities();
const tab = ref<'plugins' | 'skills'>('plugins');
const scope = ref('all');
const query = ref('');
const category = ref('all');
const selectedSkill = ref<SecuritiesSkill>();
const selectedOpenSkill = computed(() => openFinanceSkills.find((skill) => skill.id === selectedSkill.value?.id));
const selectedSkillPlugin = computed(() => selectedSkill.value && nativeSkillRow(selectedSkill.value));
const selectedPluginKey = ref<string>();
const selectedPlugin = computed(() =>
  pluginCards.value.find((card) => card.key === selectedPluginKey.value),
);
const selectedPluginRow = computed(() => selectedPlugin.value?.row);
const datasourcePlugin = computed(() => pluginCards.value.find((card) => card.row.id === 'kimi-datasource'));
const selectedPluginError = computed(
  () =>
    authorizationError.value ||
    (selectedPluginRow.value &&
      capabilityErrors.value[selectedPluginRow.value.id]),
);
const manageOpen = ref(false);
const importOpen = ref(false);
const importPreset = ref<OpenFinancePlugin>();
const zeroneLanguage = computed(() => locale.value.toLowerCase().startsWith('zh') ? 'zh' : 'en');
const catalogSyncDate = ref('');
const zeroneEntries = ref<ZeroneSkill[]>([]);
const zeroneLoadedLanguage = ref('');
const zeroneStatus = ref<'loading' | 'error' | 'ready'>('loading');
const zeroneRetry = ref(0);
const skillDocument = ref('');
const skillDocumentStatus = ref<'loading' | 'error' | 'ready'>('loading');
const skillInstallError = ref('');
const installingSkill = ref<SecuritiesSkill>();
const installFailures = ref(new Map<string, string>());
const selectedMember = ref('');
const bundleMembers = computed(() => {
  const row = selectedSkillPlugin.value;
  if (!row || !selectedSkill.value?.zeroneName) return [];
  return pluginCapabilities.value[row.id]?.skills ?? [];
});
const uploadOpen = ref(false);
const uploadTitle = ref('');
const uploadDescription = ref('');
const uploadContent = ref('');
const uploadCategory = ref(securitiesCategories[0]!);
const uploadFilename = ref('');
const uploadError = ref('');
const uploading = ref(false);
let uploadGeneration = 0;
const notice = ref('');

onMounted(() => {
  connectEventsIfNeeded();
  void refresh(true);
});

const pluginCards = computed(() => rows.value.map((row) => {
  const metadata = securitiesPlugins.find((plugin) =>
    plugin.match.some((id) => id === row.id || id === row.installedPlugin?.id || id === row.catalogEntry?.id),
  );
  const financePlugin = kimiFinancePlugins.find((plugin) =>
    plugin.id === row.installedPlugin?.id || plugin.marketplaceId === row.id || plugin.id === row.id,
  ) ?? openFinancePlugins.find((plugin) => plugin.id === row.installedPlugin?.id);
  return {
    row,
    financePlugin,
    key: row.catalogEntry || !row.installedPlugin ? `catalog:${row.id}` : `installed:${row.installedPlugin.id}`,
    status: pluginStatus(row),
    title: row.displayName,
    category: metadata?.category ?? financePlugin?.category ?? '通用工具',
    icon: metadata?.id ?? financePlugin?.id ?? row.catalogEntry?.id ?? row.installedPlugin?.id ?? row.id,
    description: metadata?.description ?? financePlugin?.description ?? row.shortDescription,
    detail: metadata?.detail ?? row.longDescription,
    input: metadata?.input ?? '任务目标、资料范围与插件所需参数',
  };
}));

watch(
  () =>
    rows.value
      .filter((row) => row.installedPlugin?.enabled)
      .map((row) => `${row.id}:${row.installedPlugin?.version}`)
      .join('\n'),
  async (_, __, cleanup) => {
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    authorizationError.value = '';
    pluginCapabilities.value = {};
    capabilityErrors.value = {};
    const candidates = rows.value.filter((row) => row.installedPlugin?.enabled);
    if (!candidates.length) return;
    try {
      await authorization.refresh();
      const results = await Promise.allSettled(
        candidates.map((row) => loadPluginCapabilities(row, 'installed')),
      );
      if (cancelled) return;
      results.forEach((result, index) => {
        const id = candidates[index]!.id;
        if (result.status === 'fulfilled')
          pluginCapabilities.value[id] = result.value;
        else
          capabilityErrors.value[id] =
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason);
      });
    } catch (failure) {
      if (!cancelled)
        authorizationError.value =
          failure instanceof Error ? failure.message : String(failure);
    }
  },
  { immediate: true },
);

watch([tab, zeroneLanguage, zeroneRetry], async ([currentTab, language], _, cleanup) => {
  if (currentTab !== 'skills' || zeroneLoadedLanguage.value === language) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  zeroneStatus.value = 'loading';
  zeroneLoadedLanguage.value = '';
  zeroneEntries.value = [];
  try {
    const entries = await listZeroneSkills(language, controller.signal);
    if (controller.signal.aborted) return;
    catalogSyncDate.value = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(new Date());
    zeroneEntries.value = entries;
    zeroneLoadedLanguage.value = language;
    zeroneStatus.value = 'ready';
  } catch {
    if (!controller.signal.aborted) zeroneStatus.value = 'error';
  }
});

watch([selectedSkill, zeroneLanguage], async ([skill, language], _, cleanup) => {
  selectedMember.value = '';
  skillDocument.value = '';
  skillInstallError.value = '';
  const openSkill = selectedOpenSkill.value;
  if (!skill?.zeroneName && !openSkill) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  skillDocumentStatus.value = 'loading';
  try {
    const readme = openSkill
      ? await readOpenFinanceFile(openSkill.markdown, controller.signal)
      : await readZeroneSkill(skill!.zeroneName!, language, controller.signal);
    if (controller.signal.aborted) return;
    skillDocument.value = readme;
    skillDocumentStatus.value = 'ready';
  } catch {
    if (!controller.signal.aborted) skillDocumentStatus.value = 'error';
  }
});

const marketSkills = computed<SecuritiesSkill[]>(() => zeroneEntries.value.map((entry) => {
  const [, prefix, summary] =
    /^\s*([\p{L}\p{N} ()（）·&+/-]+?)\s*[：:]\s*(\S[\s\S]*)$/u.exec(entry.description) ?? [];
  const hasChineseTitle = prefix !== undefined && /\p{Script=Han}/u.test(prefix);
  return {
    id: `zerone:${entry.name}`,
    zeroneName: entry.name,
    title: hasChineseTitle ? prefix : entry.name,
    category: entry.category,
    symbol: entry.name.slice(0, 1).toUpperCase(),
    source: 'org',
    publisher: 'Zerone',
    description: hasChineseTitle && summary !== undefined ? summary : entry.description,
    date: entry.updated_at && !entry.updated_at.startsWith('0001-') ? entry.updated_at.slice(0, 10) : '',
    input: '',
    output: '',
    prompt: '',
  };
}));

const scopedSkills = computed(() => {
  if (scope.value === 'org') return [...skills.value.filter((skill) => skill.source === 'org'), ...marketSkills.value];
  const local = scope.value === 'mine' ? skills.value.filter(skillReady) : skills.value;
  const openSkills = scope.value === 'mine' ? openFinanceSkills.filter((skill) => nativeSkillRow(skill)) : openFinanceSkills;
  return [
    ...local,
    ...openSkills,
    ...(scope.value === 'all' ? marketSkills.value : []),
    ...kimiFinanceSkills.filter((skill) => !local.some((item) => item.id === skill.id)),
  ];
});
const matchingSkills = computed(() => {
  const keyword = query.value.trim().toLocaleLowerCase();
  if (!keyword) return scopedSkills.value;
  return scopedSkills.value.filter((skill) =>
    [skill.title, skill.description, skill.publisher, skill.category, skill.zeroneName]
      .join(' ')
      .toLocaleLowerCase()
      .includes(keyword),
  );
});
const categories = computed(() => {
  if (tab.value === 'plugins') {
    return [...new Set([...pluginCards.value, ...openFinancePlugins, ...kimiFinancePlugins].map((item) => item.category))];
  }
  const available = new Set(matchingSkills.value.map((skill) => skill.category));
  return [...new Set([...securitiesCategories, ...available])].filter((item) => available.has(item));
});
watch(categories, (items) => {
  if (tab.value === 'skills' && category.value !== 'all' && !items.includes(category.value)) {
    category.value = 'all';
  }
});
const visibleSkills = computed(() =>
  category.value === 'all'
    ? matchingSkills.value
    : matchingSkills.value.filter((skill) => skill.category === category.value),
);
const installedMatches = computed(() => visibleSkills.value.filter(skillReady));
const catalogGroups = computed(() => scope.value === 'mine'
  ? [
      { title: '', items: installedMatches.value },
      { title: '其他目录技能 · 未启用', items: visibleSkills.value.filter(skill => !skillReady(skill)) },
    ]
  : [{ title: '', items: visibleSkills.value }]);
const featured = computed(() => {
  if (category.value !== 'all') return [];
  if (scope.value !== 'mine') return visibleSkills.value.filter(skill => skill.featured);
  return (installedMatches.value.length ? installedMatches.value : visibleSkills.value)
    .filter(skill => skill.source !== 'mine')
    .toSorted((a, b) => Number(!!b.featured) - Number(!!a.featured))
    .slice(0, 3);
});
function matchesPluginFilters(plugin: { title: string; description: string | undefined; category: string }): boolean {
  return (category.value === 'all' || plugin.category === category.value) &&
    [plugin.title, plugin.description, plugin.category]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query.value.trim().toLocaleLowerCase());
}

const pluginSections = computed(() => [
  {
    id: 'securities-code-plugins',
    title: category.value === 'all' ? '数据与工具' : category.value,
    items: pluginCards.value.filter(matchesPluginFilters),
  },
  {
    id: 'securities-open-finance-plugins',
    title: '开源金融插件',
    items: openFinancePlugins.filter((plugin) =>
      !rows.value.some((row) => row.installedPlugin?.id === plugin.id) && matchesPluginFilters(plugin),
    ).map((plugin) => ({ ...plugin, key: `open:${plugin.id}` })),
  },
  {
    id: 'securities-kimi-finance-plugins',
    title: 'Kimi 金融插件',
    items: kimiFinancePlugins.filter((plugin) =>
      !pluginCards.value.some((card) => card.financePlugin === plugin) && matchesPluginFilters(plugin),
    ).map((plugin) => ({ ...plugin, key: plugin.id })),
  },
].filter((section) => section.items.length > 0));
const scopeLabel = computed(
  () => ({ all: '全部技能', org: '机构技能', mine: '我的技能' }[scope.value]),
);
const scopeDescription = computed(
  () =>
    ({
      all: '从研究到客户服务，找到适合这项工作的技能。',
      org: '机构预置的工作方法，按统一口径开展证券办公。',
      mine: '查看已接入的技能，管理自己的安装和上传。',
    }[scope.value]),
);

function pluginStatus(row: PluginViewModel): string {
  if (state.loading && !state.loaded) return '正在读取状态…';
  if (state.error) return '状态读取失败';
  if (row.capabilityUnavailable || row.capability?.supported === false)
    return '不可用 · 查看原因';
  if (!row.installedPlugin) return '未安装';
  if (
    row.installedPlugin.state === 'error' ||
    row.installedPlugin.hasErrors
  )
    return '不可用 · 查看原因';
  if (!row.installedPlugin.enabled) return '未启用';
  if (capabilityErrors.value[row.id]) return '不可用 · 查看原因';
  const capabilities = pluginCapabilities.value[row.id];
  if (!capabilities || authorizationError.value) return '授权状态待核对';
  const servers = capabilities.mcpServers.filter((server) => server.enabled);
  if (!servers.length)
    return capabilities.mcpServers.length ? '数据服务未启用' : '已启用';
  const statuses = servers.map(
    (server) => authorization.states[server.runtimeName]?.status,
  );
  if (statuses.includes('unavailable')) return '授权状态不可用';
  if (statuses.includes('oauth-expired')) return '授权已过期';
  if (statuses.includes('oauth-required')) return '未授权';
  if (statuses.some((status) => status === undefined)) return '授权状态待核对';
  const labels: Record<AppMcpAuthState, string> = {
    unavailable: '授权状态不可用',
    'oauth-expired': '授权已过期',
    'oauth-required': '未授权',
    'oauth-authorized': '已授权',
    'bearer-token': '已配置凭据',
    'not-applicable': '已启用 · 无需授权',
  };
  return labels[
    statuses.find((status) => status !== 'not-applicable') ?? 'not-applicable'
  ];
}

function usePlugin(plugin: (typeof pluginCards.value)[number]): void {
  const skill = [...skills.value, ...kimiFinanceSkills, ...openFinanceSkills, ...marketSkills.value]
    .find(item => nativeSkillRow(item) === plugin.row);
  if (skill && skillReady(skill)) {
    selectedPluginKey.value = undefined;
    void useSkill(skill);
    return;
  }
  const servers = pluginCapabilities.value[plugin.row.id]?.mcpServers
    .filter((server) => server.enabled)
    .map((server) => server.runtimeName)
    .join('、');
  emit(
    'plugin',
    plugin.title,
    `请使用「${plugin.title}」（插件标识：${plugin.row.installedPlugin?.id ?? plugin.row.id}）处理这项工作。${servers ? `请调用以下 MCP 服务提供的工具：${servers}。` : ''}\n\n需要补充的输入包括${plugin.input}。请先确认任务目标与资料范围，并检查连接、启用和授权状态。缺少资料、连接或权限时，说明原因并引导补充。仅根据实际取得的数据回答，保留来源和日期。`,
  );
  selectedPluginKey.value = undefined;
}

function useDatasource(provider: string): void {
  const plugin = datasourcePlugin.value;
  if (!plugin) return;
  if (!plugin.row.installedPlugin?.enabled || plugin.row.installedPlugin.hasErrors) {
    selectedPluginKey.value = plugin.key;
    return;
  }
  emit('plugin', `Kimi Datasource · ${provider}`,
    `请调用 Kimi Datasource（kimi-datasource），优先查询来自${provider}的数据。先确认证券代码、日期范围和所需字段，并在结果中保留原始来源。如果工具没有返回该来源，说明查询结果和实际数据来源。`,
  );
}

function selectTab(next: 'plugins' | 'skills'): void {
  tab.value = next;
  category.value = 'all';
  query.value = '';
}

function navigateTabs(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next =
    event.key === 'Home'
      ? 'plugins'
      : event.key === 'End'
      ? 'skills'
      : tab.value === 'plugins'
      ? 'skills'
      : 'plugins';
  selectTab(next);
  void nextTick(() =>
    document.getElementById(`securities-tab-${next}`)?.focus(),
  );
}

function nativeSkillRow(skill: SecuritiesSkill) {
  const id = skill.zeroneName ? `zerone-${skill.zeroneName}` : skill.nativeSkill ? skill.id : workbenchPluginId(skill);
  return rows.value.find((row) => row.installedPlugin?.id === id);
}

function skillTime(skill: SecuritiesSkill): string {
  if (skill.source === 'mine') return `${skill.date} 上传`;
  if (skill.date) return `${skill.date} 更新`;
  const installedAt = nativeSkillRow(skill)?.installedPlugin?.installedAt;
  if (installedAt) return `${installedAt.slice(0, 10)} 安装`;
  if (skill.zeroneName && catalogSyncDate.value) return `${catalogSyncDate.value} 同步`;
  return '暂无更新时间';
}

function skillReady(skill: SecuritiesSkill): boolean {
  const plugin = nativeSkillRow(skill)?.installedPlugin;
  if (!plugin && !skill.nativeSkill && installed.value.includes(skill.id)) return true;
  return Boolean(plugin?.enabled && !plugin.hasErrors && plugin.skillCount > 0);
}

function selectSkillAction(skill: SecuritiesSkill): void {
  if (skill.zeroneName) {
    selectedSkill.value = skill;
    if (!nativeSkillRow(skill)) void installZeroneSkill(skill);
    return;
  }
  if (skill.nativeSkill) {
    selectedSkill.value = skill;
    return;
  }
  void installSkillWithFeedback(skill, () => installWorkbenchSkill(skill));
}

async function installSkillWithFeedback(skill: SecuritiesSkill, action: () => Promise<void>): Promise<void> {
  if (installingSkill.value) return;
  installingSkill.value = skill;
  installFailures.value.delete(skill.id);
  skillInstallError.value = '';
  try {
    await action();
    if (selectedSkill.value?.id === skill.id && tab.value === 'skills') {
      scope.value = skill.zeroneName ? 'org' : 'mine';
      query.value = '';
      category.value = 'all';
    }
  } catch (failure) {
    installFailures.value.set(skill.id, failure instanceof Error ? failure.message : String(failure));
  } finally {
    installingSkill.value = undefined;
  }
}

async function installZeroneSkill(skill: SecuritiesSkill): Promise<void> {
  if (!skill.zeroneName) return;
  await installSkillWithFeedback(skill, async () => {
    const plugin = await installSource(`zerone:${skill.zeroneName}`);
    if (!plugin) throw new Error(state.rowErrors[CUSTOM_INSTALL_ROW_ID] ?? '安装失败，请重试。');
    if (!plugin.enabled || plugin.hasErrors || plugin.skillCount === 0) {
      throw new Error('技能尚未就绪，请在插件详情中查看原因。');
    }
  });
}

async function installWorkbenchSkill(skill: SecuritiesSkill): Promise<void> {
  const name = workbenchSkillName(skill);
  const body = skill.source === 'mine' ? skill.prompt : securitiesTaskPrompt(skill, { company: '', period: '', materials: '' });
  const markdown = `---\nname: ${name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${body}`;
  if (markdown.length > 100_000) throw new Error('技能文件不能超过 100000 个字符。');
  const source = await stageIntegration({
    name: workbenchPluginId(skill),
    description: skill.description,
    interface: { displayName: skill.title },
    skill: { name, markdown, license: 'No additional license is granted.' },
  });
  const plugin = await installSource(source);
  if (!plugin) throw new Error(state.rowErrors[CUSTOM_INSTALL_ROW_ID] ?? '安装失败，请重试。');
  if (!plugin.enabled || plugin.hasErrors || !plugin.skillCount) throw new Error('技能加载失败，可在插件详情中查看原因。');
  if (installed.value.includes(skill.id)) uninstall(skill.id);
}

async function installNativeSkill(): Promise<void> {
  const skill = selectedOpenSkill.value;
  if (!skill || skillDocumentStatus.value !== 'ready') return;
  const markdown = skillDocument.value;
  await installSkillWithFeedback(skill, async () => {
    const name = skill.nativeSkill.split(':')[1];
    const { frontmatter } = splitFrontmatter(markdown);
    if (!name || !frontmatter || frontmatterMetadata(frontmatter)?.find(({ key }) => key === 'name')?.value.trim() !== name) {
      throw new Error('技能文件的名称和目录记录不一致。');
    }
    const license = await readOpenFinanceFile(financeSkillLicense, new AbortController().signal);
    const source = await stageIntegration({
      name: skill.id,
      description: skill.description,
      interface: { displayName: skill.title },
      skill: { name, markdown, license },
    });
    const plugin = await installSource(source);
    if (!plugin) throw new Error(state.rowErrors[CUSTOM_INSTALL_ROW_ID] ?? '安装失败，请重试。');
    if (plugin.skillCount === 0 || plugin.hasErrors) throw new Error('技能加载失败，可在插件详情中查看原因。');
  });
}

function openPluginImport(preset?: OpenFinancePlugin): void {
  importPreset.value = preset;
  importOpen.value = true;
}

function pluginInstallBusy(row: PluginViewModel): boolean {
  return state.busy[busyKey(row.installId, 'install')] === true || row.capability?.install.running === true;
}

async function installPluginCard(row: PluginViewModel): Promise<void> {
  if (pluginInstallBusy(row)) return;
  await installRow(row);
}

function pluginToggleBusy(row: PluginViewModel): boolean {
  return row.installedPlugin !== undefined && state.busy[busyKey(row.installedPlugin.id, 'toggle')] === true;
}

async function useSkill(skill: SecuritiesSkill): Promise<void> {
  const row = skill.zeroneName ? nativeSkillRow(skill) : undefined;
  if (row?.installedPlugin?.enabled && !row.installedPlugin.hasErrors) {
    try {
      const capabilities = pluginCapabilities.value[row.id] ?? await loadPluginCapabilities(row, 'installed');
      const available = capabilities.skills;
      const prefix = `${row.installedPlugin.id}:`;
      if (available.length > 1 && !selectedMember.value) {
        pluginCapabilities.value[row.id] = capabilities;
        selectedSkill.value = skill;
        return;
      }
      const entry = available.length > 1 ? available.find(item => item.name === selectedMember.value) : available[0];
      if (!entry) throw new Error('找不到已注册的技能，请在插件详情中查看。');
      const nativeSkill = entry.name.startsWith(prefix) ? entry.name : `${prefix}${entry.name}`;
      const title = available.length > 1 ? nativeSkill.slice(prefix.length) : skill.title;
      emit('prompt', { ...skill, title, nativeSkill }, `请使用 ${title} 技能。`);
      selectedSkill.value = undefined;
    } catch (failure) {
      selectedSkill.value = skill;
      await nextTick();
      skillInstallError.value = failure instanceof Error ? failure.message : String(failure);
    }
    return;
  }
  if (!skill.nativeSkill && !skill.zeroneName && !nativeSkillRow(skill)) {
    await installSkillWithFeedback(skill, () => installWorkbenchSkill(skill));
  }
  if (!skillReady(skill) || !nativeSkillRow(skill)) return;
  const nativeSkill = skill.nativeSkill ?? `${workbenchPluginId(skill)}:${workbenchSkillName(skill)}`;
  emit('prompt', { ...skill, nativeSkill }, `请使用 ${skill.title} 技能。`);
  selectedSkill.value = undefined;
}

function openUpload(): void {
  uploadGeneration++;
  uploading.value = false;
  uploadTitle.value = '';
  uploadDescription.value = '';
  uploadContent.value = '';
  uploadCategory.value = securitiesCategories[0]!;
  uploadFilename.value = '';
  uploadError.value = '';
  uploadOpen.value = true;
}

async function readUpload(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const generation = ++uploadGeneration;
  uploading.value = true;
  uploadError.value = '';
  uploadContent.value = '';
  uploadFilename.value = '';
  try {
    if (!/\.(md|zip)$/i.test(file.name))
      throw new Error('请选择 SKILL.md 或 ZIP 技能包。');
    if (file.size > 5 * 1024 * 1024) throw new Error('技能文件不能超过 5 MB。');
    let content: string;
    if (/\.zip$/i.test(file.name)) {
      const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: (entry) => {
          if (
            entry.name
              .replaceAll('\\', '/')
              .split('/')
              .at(-1)
              ?.toLowerCase() !== 'skill.md'
          )
            return false;
          if (entry.originalSize > 1024 * 1024)
            throw new Error('ZIP 中的 SKILL.md 不能超过 1 MB。');
          return true;
        },
      });
      const entries = Object.values(archive);
      if (entries.length !== 1 || !entries[0])
        throw new Error('ZIP 技能包中应包含一份 SKILL.md，请检查后重新上传。');
      content = strFromU8(entries[0]);
    } else {
      if (file.size > 1024 * 1024) throw new Error('SKILL.md 不能超过 1 MB。');
      content = await file.text();
    }
    if (generation !== uploadGeneration) return;
    const { frontmatter, body } = splitFrontmatter(
      content.replace(/^\uFEFF/, ''),
    );
    const text = body.trim();
    if (!text) throw new Error('技能文件为空，请检查后重新上传。');
    const metadata =
      frontmatter === null ? null : frontmatterMetadata(frontmatter);
    uploadContent.value = text;
    uploadFilename.value = file.name;
    uploadTitle.value = (
      metadata?.find(({ key }) => key === 'name')?.value.trim() ||
      text.match(/^#\s+(.+)$/m)?.[1]?.trim() ||
      file.name.replace(/\.(md|zip)$/i, '')
    ).slice(0, 80);
    uploadDescription.value = (
      metadata?.find(({ key }) => key === 'description')?.value.trim() ||
      text
        .split(/\r?\n/)
        .find((line) => line.trim() && !/^\s*#/.test(line))
        ?.trim() ||
      ''
    ).slice(0, 500);
  } catch (failure) {
    if (generation === uploadGeneration)
      uploadError.value =
        failure instanceof Error ? failure.message : String(failure);
  } finally {
    if (generation === uploadGeneration) uploading.value = false;
  }
}

async function saveUpload(): Promise<void> {
  if (
    !uploadTitle.value.trim() ||
    !uploadDescription.value.trim() ||
    !uploadContent.value.trim() ||
    uploading.value
  )
    return;
  const title = uploadTitle.value.trim();
  if (
    skills.value.some(
      (skill) =>
        skill.source === 'mine' &&
        skill.title.toLocaleLowerCase() === title.toLocaleLowerCase(),
    )
  ) {
    uploadError.value = '已有同名技能，请修改名称后安装。';
    return;
  }
  const skill: SecuritiesSkill = {
    id: `uploaded-${randomUUID()}`,
    title,
    description: uploadDescription.value.trim(),
    category: uploadCategory.value,
    symbol: title.slice(0, 1),
    source: 'mine',
    publisher: '我的上传',
    date: new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
    input: '技能说明中要求的资料',
    output: '技能说明中约定的可编辑产物',
    prompt: uploadContent.value.trim(),
  };
  const generation = uploadGeneration;
  uploading.value = true;
  uploadError.value = '';
  try {
    await installWorkbenchSkill(skill);
    if (!upload(skill) || generation !== uploadGeneration) return;
  } catch (failure) {
    if (generation === uploadGeneration) uploadError.value = failure instanceof Error ? failure.message : String(failure);
    return;
  } finally {
    if (generation === uploadGeneration) uploading.value = false;
  }
  uploadGeneration++;
  uploadOpen.value = false;
  scope.value = 'mine';
  category.value = 'all';
  query.value = '';
}
</script>

<template>
  <section class="securities-capabilities" :class="{ 'conversation-layout': desktopHeader, 'capabilities-macos': macosHeader }">
    <div v-if="macosHeader" class="conversation-top-drag macos-desktop" aria-hidden="true" />
    <div v-if="!desktopHeader" class="securities-topbar">
      <span>华泰研序 <span class="separator">/</span> 插件</span
      ><button class="btn" type="button" @click="emit('back')">
        回到对话 →
      </button>
    </div>
    <div class="page-content skills-page" :class="{ 'conversation-scroll': desktopHeader }">
      <header class="capability-heading">
        <h1>插件</h1>
        <button
          v-if="tab === 'skills'"
          class="btn primary skill-upload-button"
          type="button"
          @click="openUpload()"
        >
          <SecuritiesIcon name="upload" /> 上传技能</button
        ><div v-else class="plugin-heading-actions">
          <label class="skill-search plugin-search"
            ><SecuritiesIcon name="search" /><input
              v-model="query"
              type="search"
              aria-label="搜索插件"
              placeholder="搜索插件名称或用途"
          /></label>
          <button class="btn primary" type="button" @click="openPluginImport()">
            <Icon name="plus" size="sm" aria-hidden="true" /> 新增
          </button>
        </div>
      </header>
      <div
        class="capability-sheets"
        role="tablist"
        aria-label="插件与技能"
        @keydown="navigateTabs"
      >
        <button
          v-for="item in (['plugins', 'skills'] as const)"
          :id="`securities-tab-${item}`"
          :key="item"
          type="button"
          role="tab"
          :aria-selected="tab === item"
          :aria-controls="`securities-panel-${item}`"
          :tabindex="tab === item ? 0 : -1"
          :class="{ active: tab === item }"
          @click="selectTab(item)"
        >
          {{ item === 'plugins' ? '插件' : '技能' }}
        </button>
      </div>
      <section
        :id="`securities-panel-${tab}`"
        role="tabpanel"
        :aria-labelledby="`securities-tab-${tab}`"
      >
        <div v-if="tab === 'skills'" class="skills-toolbar">
          <nav class="skill-scopes" aria-label="技能范围">
            <button
              v-for="item in [
                { id: 'all', label: '全部' },
                { id: 'org', label: '机构' },
                { id: 'mine', label: '我的' },
              ]"
              :key="item.id"
              type="button"
              :class="{ active: scope === item.id }"
              :aria-pressed="scope === item.id"
              @click="scope = item.id"
            >
              <svg viewBox="0 0 24 26" aria-hidden="true">
                <path
                  v-if="item.id === 'all'"
                  d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5"
                />
                <path
                  v-else-if="item.id === 'org'"
                  d="M5 21V5l10-2v18M15 10h4v11M3 21h18M8 8h3M8 12h3M8 16h3"
                />
                <template v-else>
                  <circle cx="12" cy="7" r="4" />
                  <path d="M4 21v-3a8 8 0 0 1 16 0v3H4Z" />
                </template></svg
              >{{ item.label }}
            </button>
          </nav>
          <label class="skill-search"
            ><SecuritiesIcon name="search" /><input
              v-model="query"
              type="search"
              aria-label="搜索技能"
              placeholder="搜索技能名称、描述或发布者"
          /></label>
        </div>
        <div class="skill-filter-row" :class="{ 'plugin-filter-row': tab === 'plugins' }">
          <span>{{ tab === 'skills' ? '证券分类' : '用途分类' }}</span>
          <div
            class="skill-categories"
            role="group"
            :aria-label="tab === 'skills' ? '证券技能分类' : '插件用途分类'"
          >
            <button
              v-for="item in ['all', ...categories]"
              :key="item"
              type="button"
              :class="{ active: category === item }"
              :aria-pressed="category === item"
              @click="category = item"
            >
              {{ item === 'all' ? '全部分类' : item }}
            </button>
          </div>
        </div>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="tab === 'plugins' && notice" class="notice status-success" role="status">{{ notice }}</p>
        <template v-if="tab === 'plugins'">
          <p v-if="state.error || state.catalogError" class="error" role="alert">
            {{ state.error || state.catalogError }}
            <button class="link-button" type="button" @click="refresh(true)">
              重新读取
            </button>
          </p>
          <section
            v-for="section in pluginSections"
            :key="section.id"
            :aria-labelledby="section.id"
            class="plugin-catalog-section"
          >
            <div class="skill-section-heading">
              <div>
                <h2 :id="section.id">{{ section.title }}</h2>
                <p v-if="section.id === 'securities-code-plugins'">连接证券办公中需要的数据与资料</p>
                <p v-else-if="section.id === 'securities-kimi-finance-plugins'">在 Kimi 官方市场安装与授权</p>
              </div>
              <span class="skill-result-count" role="status">{{ section.items.length }} 个插件</span>
            </div>
            <div class="plugin-catalog-grid">
              <article
                v-for="plugin in section.items"
                :key="plugin.key"
                class="plugin-catalog-card"
              >
                <span class="plugin-catalog-icon" aria-hidden="true"><SecuritiesIcon :name="'row' in plugin ? plugin.icon : 'href' in plugin ? plugin.title : plugin.id" /></span>
                <div class="plugin-catalog-body">
                  <h3 :title="plugin.title">{{ plugin.title }}</h3>
                  <p v-if="plugin.description" :title="plugin.description">{{ plugin.description }}</p>
                  <div class="plugin-catalog-meta">
                    <span class="plugin-category-label">{{ plugin.category }}</span>
                    <span v-if="'row' in plugin" class="plugin-connection" :class="{ 'status-success': plugin.row.installedPlugin || plugin.status.startsWith('已') }">{{ plugin.row.installedPlugin ? '已安装' : plugin.status }}</span>
                  </div>
                </div>
                <div class="plugin-card-actions">
                  <template v-if="'row' in plugin">
                    <div class="plugin-card-primary">
                      <span v-if="plugin.row.installedPlugin" class="plugin-toggle"><Switch :model-value="plugin.row.installedPlugin.enabled" :disabled="pluginToggleBusy(plugin.row) || plugin.row.installedPlugin.managed" :label="`启用${plugin.title}`" @update:model-value="plugin.row.installedPlugin && setEnabled(plugin.row.installedPlugin.id, $event)" /></span>
                      <button v-if="!plugin.row.installedPlugin || plugin.row.updateAvailable" class="btn" type="button" :disabled="!pluginRowShowsInstall(plugin.row) || pluginInstallBusy(plugin.row) || plugin.row.capabilityUnavailable || plugin.row.cloudOnly || plugin.row.capability?.supported === false" @click="installPluginCard(plugin.row)">{{ pluginInstallBusy(plugin.row) ? '正在安装…' : plugin.row.installedPlugin ? '更新' : '安装' }}</button>
                    </div>
                    <button class="link-button" type="button" @click="selectedPluginKey = plugin.key">查看详情 ↗</button>
                  </template>
                  <template v-else-if="'href' in plugin">
                    <a class="btn" :href="plugin.href" :aria-label="`在 Kimi 市场安装${plugin.title}`" target="_blank" rel="noopener noreferrer">安装</a>
                    <a class="link-button" :href="plugin.href" :aria-label="`在 Kimi 市场查看${plugin.title}`" target="_blank" rel="noopener noreferrer">查看详情 ↗</a>
                    <button
                      v-if="plugin.datasource && datasourcePlugin"
                      class="link-button"
                      type="button"
                      @click="useDatasource(plugin.datasource)"
                    >{{ datasourcePlugin.row.installedPlugin?.enabled ? '用 Datasource 查询 ↗' : '配置 Datasource ↗' }}</button>
                  </template>
                  <template v-else>
                    <button class="btn" type="button" :aria-label="`安装${plugin.title}`" @click="openPluginImport(plugin)">安装</button>
                    <a class="link-button" :href="plugin.repository" target="_blank" rel="noopener noreferrer">查看详情 ↗</a>
                  </template>
                </div>
              </article>
            </div>
          </section>
          <div v-if="!pluginSections.length && !state.loading && !state.error" class="skill-empty">
            <h3>{{ query.trim() || category !== 'all' ? '没有找到匹配的插件' : '暂无插件' }}</h3>
            <p v-if="query.trim() || category !== 'all'">试试其他名称或分类。</p>
            <button
              v-if="query.trim() || category !== 'all'"
              class="btn"
              type="button"
              @click="
                category = 'all';
                query = '';
              "
            >
              查看所有插件
            </button>
          </div>
          <p class="skills-page-note">
            真实数据与账号权限需单独接入。<button
              class="link-button"
              type="button"
              @click="manageOpen = true"
            >
              管理插件与授权 ↗
            </button>
            <a class="link-button" :href="kimiPluginStore" target="_blank" rel="noopener noreferrer">Kimi 官方市场 ↗</a>
          </p>
        </template>
        <template v-else>
          <p v-if="scope !== 'mine' && zeroneStatus === 'loading'" class="notice" role="status">正在读取 Zerone 技能…</p>
          <p v-if="scope !== 'mine' && zeroneStatus === 'error'" class="error" role="alert">
            Zerone 技能暂时无法读取。
            <button class="link-button" type="button" @click="zeroneRetry++">重试</button>
          </p>
          <section
            v-for="section in [
              {
                id: 'featured',
                title: '精选',
                description: '为证券日常工作挑选的实用技能',
                items: featured,
              },
              {
                id: 'catalog',
                title: scopeLabel,
                description: scopeDescription,
                items: scope === 'mine' ? installedMatches : visibleSkills,
              },
            ].filter(item => item.id !== 'featured' || item.items.length)"
            :key="section.id"
            :class="
              section.id === 'featured' ? 'skill-featured' : 'skill-catalog'
            "
          >
            <div class="skill-section-heading">
              <div>
                <h2>{{ section.title }}</h2>
                <p>{{ section.description }}</p>
              </div>
              <span class="skill-result-count" role="status"
                >{{ section.items.length }}
                {{ section.id === 'featured' ? '项推荐' : scope === 'mine' ? '个已启用技能' : '个技能' }}</span
              >
            </div>
            <p v-if="section.id === 'catalog' && scope === 'mine' && !installedMatches.length" class="notice">当前没有匹配的已启用技能。</p>
            <template v-for="group in section.id === 'featured' ? [{ title: '', items: section.items }] : catalogGroups" :key="group.title">
              <h3 v-if="group.title && group.items.length" class="skill-more-heading">{{ group.title }}（{{ group.items.length }}）</h3>
              <div v-if="group.items.length" class="skill-grid">
                <article
                  v-for="skill in group.items"
                  :key="skill.id"
                  class="skill-card"
                >
                  <button
                    class="skill-card-main"
                    type="button"
                    :aria-label="`查看${skill.title}详情`"
                    @click="selectedSkill = skill"
                  >
                    <div class="skill-card-title">
                      <span class="skill-symbol" aria-hidden="true">{{ skill.symbol }}</span>
                      <div class="skill-card-heading">
                        <h3 :title="skill.title">{{ skill.title }}</h3>
                        <div class="skill-meta" :title="[skill.publisher, skillTime(skill), skill.category].join(' · ')">
                          <span>{{ skill.publisher }}</span>
                          <span class="skill-meta-date">{{ skillTime(skill) }}</span>
                          <span>{{ skill.category }}</span>
                          <span v-if="section.id === 'featured'">精选</span>
                          <span v-if="skillReady(skill)" class="status-success">{{ skill.nativeSkill || skill.zeroneName ? '已安装 · 插件技能' : '已安装 · 工作方法' }}</span>
                        </div>
                      </div>
                    </div>
                    <p class="skill-description" :title="skill.description">{{ skill.description }}</p>
                  </button>
                  <div class="skill-card-actions">
                    <button v-if="skillReady(skill)" class="skill-use" type="button" @click="useSkill(skill)">
                      使用技能
                    </button>
                    <button
                      v-else
                      class="skill-install"
                      :disabled="installingSkill?.id === skill.id"
                      type="button"
                      @click="selectSkillAction(skill)"
                    >
                      {{ installingSkill?.id === skill.id ? '正在安装…' : '安装' }}
                    </button>
                  </div>
                  <p v-if="installFailures.has(skill.id)" class="skill-card-error error" role="alert" :title="installFailures.get(skill.id)">{{ installFailures.get(skill.id) }}</p>
                </article>
              </div>
            </template>
          </section>
          <div v-if="!visibleSkills.length" class="skill-empty">
            <h3>
              {{
                scope === 'mine' && !query
                  ? '还没有安装技能'
                  : '没有找到匹配的技能'
              }}
            </h3>
            <p>从目录安装技能，或上传自己的 SKILL.md 和 ZIP 技能包。</p>
            <button
              class="btn"
              type="button"
              @click="
                scope = 'all';
                category = 'all';
                query = '';
              "
            >
              浏览全部技能
            </button>
          </div>
          <p class="skills-page-note">
            Zerone 技能可从「机构」打开对话使用 ·
            <a class="link-button" :href="zeroneSite(zeroneLanguage)" target="_blank" rel="noopener noreferrer">Zerone 技能社区 ↗</a>
          </p>
        </template>
      </section>
    </div>
    <Dialog
      v-if="selectedSkill"
      :open="true"
      :title="selectedSkill.title"
      size="md"
      @close="selectedSkill = undefined"
      ><div class="skill-detail-meta">
        <span>{{
          selectedSkill.kimiOfficial
            ? 'Kimi 目录 · 工作台版'
            : selectedSkill.zeroneName
            ? '社区技能'
            : selectedOpenSkill
            ? '开源技能'
            : selectedSkill.source === 'org'
            ? '机构预置'
            : selectedSkill.source === 'mine'
            ? '我的上传'
            : '通用模板'
        }}</span
        ><span>{{ selectedSkill.category }}</span
        ><span>{{ selectedSkill.publisher }}</span
        ><span v-if="skillReady(selectedSkill)" class="status-success">已安装</span>
      </div>
      <p class="detail-description">{{ selectedSkill.description }}</p>
      <label v-if="bundleMembers.length > 1" class="bundle-picker">
        选择子技能
        <select v-model="selectedMember">
          <option disabled value="">请选择要使用的技能</option>
          <option v-for="member in bundleMembers" :key="member.name" :value="member.name">
            {{ member.name.split(':').at(-1) }}
          </option>
        </select>
      </label>
      <template v-if="selectedSkill.zeroneName || selectedOpenSkill">
        <p v-if="skillDocumentStatus === 'loading'" role="status">正在读取技能说明…</p>
        <p v-else-if="skillDocumentStatus === 'error'" class="error" role="alert">技能说明暂时无法读取，请打开来源查看。</p>
        <div v-else class="zerone-readme"><Markdown :text="skillDocument" /></div>
      </template>
      <dl v-if="!selectedSkill.zeroneName" class="skill-detail-spec">
        <dt>需要准备</dt>
        <dd>{{ selectedSkill.input }}</dd>
        <dt>预期产物</dt>
        <dd>{{ selectedSkill.output }}</dd>
        <dt>适用岗位</dt>
        <dd>
          {{
            selectedSkill.role === 'wealth'
              ? '投资顾问'
              : selectedSkill.role === 'research'
              ? '证券分析师'
              : '证券办公相关岗位'
          }}
        </dd>
      </dl>
      <p v-if="selectedSkill.kimiOfficial" class="detail-description">
        可安装工作台版流程，在对话中使用。官方原版可在 Kimi 技能商店查看。
      </p>
      <p v-else-if="!selectedSkill.zeroneName" class="detail-description">
        使用时可补充公司、日期和材料范围再发送。缺少资料或授权时，会先引导补充。
      </p>
      <p v-if="selectedSkill.zeroneName" class="detail-description">
        安装时会从源码下载技能和随附文件。需要额外应用或登录的功能，请查看来源说明。
      </p>
      <p v-if="installingSkill && (selectedOpenSkill || selectedSkill.zeroneName)" class="notice" role="status">
        正在安装「{{ installingSkill.title }}」，可关闭窗口继续浏览。
      </p>
      <p v-if="skillInstallError || installFailures.has(selectedSkill.id)" class="error" role="alert">
        {{ skillInstallError || installFailures.get(selectedSkill.id) }}
      </p>
      <template #foot
        ><a
          v-if="selectedSkill.zeroneName || selectedSkill.kimiOfficial || selectedOpenSkill"
          class="btn"
          :href="selectedOpenSkill?.repository ?? (selectedSkill.kimiOfficial ? kimiSkillStore : zeroneSite(zeroneLanguage, selectedSkill.zeroneName))"
          target="_blank"
          rel="noopener noreferrer"
        >{{ selectedOpenSkill ? '查看源码 ↗' : selectedSkill.kimiOfficial ? '查看 Kimi 原版 ↗' : '在 Zerone 查看安装指南 ↗' }}</a>
        <template v-if="skillReady(selectedSkill)"
          ><button
            v-if="!selectedSkillPlugin"
            class="btn"
            type="button"
            @click="uninstall(selectedSkill.id)"
          >
            卸载</button
          ><button
            v-else
            class="btn"
            type="button"
            @click="selectedPluginKey = pluginCards.find((card) => card.row === selectedSkillPlugin)?.key; selectedSkill = undefined"
          >管理技能插件</button
          ><button
            class="btn primary"
            type="button"
            :disabled="bundleMembers.length > 1 && !selectedMember"
            @click="useSkill(selectedSkill)"
          >
            使用技能
          </button>
        </template>
        <template v-else-if="selectedOpenSkill || selectedSkill.zeroneName || selectedSkillPlugin"
          ><button
            v-if="selectedSkillPlugin"
            class="btn primary"
            type="button"
            @click="selectedPluginKey = pluginCards.find((card) => card.row === selectedSkillPlugin)?.key; selectedSkill = undefined"
          >管理技能插件</button>
          <button
            v-else
            class="btn primary"
            type="button"
            :disabled="!!installingSkill || (!!selectedOpenSkill && skillDocumentStatus !== 'ready')"
            @click="selectedSkill.zeroneName ? installZeroneSkill(selectedSkill) : installNativeSkill()"
          >{{ installingSkill?.id === selectedSkill.id ? '正在安装…' : '安装技能' }}</button>
        </template>
        <template v-else
          ><button class="btn" type="button" @click="selectedSkill = undefined">
            关闭</button
          ><button
            class="btn primary"
            type="button"
            :disabled="!!installingSkill"
            @click="selectSkillAction(selectedSkill)"
          >
            安装技能
          </button></template
        ></template
      ></Dialog
    >
    <Dialog
      v-if="selectedPlugin"
      :open="true"
      :title="selectedPlugin.title"
      size="lg"
      @close="selectedPluginKey = undefined"
      ><p v-if="selectedPlugin.description" class="detail-description">{{ selectedPlugin.description }}</p>
      <dl class="skill-detail-spec">
        <dt>连接状态</dt>
        <dd :class="{ 'status-success': selectedPlugin.status.startsWith('已') }">{{ selectedPlugin.status }}</dd>
        <dt>需要准备</dt>
        <dd>{{ selectedPlugin.input }}</dd>
      </dl>
      <p v-if="selectedPlugin.detail" class="detail-description">{{ selectedPlugin.detail }}</p>
      <p v-if="selectedPluginError" class="error" role="alert">
        {{ selectedPluginError }}
      </p>
      <PluginsPanel
        v-if="selectedPluginRow"
        :initial-plugin-id="selectedPluginRow.installedPlugin?.id ?? selectedPluginRow.id"
        :initial-plugin-view="selectedPluginRow.installedPlugin ? 'installed' : 'marketplace'"
      /><template #foot
        ><button class="btn" type="button" @click="selectedPluginKey = undefined">
          关闭</button
        ><button
          v-if="selectedPluginRow?.installedPlugin?.enabled && !selectedPluginRow.installedPlugin.hasErrors"
          class="btn primary"
          type="button"
          @click="usePlugin(selectedPlugin)"
        >
          在对话中使用</button
        </button></template
      ></Dialog
    >
    <Dialog
      v-if="manageOpen"
      :open="true"
      title="管理插件与授权"
      size="lg"
      @close="manageOpen = false"
      ><PluginsPanel
    /></Dialog>
    <SecuritiesImportDialog
      v-if="importOpen"
      :preset="importPreset"
      @close="importOpen = false"
      @imported="(message, id) => {
        notice = message;
        if (id) {
          query = '';
          category = 'all';
          selectedPluginKey = pluginCards.find((card) => card.row.installedPlugin?.id === id)?.key;
        }
      }"
    />
    <Dialog
      v-if="uploadOpen"
      :open="true"
      title="上传技能"
      size="md"
      initial-focus="input"
      @close="
        uploadOpen = false;
        uploadGeneration++;
      "
      ><form
        id="securities-upload-form"
        class="upload-form"
        @submit.prevent="saveUpload"
      >
        <label class="skill-upload-drop"
          ><Icon name="arrow-up" size="lg" aria-hidden="true" /><strong
            >选择技能文件</strong
          ><small>SKILL.md / .md / .zip · 最大 5 MB</small
          ><input
            type="file"
            accept=".md,.zip,text/markdown,application/zip"
            aria-label="选择技能文件"
            @change="readUpload"
        /></label>
        <p class="skill-upload-feedback" :class="{ 'status-success': !uploading && uploadFilename && !uploadError }" role="status">
          {{
            uploading
              ? '正在读取技能说明…'
              : uploadFilename
              ? `已读取 ${uploadFilename}，可修改名称、描述与分类后安装。`
              : '文件只在当前浏览器中读取。'
          }}
        </p>
        <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
        <template v-if="uploadContent"
          ><label
            >技能名称<input
              v-model="uploadTitle"
              maxlength="80"
              required /></label
          ><label
            >技能描述<textarea
              v-model="uploadDescription"
              rows="3"
              maxlength="500"
              required
            />
          </label>
          <label
            >证券分类<select v-model="uploadCategory">
              <option v-for="item in new Set([...securitiesCategories, uploadCategory])" :key="item">
                {{ item }}
              </option>
            </select></label
          >
          <details>
            <summary>查看与编辑技能说明</summary>
            <label
              >技能说明<textarea
                v-model="uploadContent"
                rows="7"
                maxlength="100000"
                required
              />
            </label></details
        ></template>
        <p class="detail-description">
          技能说明会随任务带入对话。ZIP 会提取其中的一份 SKILL.md
          作为工作方法，脚本和附件需另行配置。
        </p>
      </form>
      <template #foot
        ><button
          class="btn"
          type="button"
          @click="
            uploadOpen = false;
            uploadGeneration++;
          "
        >
          取消</button
        ><button
          class="btn primary"
          type="submit"
          form="securities-upload-form"
          :disabled="
            uploading ||
            !uploadTitle.trim() ||
            !uploadDescription.trim() ||
            !uploadContent.trim()
          "
        >
          安装到我的技能
        </button></template
      ></Dialog
    >
  </section>
</template>

<style scoped src="../chat/conversation-layout.css"></style>
<style scoped src="./securities.css"></style>
<style scoped>
.securities-capabilities.conversation-layout { overflow: hidden; }
.capabilities-macos { box-sizing: border-box; padding-top: var(--panel-head-h, 48px); }
</style>
