// @vitest-environment jsdom
import { createApp, h, nextTick, reactive, ref, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import type { PluginViewModel } from '@moonshot-ai/app-client/composables';
import type { AppPluginSkillInfo } from '@moonshot-ai/app-core/api';
import { strToU8, zipSync } from 'fflate';

const fakes = vi.hoisted(() => ({
  client: null as unknown,
  plugins: null as unknown,
  authorization: null as unknown,
  uploadFile: vi.fn(),
}));
vi.mock('@moonshot-ai/app-client/client', () => ({
  useKimiWebClient: () => fakes.client,
  connectEventsIfNeeded: vi.fn(),
  getDeviceApi: () => ({ uploadFile: fakes.uploadFile }),
}));
vi.mock('@moonshot-ai/app-client/composables', () => ({
  CUSTOM_INSTALL_ROW_ID: '__custom__',
  pluginRowShowsInstall: (row: PluginViewModel) => row.catalogEntry !== undefined && (!row.installedPlugin || row.updateAvailable),
  useWorkspaceViews: () => fakes.client,
  usePlugins: () => fakes.plugins,
  useMcpAuthorization: () => fakes.authorization,
}));
vi.mock('@moonshot-ai/app-components', async () => ({
  AddProviderPage: { render: () => h('div', '模型服务表单') },
  PluginsPanel: {
    props: ['initialPluginId'],
    setup: (props: { initialPluginId?: string }) => () =>
      h(
        'div',
        { 'data-plugin-details': props.initialPluginId },
        '插件授权与安装',
      ),
  },
}));

import SharedMaterials from '../../src/renderer/components/securities/SharedMaterials.vue';
import Home from '../../src/renderer/components/securities/SecuritiesHome.vue';
import Capabilities from '../../src/renderer/components/securities/SecuritiesCapabilities.vue';
import { installedWorkbenchMethods } from '../../src/renderer/securities/skillCatalog';
import { refreshSecurities, useSecurities } from '../../src/renderer/components/securities/useSecurities';

let app: App | undefined;
let host: HTMLElement;
const client = {
  activeWorkspaceId: ref('research-workspace'),
  workspacesView: ref([
    { id: 'research-workspace', name: '研究工作台' },
    { id: 'wealth-workspace', name: '客户服务工作台' },
  ]),
  openWorkspaceDraft: vi.fn(() => true),
};
const rows = ref<PluginViewModel[]>([]);
const state = reactive({
  loaded: true,
  loading: false,
  error: null as string | null,
  busy: {} as Record<string, true | undefined>,
});
const authorizationStates = reactive<Record<string, { status: string }>>({});
const loadPluginCapabilities = vi.fn(async () => ({
  skills: [] as AppPluginSkillInfo[],
  mcpServers: [{ runtimeName: 'market-server', enabled: true }],
}));
const installSource = vi.fn();
const installRow = vi.fn(async () => 'installed');
const setEnabled = vi.fn(async () => {});
const busyKey = (id: string, action: string) => `${id}:${action}`;
async function defaultFetchCatalog(url: string): Promise<Response> {
  if (url.endsWith('/readme?lang=zh')) {
    return new Response('社区技能使用说明\n\n[Codex](../../codex/market-demo/INSTALL-zh.md)');
  }
  return Response.json({ data: [] });
}
const fetchCatalog = vi.fn(defaultFetchCatalog);

function readManifest(file: Blob): Promise<string> {
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Expected uploaded JSON text'));
    };
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

let installedMarkdown = '';
beforeEach(() => {
  installedMarkdown = '';
  fetchCatalog.mockReset().mockImplementation(defaultFetchCatalog);
  vi.stubGlobal('fetch', fetchCatalog);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  installSource.mockReset();
  installRow.mockReset().mockResolvedValue('installed');
  setEnabled.mockReset();
  state.busy = {};
  fakes.uploadFile.mockReset().mockImplementation(async ({ file }: { file: Blob }) => {
    const content = await readManifest(file);
    const manifest = JSON.parse(content);
    installedMarkdown = manifest.skill.markdown;
    return { id: manifest.name };
  });
  installSource.mockImplementation(async (source: string) => {
    const id = source.slice('upload:'.length);
    const installedPlugin = { id, displayName: id, enabled: true, state: 'ok', skillCount: 1 };
    rows.value = [{ id, displayName: id, installedPlugin }] as PluginViewModel[];
    return installedPlugin;
  });
  fakes.client = client;
  fakes.plugins = {
    state,
    rows,
    refresh: vi.fn(async () => {}),
    loadPluginCapabilities,
    installSource,
    installRow,
    setEnabled,
    busyKey,
  };
  fakes.authorization = {
    states: authorizationStates,
    refresh: vi.fn(async () => {}),
  };
  rows.value = [];
  loadPluginCapabilities.mockReset().mockResolvedValue({
    skills: [],
    mcpServers: [{ runtimeName: 'market-server', enabled: true }],
  });
  state.error = null;
  delete authorizationStates['market-server'];
  const securities = useSecurities();
  securities.selectRole('research');
  for (const id of securities.installed.value) securities.uninstall(id);
  securities.bindWorkspace('research-workspace');
  client.openWorkspaceDraft.mockClear();
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mount(
  component: typeof Home | typeof Capabilities,
  props: Record<string, unknown> = {},
): Promise<void> {
  host = document.createElement('div');
  document.body.append(host);
  app = createApp(component, props).use(createKimiI18n({ locale: 'zh' }));
  app.mount(host);
  await nextTick();
}

function button(text: string, root: ParentNode = document): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === text,
  );
  if (!found) throw new Error(`Missing button ${text}`);
  return found;
}

describe('证券办公入口', () => {
  it('共享证据显示在工作台标签中并保留供新对话使用', async () => {
    const workspaceId = 'example-materials';
    const panel = ref<InstanceType<typeof SharedMaterials>>();
    host = document.createElement('div');
    document.body.append(host);
    app = createApp({
      render: () => h(SharedMaterials, { workspaceId, workspaceName: '研究工作台', ref: panel }),
    }).use(createKimiI18n({ locale: 'zh' }));
    app.mount(host);
    panel.value!.open();
    await nextTick();
    const form = document.querySelector<HTMLFormElement>('#shared-material')!;
    const title = form.querySelector('input')!;
    title.value = '公告';
    title.dispatchEvent(new Event('input'));
    const body = form.querySelector('textarea')!;
    body.value = '最新披露的经营信息';
    body.dispatchEvent(new Event('input'));
    form.querySelector<HTMLInputElement>('[type="checkbox"]')!.click();
    await nextTick();
    button('保存到共享资料').click();
    await nextTick();
    expect(panel.value!.evidence).toBe(1);
    expect(panel.value!.materials).toBe(0);
    expect(panel.value!.context).toContain('最新披露的经营信息');
    button('公告', host).click();
    await nextTick();
    const detail = document.querySelector('[role="dialog"]')!;
    expect(detail.textContent).toContain('最新披露的经营信息');
    expect(detail.querySelector('#shared-material')).toBeNull();
    button('编辑', detail).click();
    await nextTick();
    expect(document.querySelector<HTMLFormElement>('#shared-material')).not.toBeNull();
    button('取消').click();
    await nextTick();
    const returnedDetail = document.querySelector('[role="dialog"]')!;
    expect(returnedDetail.textContent).toContain('最新披露的经营信息');
    button('编辑', returnedDetail).click();
    await nextTick();
    button('移除').click();
    await nextTick();
    expect(panel.value!.context).toBe('');
  });

  it('只保留证券工作推荐，不渲染继续工作与最近文稿区域', async () => {
    await mount(Home);
    expect(host.querySelectorAll('.home-recommendation')).toHaveLength(3);
    expect(host.textContent).not.toContain('继续已有工作');
    expect(host.textContent).not.toContain('最近文稿与资料');
    expect(host.textContent).not.toContain('浏览证券插件与业务技能');
  });

  it('点击岗位推荐立即发起对应工作台任务', async () => {
    const prompt = vi.fn();
    await mount(Home, { onPrompt: prompt });
    const morning = host.querySelector<HTMLButtonElement>(
      '.home-recommendation',
    )!;
    expect(morning.textContent).toContain('晨会简报');
    morning.click();
    await nextTick();
    expect(prompt).toHaveBeenCalledOnce();
    expect(prompt.mock.calls[0]?.[0]).toMatchObject({
      id: 'morning',
      role: 'research',
    });
    expect(prompt.mock.calls[0]?.[1]).toContain('请先确认关注证券');
    expect(prompt.mock.calls[0]?.[1]).toContain('可编辑的晨会简报');
    expect(prompt.mock.calls[0]?.[1]).toContain('仅使用实际取得的数据');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    button('投资顾问').click();
    await nextTick();
    expect(host.textContent).toContain('智能客户回访');
    expect(host.textContent).toContain('客户账户解释');
    expect(host.textContent).not.toContain('研究报告检查');
  });

  it('切换岗位时恢复为该岗位关联的工作台', async () => {
    const securities = useSecurities();
    securities.selectRole('wealth');
    securities.bindWorkspace('wealth-workspace');
    securities.selectRole('research');
    await mount(Home);
    button('投资顾问').click();
    await nextTick();
    expect(client.openWorkspaceDraft).toHaveBeenLastCalledWith(
      'wealth-workspace',
    );
    expect(securities.workspaceByRole.value.wealth).toBe('wealth-workspace');
    button('证券分析师').click();
    await nextTick();
    expect(client.openWorkspaceDraft).toHaveBeenLastCalledWith(
      'research-workspace',
    );
    button('投资顾问').click();
    await nextTick();
    expect(client.openWorkspaceDraft).toHaveBeenLastCalledWith(
      'wealth-workspace',
    );
  });

  it('其他标签页的安装与卸载同步到工作台，目录里的未安装项不出现在我的技能', async () => {
    const securities = useSecurities();
    const key = 'kimi-web.securities';
    await mount(Capabilities);
    button('技能').click();
    await nextTick();
    button('我的').click();
    const methods = () => installedWorkbenchMethods('research', securities.skills.value, securities.installed.value);
    for (const ids of [['morning', 'kimi:value-investing'], ['morning'], []]) {
      localStorage.setItem(key, JSON.stringify({ role: 'research', installed: ids, uploaded: [] }));
      refreshSecurities(new StorageEvent('storage', { key }));
      await nextTick();
      expect(host.querySelector('.skill-catalog .skill-result-count')?.textContent?.trim()).toBe(ids.length + ' 个已安装技能');
      expect(host.querySelectorAll('.skill-catalog .skill-card')).toHaveLength(ids.length);
      expect(methods().map(skill => skill.id)).toEqual(ids);
    }
  });

  it('仅在全部分类展示精选，具体分类保留普通技能卡片', async () => {
    await mount(Capabilities);
    button('技能').click();
    await nextTick();
    const filters = host.querySelector('[aria-label="证券技能分类"]')!;
    expect(host.querySelector('.skill-featured')?.textContent).toContain('晨会简报');
    button('晨会简报', filters).click();
    await nextTick();
    expect(host.querySelector('.skill-featured')).toBeNull();
    expect(host.querySelector('.skill-catalog')?.textContent).toContain('晨会简报');
    button('全部分类', filters).click();
    await nextTick();
    expect(host.querySelector('.skill-featured')?.textContent).toContain('晨会简报');
  });

  it('证券分类只列出当前范围和搜索中有技能的分类，失效的选择回到全部分类', async () => {
    await mount(Capabilities, {});
    button('技能').click();
    await nextTick();
    const filters = host.querySelector('[aria-label="证券技能分类"]')!;
    button('公司研究', filters).click();
    await nextTick();
    expect(filters.textContent).toContain('客户服务');
    button('机构').click();
    await nextTick();
    expect(filters.textContent).not.toContain('公司研究');
    expect(button('全部分类', filters).getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.skill-catalog')?.textContent).toContain('客户账户解释');

    button('行业研究', filters).click();
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索技能"]')!;
    search.value = '客户账户解释';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    expect([...filters.querySelectorAll('button')].map(item => item.textContent?.trim())).toEqual(['全部分类', '客户服务']);
    expect(button('全部分类', filters).getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.skill-catalog')?.textContent).toContain('客户账户解释');
  });

  it('首次使用旧版工作方法时先安装本地技能，失败时保留原记录', async () => {
    const securities = useSecurities();
    securities.install('account');
    const prompt = vi.fn();
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await nextTick();
    button('我的').click();
    await nextTick();
    installSource.mockRejectedValueOnce(new Error('写入失败'));
    button('使用技能').click();
    await vi.waitFor(() => expect(host.textContent).toContain('写入失败'));
    expect(prompt).not.toHaveBeenCalled();
    expect(securities.installed.value).toContain('account');
    button('使用技能').click();
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ nativeSkill: 'work-account:account' }), '',
    ));
    expect(securities.installed.value).not.toContain('account');
  });

  it('搜索、安装技能并从详情在对话中启动同一任务', async () => {
    const prompt = vi.fn();
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await nextTick();
    const search = host.querySelector<HTMLInputElement>(
      '[aria-label="搜索技能"]',
    )!;
    search.value = '账户';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    const card = host.querySelector<HTMLElement>('.skill-catalog .skill-card')!;
    expect(card.textContent).toContain('客户账户解释');
    button('安装', card).click();
    await nextTick();
    await vi.waitFor(() => expect(card.textContent).toContain('已安装'));
    card.querySelector<HTMLButtonElement>('.skill-card-main')!.click();
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('获授权的账户与资金记录');
    button('使用技能', dialog).click();
    await nextTick();
    expect(prompt.mock.calls[0]?.[0]).toMatchObject({
      id: 'account',
      role: 'wealth',
    });
    expect(installedMarkdown).toContain('客户可读的账户变化说明');
    expect(prompt.mock.calls[0]?.[0].nativeSkill).toBe('work-account:account');
    expect(prompt.mock.calls[0]?.[1]).toBe('');
  });

  it('显示真实授权状态并进入已有插件授权界面', async () => {
    rows.value = [
      {
        id: 'kimi-datasource',
        displayName: 'Kimi Datasource',
        installedPlugin: {
          id: 'data-plugin',
          enabled: true,
          state: 'ok',
          hasErrors: false,
        },
        capabilityUnavailable: false,
      } as PluginViewModel,
    ];
    authorizationStates['market-server'] = { status: 'oauth-required' };
    await mount(Capabilities);
    const plugin = host.querySelector<HTMLElement>('.plugin-catalog-card')!;
    expect(plugin.querySelector('.plugin-connection')?.textContent).toBe('已安装');
    expect(plugin.querySelector('.plugin-connection')?.classList.contains('status-success')).toBe(true);
    button('查看详情 ↗', plugin).click();
    await nextTick();
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('未授权'));
    expect(
      document.querySelector('[data-plugin-details="data-plugin"]'),
    ).not.toBeNull();
    authorizationStates['market-server'] = { status: 'oauth-authorized' };
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('已授权');
    expect(host.textContent).not.toContain('样例已配置');
  });

  it.each([
    ['oauth-expired', '授权已过期'],
    ['oauth-required', '未授权'],
    ['unavailable', '授权状态不可用'],
    ['bearer-token', '已配置凭据'],
    ['not-applicable', '已启用 · 无需授权'],
    [undefined, '授权状态待核对'],
  ])('准确显示插件授权状态 %s', async (status, label) => {
    rows.value = [
      {
        id: 'kimi-datasource',
        displayName: 'Kimi Datasource',
        installedPlugin: {
          id: 'kimi-datasource',
          enabled: true,
          state: 'ok',
          hasErrors: false,
        },
      } as PluginViewModel,
    ];
    if (status) authorizationStates['market-server'] = { status };
    await mount(Capabilities);
    button('查看详情 ↗', host.querySelector('.plugin-catalog-card')!).click();
    await nextTick();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        label,
      ),
    );
    expect(
      document.querySelector('[role="dialog"]')?.textContent,
    ).not.toContain('已授权');
    expect(host.querySelector('.plugin-connection')?.textContent).toBe('已安装');
    expect(host.querySelector('.plugin-connection')?.classList.contains('status-success')).toBe(true);
  });

  it('数据服务被禁用时显示未启用状态', async () => {
    rows.value = [
      {
        id: 'kimi-datasource',
        displayName: 'Kimi Datasource',
        installedPlugin: {
          id: 'kimi-datasource',
          enabled: true,
          state: 'ok',
          hasErrors: false,
        },
      } as PluginViewModel,
    ];
    loadPluginCapabilities.mockResolvedValue({
      skills: [],
      mcpServers: [{ runtimeName: 'market-server', enabled: false }],
    });
    authorizationStates['market-server'] = { status: 'oauth-authorized' };
    await mount(Capabilities);
    button('查看详情 ↗', host.querySelector('.plugin-catalog-card')!).click();
    await nextTick();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        '数据服务未启用',
      ),
    );
  });

  it('插件目录展示设置中的未安装插件，搜索无结果时可以恢复目录', async () => {
    rows.value = [{ id: 'company-announcements', displayName: '公司公告' }] as PluginViewModel[];
    await mount(Capabilities);
    expect(host.textContent).toContain('未安装');
    const search = host.querySelector<HTMLInputElement>(
      '[aria-label="搜索插件"]',
    )!;
    search.value = '不存在的插件';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    expect(host.textContent).toContain('没有找到匹配的插件');
    button('查看所有插件').click();
    await nextTick();
    expect(host.querySelectorAll('[aria-labelledby="securities-code-plugins"] .plugin-catalog-card')).toHaveLength(1);
  });

  it('从技能插件详情进入对话时也只插入技能引用和短提示', async () => {
    const prompt = vi.fn();
    rows.value = [{
      id: 'work-account',
      displayName: '客户账户解释',
      installedPlugin: { id: 'work-account', enabled: true, state: 'ok', skillCount: 1 },
    } as PluginViewModel];
    await mount(Capabilities, { onPrompt: prompt });
    button('查看详情 ↗', host.querySelector('.plugin-catalog-card')!).click();
    await nextTick();
    button('在对话中使用').click();
    expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ nativeSkill: 'work-account:account' }), '',
    );
  });

  it('安装插件并启用后可以在对话中使用', async () => {
    const installedRow = {
      id: 'company-announcements',
      displayName: '公司公告',
      installId: 'company-announcements',
      catalogEntry: { id: 'company-announcements' },
    } as PluginViewModel;
    rows.value = [installedRow];
    const plugin = vi.fn();
    await mount(Capabilities, { onPlugin: plugin });
    const card = host.querySelector('.plugin-catalog-card')!;
    const installButton = button('安装', card);
    expect(host.querySelector('.plugin-catalog-card [role="switch"]')).toBeNull();
    expect(installButton.disabled).toBe(false);
    installButton.click();
    await vi.waitFor(() => expect(installRow).toHaveBeenCalledWith(installedRow));

    rows.value = [{
      id: 'company-announcements',
      displayName: '公司公告',
      installId: 'company-announcements',
      installedPlugin: { id: 'company-announcements', enabled: false, state: 'ok' },
    } as PluginViewModel];
    await nextTick();
    const installedCard = host.querySelector('.plugin-catalog-card')!;
    expect(installedCard.querySelector('.plugin-card-actions .btn')).toBeNull();
    const pluginSwitch = installedCard.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(pluginSwitch.disabled).toBe(false);
    expect(pluginSwitch.getAttribute('aria-checked')).toBe('false');
    pluginSwitch.click();
    await nextTick();
    expect(setEnabled).toHaveBeenCalledWith('company-announcements', true);
    rows.value[0]!.installedPlugin!.enabled = true;
    await nextTick();
    expect(pluginSwitch.getAttribute('aria-checked')).toBe('true');
    button('查看详情 ↗', installedCard).click();
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]')!;
    button('在对话中使用', dialog).click();
    expect(plugin).toHaveBeenCalledWith(
      '公司公告',
      expect.stringContaining('公司或证券代码、公告类型与时间范围'),
    );
  });

  it('为每个插件显示独立图标，筛选后图标不变', async () => {
    rows.value = ['kimi-browser-extension', 'kimi-cu-win', 'kimi-datasource', 'kimix-website-publish', 'mobile-app-building', 'kimi-word', 'kimi-excel', 'kimi-pdf', 'chrome-devtools-mcp', 'cloudbase', 'cloudflare', 'modern-web-guidance', 'supabase', 'superpowers', 'vercel'].map(id => ({ id, displayName: id })) as PluginViewModel[];
    await mount(Capabilities);
    const icons = () => [...host.querySelectorAll('.plugin-catalog-icon path')].map(node => node.getAttribute('d'));
    const all = icons();
    expect(new Set(all).size).toBe(24);
    button('投研材料').click();
    await nextTick();
    expect(icons()).toEqual(all.slice(5, 8));
  });

  it('可按用途查找 Kimi 金融插件并打开官方详情页', async () => {
    await mount(Capabilities);
    const finance = host.querySelector('[aria-labelledby="securities-kimi-finance-plugins"]')!;
    expect(finance.querySelectorAll('.plugin-catalog-card')).toHaveLength(6);
    for (const card of finance.querySelectorAll('.plugin-catalog-card')) {
      const install = card.querySelector<HTMLAnchorElement>('.plugin-card-actions a.btn')!;
      expect(install.textContent).toBe('安装');
      expect(install.target).toBe('_blank');
      expect(install.href).toMatch(/^https:\/\/www\.kimi\.com\/plugins\?pluginId=/);
      expect(install.href).toBe(card.querySelector<HTMLAnchorElement>('a.link-button')!.href);
      expect(card.querySelector('button.btn')).toBeNull();
    }
    button('公告资讯').click();
    await nextTick();
    expect(finance.querySelectorAll('.plugin-catalog-card')).toHaveLength(1);
    const link = finance.querySelector('a.link-button')!;
    expect(link.getAttribute('aria-label')).toBe('在 Kimi 市场查看新华财经资讯');
    expect(link.getAttribute('href')).toBe('https://www.kimi.com/plugins?pluginId=19f89ab5-4592-8191-8000-000056c7bd26');
  });

  it('本地已安装的金融服务只显示一张带开关的卡片', async () => {
    const id = 'kimi-19f13845-ed02-8982-8000-00006e26b02c';
    const installedPlugin = { id, displayName: 'Wind 万得', enabled: true, state: 'ok' };
    rows.value = [{ id, displayName: installedPlugin.displayName, installedPlugin }] as PluginViewModel[];
    await mount(Capabilities);
    const cards = [...host.querySelectorAll('.plugin-catalog-card')].filter(card => card.textContent?.includes('Wind 万得'));
    expect(cards).toHaveLength(1);
    expect(cards[0]!.querySelector('.plugin-toggle [role="switch"]')).not.toBeNull();
    expect(cards[0]!.querySelector('.plugin-card-actions .btn')).toBeNull();
  });

  it('把插件的输入要求和连接检查带入对话', async () => {
    rows.value = [{
      id: 'company-announcements',
      displayName: '公司公告',
      installedPlugin: { id: 'company-announcements', enabled: true, state: 'ok' },
    }] as PluginViewModel[];
    const plugin = vi.fn();
    await mount(Capabilities, { onPlugin: plugin });
    const card = [...host.querySelectorAll('.plugin-catalog-card')].find(
      (item) => item.textContent?.includes('公司公告'),
    )!;
    button('查看详情 ↗', card).click();
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]')!;
    button('在对话中使用', dialog).click();
    expect(plugin).toHaveBeenCalledWith(
      '公司公告',
      expect.stringContaining('公司或证券代码、公告类型与时间范围'),
    );
    expect(plugin.mock.calls[0]?.[1]).toContain('检查连接、启用和授权状态');
  });

  it('安装技能合集后选择子技能再发起任务', async () => {
    const prompt = vi.fn();
    const installedPlugin = { id: 'zerone-baoyu-skills', enabled: true, state: 'ok', skillCount: 2 };
    installSource.mockImplementation(async () => {
      rows.value = [{ id: installedPlugin.id, displayName: 'baoyu-skills', installedPlugin }] as PluginViewModel[];
      return installedPlugin;
    });
    loadPluginCapabilities.mockResolvedValue({ skills: [{ name: 'baoyu-first' }, { name: 'baoyu-second' }], mcpServers: [] });
    fetchCatalog.mockResolvedValueOnce(Response.json({
      data: [{ name: 'baoyu-skills', description: '社区技能合集', category: '效率工具', frameworks: ['insightflow'] }],
    }));
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await vi.waitFor(() => expect(host.textContent).toContain('社区技能合集'));
    host.querySelector<HTMLButtonElement>('[aria-label="查看baoyu-skills详情"]')!.click();
    await nextTick();
    button('安装技能').click();
    await vi.waitFor(() => expect(document.querySelector('.bundle-picker select')).not.toBeNull());
    expect(button('使用技能', document.querySelector('[role="dialog"]')!).disabled).toBe(true);
    const select = document.querySelector<HTMLSelectElement>('.bundle-picker select')!;
    select.value = 'baoyu-second';
    select.dispatchEvent(new Event('change'));
    await nextTick();
    button('使用技能', document.querySelector('[role="dialog"]')!).click();
    expect(prompt).toHaveBeenCalledWith(expect.objectContaining({ nativeSkill: 'zerone-baoyu-skills:baoyu-second' }), '');
  });

  it('仅将已安装的 InsightFlow 目录技能列入我的技能', async () => {
    const prompt = vi.fn();
    const installedPlugin = { id: 'zerone-market-demo', displayName: 'market-demo', enabled: true, state: 'ok', skillCount: 1 };
    installSource.mockImplementation(async () => {
      rows.value = [{ id: installedPlugin.id, displayName: installedPlugin.displayName, installedPlugin }] as PluginViewModel[];
      return installedPlugin;
    });
    loadPluginCapabilities.mockResolvedValue({
      skills: [{ name: 'market-demo' }],
      mcpServers: [],
    });
    fetchCatalog.mockResolvedValueOnce(Response.json({
      data: [
        { id: 0, name: 'market-demo', description: 'DCF 估值：第三方市场介绍：估值示例', category: '社区研究', frameworks: ['codex', 'insightflow'] },
        { name: 'ascii-demo', description: '市场追踪: 查看市场趋势', category: '社区研究', frameworks: ['insightflow'] },
        { name: 'legacy-demo', description: '在[社区文档](https://example.test)中了解用法。', category: '社区研究', frameworks: ['insightflow'] },
        { name: 'english-demo', description: 'Market: 查看市场趋势', category: '社区研究', frameworks: ['insightflow'] },
        { name: 'blank-demo', description: '  ', category: '社区研究', frameworks: ['insightflow'] },
        { name: 'missing-demo', category: '社区研究', frameworks: ['insightflow'] },
        { name: 'null-demo', description: null, category: '社区研究', frameworks: ['insightflow'] },
        { name: 'other-demo', description: '其他框架', category: '社区研究', frameworks: ['codex'] },
        { name: 'unknown-demo', description: '未指定框架', category: '社区研究' },
      ],
    }));
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await vi.waitFor(() => expect(host.textContent).toContain('第三方市场介绍'));
    expect(host.textContent).toContain('价值投资评分');
    expect(host.textContent).toContain('客户账户解释');
    const allSkills = host.querySelector('.skill-catalog')!;
    expect(allSkills.textContent).not.toMatch(/other-demo|unknown-demo/);
    expect(allSkills.querySelectorAll('.skill-meta-date')).toHaveLength(allSkills.querySelectorAll('.skill-card').length);
    const marketCard = allSkills.querySelector<HTMLButtonElement>('[aria-label="查看DCF 估值详情"]');
    expect(marketCard?.querySelector('h3')?.textContent).toBe('DCF 估值');
    expect(marketCard?.querySelector('p')?.textContent).toBe('第三方市场介绍：估值示例');
    expect(marketCard?.querySelector('.skill-meta-date')?.textContent).toContain('同步');
    expect(allSkills.querySelector('[aria-label="查看市场追踪详情"]')).not.toBeNull();
    expect(allSkills.querySelector('[aria-label="查看legacy-demo详情"]')).not.toBeNull();
    for (const name of ['english-demo', 'blank-demo', 'missing-demo', 'null-demo']) {
      expect(allSkills.querySelector(`[aria-label="查看${name}详情"] h3`)?.textContent).toBe(name);
    }
    expect(fetchCatalog).toHaveBeenCalledWith(
      'https://skills-api.zerone.run/api/skills?lang=zh&framework=insightflow',
      expect.objectContaining({ credentials: 'omit' }),
    );
    button('我的').click();
    await nextTick();
    expect(host.querySelector('.skill-featured')).toBeNull();
    const mySkills = host.querySelector('.skill-catalog')!;
    expect(mySkills.textContent).not.toContain('价值投资评分');
    expect(mySkills.textContent).not.toContain('第三方市场介绍');
    expect(mySkills.querySelectorAll('.skill-meta-date')).toHaveLength(mySkills.querySelectorAll('.skill-card').length);
    expect(mySkills.querySelectorAll('.skill-card')).toHaveLength(0);
    expect(mySkills.textContent).not.toContain('客户账户解释');
    button('机构').click();
    await nextTick();
    const orgSkills = host.querySelector('.skill-catalog')!;
    expect(orgSkills.textContent).toContain('第三方市场介绍');
    expect(orgSkills.textContent).toContain('同步');
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索技能"]')!;
    search.value = 'market-demo';
    search.dispatchEvent(new Event('input'));
    await nextTick();
    const card = orgSkills.querySelector<HTMLButtonElement>('[aria-label="查看DCF 估值详情"]')!;
    card.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('社区技能使用说明'));
    expect(document.querySelector('[role="dialog"] .ui-dialog__title')?.textContent).toBe('DCF 估值');
    const links = [...document.querySelectorAll('[role="dialog"] a')].map((link) => link.getAttribute('href'));
    expect(links).toContain('https://skills.zerone.run/zh/skill/market-demo');
    expect(links).toContain('https://skills-api.zerone.run/api/skills/market-demo/install?framework=codex&lang=zh');
    expect(button('安装技能').disabled).toBe(false);
    button('安装技能').click();
    await vi.waitFor(() => expect(installSource).toHaveBeenCalledWith('zerone:market-demo'));
    await vi.waitFor(() => expect(button('使用技能', document.querySelector('[role="dialog"]')!).disabled).toBe(false));
    expect(button('机构').getAttribute('aria-pressed')).toBe('true');
    button('使用技能', document.querySelector('[role="dialog"]')!).click();
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ nativeSkill: 'zerone-market-demo:market-demo' }),
      '',
    ));
    rows.value = [{ id: installedPlugin.id, displayName: installedPlugin.displayName, installedPlugin: { ...installedPlugin, enabled: false } }] as PluginViewModel[];
    button('我的').click();
    await nextTick();
    const installedCards = host.querySelectorAll('.skill-catalog .skill-card');
    expect(installedCards).toHaveLength(1);
    expect(installedCards[0]?.textContent).toContain('DCF 估值');
    expect(installedCards[0]?.textContent).not.toContain('使用技能');
  });

  it('安装 Kimi 工作台技能后可以在对话中通过本地技能引用启动任务', async () => {
    const prompt = vi.fn();
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await nextTick();
    const card = host.querySelector('[aria-label="查看股票技术分析详情"]')!.closest('article')!;
    button('安装', card).click();
    await nextTick();
    await vi.waitFor(() => expect(card.textContent).toContain('已安装'));
    expect(installedMarkdown).toContain('MACD、RSI 和布林带');
    button('我的').click();
    await nextTick();
    const installedCard = host.querySelector('[aria-label="查看股票技术分析详情"]')!.closest('article')!;
    button('使用技能', installedCard).click();
    expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'kimi:stock-technical-analysis', nativeSkill: 'work-kimi-stock-technical-analysis:kimi-stock-technical-analysis' }),
      '',
    );
  });

  it('预览并安装开源技能后，请求对话使用已注册的原生技能', async () => {
    const prompt = vi.fn();
    fetchCatalog.mockImplementation(async (url: string) => {
      if (url.endsWith('/SKILL.md')) {
        return new Response('---\nname: catalyst-calendar\ndescription: Calendar workflow\n---\n\nOrganize events by date.');
      }
      if (url.endsWith('/LICENSE')) return new Response('Example upstream license.');
      return Response.json({ data: [] });
    });
    const installedPlugin = { id: 'finance-catalyst-calendar', displayName: '财报与事件日历', enabled: true, state: 'ok', skillCount: 1 };
    fakes.uploadFile.mockResolvedValue({ id: 'f_skill' });
    installSource.mockImplementation(async () => {
      rows.value = [{ id: installedPlugin.id, displayName: installedPlugin.displayName, installedPlugin }] as PluginViewModel[];
      return installedPlugin;
    });
    await mount(Capabilities, { onPrompt: prompt });
    button('技能').click();
    await nextTick();
    host.querySelector<HTMLButtonElement>('[aria-label="查看财报与事件日历详情"]')!.click();
    await vi.waitFor(() => expect(button('安装技能').disabled).toBe(false));
    button('安装技能').click();
    await vi.waitFor(() => expect(installSource).toHaveBeenCalledWith('upload:f_skill'));
    await vi.waitFor(() => expect(button('使用技能', document.querySelector('[role="dialog"]')!)).not.toBeNull());
    button('使用技能', document.querySelector('[role="dialog"]')!).click();
    expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({ nativeSkill: 'finance-catalyst-calendar:catalyst-calendar' }),
      '',
    );
  });

  it('开源 MCP 预填已知配置，连接验证后可从插件详情进入对话', async () => {
    const prompt = vi.fn();
    const installedPlugin = { id: 'sec-edgar-filings', displayName: 'SEC EDGAR 公告', enabled: true, state: 'ok' };
    fakes.uploadFile.mockImplementation(async ({ file }: { file: Blob }) => {
      const content = await readManifest(file);
      expect(JSON.parse(content)).toMatchObject({
        name: 'sec-edgar-filings',
        verifyMcp: true,
        mcpServers: { 'sec-edgar-filings': { transport: 'stdio', command: 'uvx', args: ['mcp-server-edgar==0.1.2'] } },
      });
      return { id: 'f_sec' };
    });
    installSource.mockImplementation(async () => {
      rows.value = [{ id: installedPlugin.id, displayName: installedPlugin.displayName, installedPlugin }] as PluginViewModel[];
      return installedPlugin;
    });
    await mount(Capabilities, { onPlugin: prompt });
    host.querySelector<HTMLButtonElement>('[aria-label="安装SEC EDGAR 公告"]')!.click();
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('无需 API 密钥');
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.querySelector('[data-plugin-details="sec-edgar-filings"]')).not.toBeNull());
    button('在对话中使用').click();
    expect(prompt).toHaveBeenCalledWith('SEC EDGAR 公告', expect.stringContaining('sec-edgar-filings'));
  });

  it.each([
    ['MCP', 'MCP 配置 JSON', '{"mcpServers":{"data":{"url":"https://example.test/mcp"}}}'],
    ['业务 API', '业务 API 地址', 'https://example.test/quotes'],
  ])('从新增入口导入%s并显示同一插件详情', async (mode, label, value) => {
    fakes.uploadFile.mockResolvedValue({ id: 'f_uploaded' });
    installSource.mockImplementation(async () => {
      const installedPlugin = { id: 'market-data', displayName: '市场数据', enabled: true, state: 'ok' };
      rows.value = [{ id: installedPlugin.id, displayName: installedPlugin.displayName, installedPlugin }] as PluginViewModel[];
      return installedPlugin;
    });
    await mount(Capabilities);
    button('新增').click();
    await nextTick();
    button(mode).click();
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]')!;
    for (const [name, input] of [['显示名称', '市场数据'], ['插件标识', 'market-data'], [label, value]] as const) {
      const field = [...dialog.querySelectorAll('label')].find((item) => item.textContent?.trim() === name)!
        .querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
      field.value = input;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.querySelector('[data-plugin-details="market-data"]')).not.toBeNull());
    expect(fakes.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'kimi.plugin.json' }));
    expect(installSource).toHaveBeenCalledWith('upload:f_uploaded');
  });

  it('模型 API 复用模型服务配置表单', async () => {
    await mount(Capabilities);
    button('新增').click();
    await nextTick();
    button('模型 API').click();
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('模型服务表单');
  });

  it.each(['md', 'zip'])(
    '上传 %s 技能后可以在我的技能中使用',
    async (extension) => {
      const prompt = vi.fn();
      await mount(Capabilities, { onPrompt: prompt });
      button('技能').click();
      await nextTick();
      button('上传技能').click();
      await nextTick();
      const content = '# 工作方法\n\n整理提供的材料，保留原始出处。';
      const source = `---\r\nname: 工作方法\r\ndescription: 整理材料并保留出处\r\n---\r\n${content}`;
      const bytes =
        extension === 'zip'
          ? zipSync({
              'example/SKILL.md': new Uint8Array(strToU8(source)),
              'example/run.sh': new Uint8Array(strToU8('exit 1')),
            })
          : strToU8(source);
      const file = new File([new Uint8Array(bytes)], `SKILL.${extension}`);
      Object.defineProperties(file, {
        text: { value: async () => source },
        arrayBuffer: { value: async () => bytes.slice().buffer },
      });
      const input = document.querySelector<HTMLInputElement>(
        '[aria-label="选择技能文件"]',
      )!;
      Object.defineProperty(input, 'files', { value: [file] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => {
        expect(
          document.querySelector('[role="dialog"] .error')?.textContent ?? '',
        ).toBe('');
        expect(
          document.querySelector<HTMLTextAreaElement>('details textarea')
            ?.value,
        ).toBe(content);
      });
      const dialog = document.querySelector('[role="dialog"]')!;
      const fields = [
        dialog.querySelector<HTMLInputElement>('input:not([type="file"])')!,
        dialog.querySelector<HTMLTextAreaElement>('textarea')!,
      ];
      expect(fields.map(({ value }) => value)).toEqual([
        '工作方法',
        '整理材料并保留出处',
      ]);
      for (const [index, value] of [
        `上传技能 ${extension}`,
        '整理本地材料',
      ].entries()) {
        fields[index]!.value = value;
        fields[index]!.dispatchEvent(new Event('input', { bubbles: true }));
      }
      dialog
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
      const card = [
        ...host.querySelectorAll<HTMLElement>('.skill-catalog .skill-card'),
      ].find((item) => item.textContent?.includes(`上传技能 ${extension}`))!;
      expect(card.textContent).toContain('已安装');
      button('使用技能', card).click();
      expect(installedMarkdown).toContain(content);
      expect(installedMarkdown).not.toContain('exit 1');
      expect(prompt.mock.calls[0]?.[0].nativeSkill).toMatch(/^work-uploaded-/);
      expect(prompt.mock.calls[0]?.[1]).toBe('');
      expect(prompt.mock.calls[0]?.[1]).not.toContain('exit 1');
    },
  );

  it('上传无技能说明的 ZIP 时显示可修正的错误', async () => {
    await mount(Capabilities);
    button('技能').click();
    await nextTick();
    button('上传技能').click();
    await nextTick();
    const bytes = zipSync({ 'README.md': new Uint8Array(strToU8('example')) });
    const file = new File([new Uint8Array(bytes)], 'invalid.zip');
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.slice().buffer,
    });
    const input = document.querySelector<HTMLInputElement>(
      '[aria-label="选择技能文件"]',
    )!;
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
        '应包含一份 SKILL.md',
      ),
    );
    expect(button('安装到我的技能').disabled).toBe(true);
  });
});
