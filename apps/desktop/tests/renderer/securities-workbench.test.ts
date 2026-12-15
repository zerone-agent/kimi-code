// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, h, nextTick, ref, type App } from 'vue';
import { initClientApi, resetClientApi } from '@moonshot-ai/app-client/client';
import { appSession, createFakeKimiWebApi } from '@moonshot-ai/app-client/testing';
import type { CustomWorkbenchAction, ProjectCustomWorkbench } from '@moonshot-ai/app-core/api';
import { useConfirmDialog } from '@moonshot-ai/app-client/composables';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import Workbench from '../../src/renderer/securities/Workbench.vue';
import quotes from '../../src/renderer/securities/quotes.json';
import WorkbenchNav from '../../src/renderer/securities/WorkbenchNav.vue';
import { activateRealSession, formatMaterialQuote, workbenchDraftScope } from '../../src/renderer/securities/real-session';
import {
  WorkbenchModeKey,
  bindKimiSession,
  activeSession,
  findWorkbenchSession,
  createDesk,
  newSession,
  normalizeWorkbenchNames,
  preferredWorkbench,
  restoreWorkbenchConversation,
  setWorkbenchArchived,
  isWorkbenchNameTaken,
  openSession,
  securities,
} from '../../src/renderer/securities/state';

let app: App;
let host: HTMLElement;

async function click(label: string): Promise<void> {
  const button = [...host.querySelectorAll('button')].find(
    (item) => item.textContent?.includes(label) || item.getAttribute('aria-label') === label ||
      item.getAttribute('aria-label') === label + ' · 选择预设'
  );
  expect(button, `找不到按钮 ${label}`).toBeDefined();
  button!.click();
  await nextTick();
}

async function editArtifact(): Promise<HTMLTextAreaElement> {
  const field = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
  if (field.style.display === 'none') await click('编辑');
  expect(field.style.display).not.toBe('none');
  return field;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  securities.active = true;
  securities.builder = false;
  securities.selecting = true;
  securities.deskId = '';
  securities.sessionId = '';
  securities.desks = [];
  securities.expanded = [];
  securities.defaultDeskId = undefined;
  host = document.createElement('div');
  document.body.append(host);
  app = createApp(Workbench);
  app.mount(host);
});

afterEach(() => {
  app.unmount();
  host.remove();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('证券工作台前端演示', () => {
  it('恢复桌面会话时选中原工作台，忽略普通会话和已归档的工作台', () => {
    const desk = createDesk('research', '默认工作台', { workspaceId: 'project', workspaceRoot: '/test/desk', sessionId: 'existing-session' });
    const session = desk.sessions[0]!;
    securities.active = false;
    restoreWorkbenchConversation('ordinary-session');
    expect(securities.active).toBe(false);

    restoreWorkbenchConversation('existing-session');
    expect(securities.active).toBe(true);
    expect(securities.deskId).toBe(desk.id);
    expect(securities.sessionId).toBe(session.id);
    expect(desk.sessions).toHaveLength(1);

    securities.active = false;
    desk.archived = true;
    restoreWorkbenchConversation('existing-session');
    expect(securities.active).toBe(false);
  });

  it('默认工作台与其他预设一样确认后才创建', async () => {
    app.unmount();
    app = createApp(Workbench, { showDefaultPreset: true });
    app.mount(host);

    await click('默认工作台');
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('确认创建工作台');
    expect(securities.desks).toHaveLength(0);

    await click('确认创建并进入对话');
    expect(securities.desks).toMatchObject([{ name: '默认工作台', blank: true, sessions: [{ name: '新对话' }] }]);
    expect(securities.selecting).toBe(false);
  });

  it('通过投顾预设卡片发起自定义时直接使用该预设，即使已有投顾项目', async () => {
    createDesk('advisor', '已有投顾项目', {
      workspaceId: 'advisor-project', workspaceRoot: '/test/advisor',
      sessionId: 'advisor-session', advisorProjectReady: true,
    });
    securities.selecting = true;
    app.unmount();
    const createWorkbench = vi.fn();
    app = createApp({
      render: () => h(Workbench, { nativePanel: true, onCreateWorkbench: createWorkbench }, { conversation: () => '' }),
    });
    app.mount(host);

    await click('投资顾问 · 自定义工作台');
    const dialog = host.querySelector('[role="dialog"]');
    expect(dialog?.querySelector('h2')?.textContent).toBe('进入构建者模式');
    expect(dialog?.textContent).toContain('基于「投资顾问」自定义工作台');
    expect(dialog?.querySelector('input')).toBeNull();
    expect(createWorkbench).not.toHaveBeenCalled();
    await click('确认进入构建者');
    expect(createWorkbench).toHaveBeenCalledWith('advisor', '投资顾问工作台', false, true, undefined);
  });

  it('首页可进入构建会话，未启用的草稿也能返回原工作台', async () => {
    const desk = createDesk('advisor', '回访');
    const business = desk.sessions[0]!;
    const editor = newSession(desk);
    editor.workbenchAuthoring = true;
    securities.active = false;
    app.unmount();
    app = createApp(WorkbenchNav, { desktop: true }).use(createKimiI18n({ locale: 'zh' }));
    app.mount(host);
    await click('构建者模式');
    expect(activeSession()?.id).toBe(editor.id);
    expect(securities.builder).toBe(true);
    await click('工作台模式');
    expect(activeSession()?.id).toBe(business.id);
    expect(securities.builder).toBe(false);
    expect(desk.sessions).toHaveLength(2);
  });

  it.each([false, true])('继续编辑并首次启用后，业务会话保留启用版，仅为已聊过的会话另开新对话（有历史 %s）', async used => {
    const project = createDesk('advisor', '我的回访', {
      workspaceId: 'my-project', workspaceRoot: '/test/advisor',
      sessionId: 'general', advisorProjectReady: true,
    });
    const editor = newSession(project);
    editor.kimiSessionId = 'builder';
    editor.workbenchAuthoring = true;
    securities.selecting = true;
    const doc: ProjectCustomWorkbench = {
      id: 'workbench', preset: 'advisor', authoring_session_id: 'builder',
      draft: {
        revision: 2,
        definition: {
          title: '客户维护', web: '<p>概览</p>', skills: [], tools: [], collections: [], system_prompt: '',
          tabs: [{ id: 'artifacts', label: '沟通纪要' }, { id: 'customers', label: '联系人' }],
        },
      },
    };
    const create = vi.fn(async () => appSession({ id: 'fresh', workspaceId: 'my-project' }));
    const update = vi.fn(async (_workspaceId: string, action: CustomWorkbenchAction) => {
      if (action.action !== 'enable') throw new Error('意外操作');
      doc.active = doc.draft;
      return structuredClone(doc);
    });
    initClientApi(createFakeKimiWebApi({
      getCustomWorkbench: async () => structuredClone(doc), updateCustomWorkbench: update, createSession: create,
      getSession: async id => appSession({ id, workspaceId: 'my-project', ...(used ? { lastPrompt: '历史任务' } : {}) }),
    }));
    app.unmount();
    const target = document.createElement('div');
    target.id = 'workbench-panel-target';
    document.body.append(target);
    const reply = ref('');
    const workbench = ref<InstanceType<typeof Workbench> | null>(null);
    try {
      app = createApp({
        render: () => [h(WorkbenchNav, { desktop: true }), h(Workbench, {
          ref: workbench, nativePanel: true, panelReady: true, panelVisible: true, finishedReplyId: reply.value,
        }, { conversation: () => '' })],
      }).provide(WorkbenchModeKey, computed(() => workbench.value?.switchWorkbenchMode ?? null)).use(createKimiI18n({ locale: 'zh' }));
      app.mount(host);
      await vi.waitFor(() => expect(host.textContent).toContain('客户维护'));
      await click('继续编辑');
      const button = (label: string) => [...target.querySelectorAll('button')].find(b => b.textContent?.includes(label));
      await vi.waitFor(() => expect(button('在项目中启用')?.disabled).toBe(false));
      expect(activeSession()?.kimiSessionId).toBe('builder');
      expect(target.querySelector('.tabs .active')?.textContent).toContain('沟通纪要');
      button('在项目中启用')!.click();
      await vi.waitFor(() => expect(target.textContent).toContain('已启用版本 2'));
      expect(update).toHaveBeenCalledWith('my-project', { action: 'enable', expected_revision: 2 });
      doc.draft = { revision: 3, definition: { ...doc.draft.definition, title: '新草稿', tabs: [{ id: 'customers', label: '新通讯录' }] } };
      reply.value = 'second-answer';
      await vi.waitFor(() => expect(target.querySelector('.panel-head h2')?.textContent).toBe('新草稿'));
      expect(target.querySelector('.tabs .active')?.textContent).toContain('新通讯录');
      const mode = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.securities-nav > :first-child [role="tab"]')].find(item => item.textContent?.trim() === label);
      expect(mode('构建者模式')?.getAttribute('aria-selected')).toBe('true');
      expect(button('打开业务工作台')).toBeUndefined();
      mode('工作台模式')!.click();
      await vi.waitFor(() => expect(target.querySelector('.panel-head h2')?.textContent).toBe('客户维护'));
      expect(activeSession()?.kimiSessionId).toBe(used ? 'fresh' : 'general');
      expect(target.querySelector('.tabs .active')?.textContent).toContain('沟通纪要');
      expect(target.textContent).not.toContain('新通讯录');
      expect(create).toHaveBeenCalledTimes(used ? 1 : 0);
      expect(project.sessions).toHaveLength(used ? 3 : 2);
      expect(mode('工作台模式')?.getAttribute('aria-selected')).toBe('true');
      mode('构建者模式')!.click();
      await vi.waitFor(() => expect(activeSession()?.kimiSessionId).toBe('builder'));
      expect(project.sessions).toHaveLength(used ? 3 : 2);
      expect(findWorkbenchSession('general')?.archived).toBe(false);
    } finally {
      target.remove();
      resetClientApi();
    }
  });

  it.each([false, true])('冷启动从卡片进入业务会话时排除服务端的编辑会话，已关联工具的历史会话可复用（已关联 %s）', async verified => {
    const desk = createDesk('advisor', '客户服务', {
      workspaceId: 'project', workspaceRoot: '/test/project', sessionId: 'history', advisorProjectReady: true,
    });
    if (verified) desk.sessions[0]!.runtimeWorkbenchId = 'enabled';
    const editor = newSession(desk);
    editor.kimiSessionId = 'builder';
    securities.selecting = true;
    const version = {
      revision: 2, definition: { title: '客户回访', web: '', tools: [], skills: [], collections: [], system_prompt: '', tabs: [{ id: 'artifacts', label: '回访成果' }] },
    };
    const createSession = vi.fn(async () => appSession({ id: 'fresh', workspaceId: 'project' }));
    const getSession = vi.fn(async (id: string) => appSession({ id, workspaceId: 'project', lastTurnReason: 'completed' }));
    initClientApi(createFakeKimiWebApi({
      getCustomWorkbench: async () => ({ id: 'enabled', preset: 'advisor', authoring_session_id: 'builder', draft: version, active: version }),
      createSession, getSession,
    }));
    app.unmount();
    const target = document.createElement('div');
    target.id = 'workbench-panel-target';
    document.body.append(target);
    try {
      app = createApp(Workbench, { nativePanel: true, panelReady: true, panelVisible: true });
      app.mount(host);
      await vi.waitFor(() => expect(host.textContent).toContain('打开工作台 ↗'));
      await click('打开工作台 ↗');
      await vi.waitFor(() => expect(target.querySelector('.tabs .active')?.textContent).toContain('回访成果'));
      expect(securities.builder).toBe(false);
      expect(activeSession()).toMatchObject({ kimiSessionId: verified ? 'history' : 'fresh', runtimeWorkbenchId: 'enabled' });
      expect(getSession).not.toHaveBeenCalledWith('builder');
      expect(createSession).toHaveBeenCalledTimes(verified ? 0 : 1);
      expect(findWorkbenchSession('history')?.archived).toBe(false);
    } finally {
      target.remove();
      resetClientApi();
    }
  });

  it('新对话优先选中可用的默认工作台，归档后回退到其他已有工作台', () => {
    const first = createDesk('research', '研究', { workspaceId: 'project-1', workspaceRoot: '/test/one', sessionId: 'session-1' });
    const preferred = createDesk('advisor', '投顾', { workspaceId: 'project-2', workspaceRoot: '/test/two', sessionId: 'session-2' });
    expect(preferredWorkbench(securities.desks, preferred.id)?.id).toBe(preferred.id);
    preferred.archived = true;
    expect(preferredWorkbench(securities.desks, preferred.id)?.id).toBe(first.id);
  });

  it('保留已有编号，为旧重名和新工作台分配空闲编号，并识别改名冲突', () => {
    const original = createDesk('research', '研究');
    const duplicate = createDesk('research', '旧名称');
    const numbered = createDesk('research', '研究（2）');
    duplicate.name = original.name;

    normalizeWorkbenchNames(securities.desks);

    expect([original.name, duplicate.name, numbered.name]).toEqual(['研究', '研究（3）', '研究（2）']);
    expect(createDesk('research', '研究').name).toBe('研究（4）');
    expect(isWorkbenchNameTaken(' 研究（2） ', original.id)).toBe(true);
    expect(isWorkbenchNameTaken('研究', original.id)).toBe(false);
  });

  it('证据按当前会话分页，删除末页唯一一条后回到有效页', async () => {
    const desk = createDesk('research', '证据分页');
    const first = activeSession()!;
    first.tab = 'evidence';
    first.materials = Array.from({ length: 11 }, (_, i) => ({
      id: String(i), name: '资料' + i, version: 'v1', content: '证据内容' + i, kind: '文件',
    }));
    await nextTick();
    expect(host.querySelectorAll('.evidence-card')).toHaveLength(5);
    expect(host.querySelector<HTMLButtonElement>('.list-pager button')!.disabled).toBe(true);
    await click('下一页');
    await click('下一页');
    expect(host.querySelectorAll('.evidence-card')).toHaveLength(1);
    expect(host.querySelector<HTMLButtonElement>('.list-pager button:last-child')!.disabled).toBe(true);
    const second = newSession(desk);
    second.tab = 'evidence';
    await nextTick();
    expect(host.querySelector('.list-pager')).toBeNull();
    openSession(desk, first);
    await nextTick();
    expect(host.querySelector('.list-pager')?.textContent).toContain('3 / 3');
    host.querySelector<HTMLButtonElement>('.evidence-remove')!.click();
    await nextTick();
    expect(host.querySelector('.list-pager')?.textContent).toContain('2 / 2');
    expect(host.querySelectorAll('.evidence-card')).toHaveLength(5);
    await click('上一页');
    expect(host.querySelector('.list-pager')?.textContent).toContain('1 / 2');
  });

  it('产物在过滤和版本分组后分页，搜索回到首页，编辑返回仍在原页', async () => {
    const desk = createDesk('research', '产物分页');
    const current = activeSession()!;
    current.tab = 'artifacts';
    current.drafts = Array.from({ length: 6 }, (_, i) => ({
      id: String(i), name: '草稿' + i, created: i, content: '正文' + i,
    }));
    for (const revision of [1, 2]) {
      securities.desks[0]!.shared.push({ id: 's' + revision, artifactId: 'shared', revision, kind: '稿件', name: '共享稿', version: 'v' + revision, content: '历史' });
    }
    expect(desk.id).toBe(securities.deskId);
    await nextTick();
    expect(host.querySelector('button[aria-label="产物"] .tab-count')?.textContent).toBe('7');
    expect(host.querySelector('.list-pager')?.textContent).toContain('共 7 项');
    expect(host.querySelectorAll('.artifact-panel .list-card')).toHaveLength(5);
    await click('下一页');
    expect(host.querySelector('.past-versions')).not.toBeNull();
    await click('草稿5');
    expect(host.querySelector('.list-pager')).toBeNull();
    expect(current.draft).toBe('正文5');
    await click('返回列表');
    expect(host.querySelector('.list-pager')?.textContent).toContain('2 / 2');
    const input = host.querySelector<HTMLInputElement>('.artifact-panel .search')!;
    input.value = '草稿';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.querySelector('.list-pager')?.textContent).toContain('1 / 2');
    input.value = '共享稿';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.querySelector('.list-pager')).toBeNull();
    expect(host.querySelector('.past-versions')).not.toBeNull();
    expect(current.draft).toBe('正文5');
  });

  it('工作台文字开关跟随整个原生右栏，切换开关不强制激活工作台标签', async () => {
    app.unmount();
    createDesk('research', '研究工作台');
    const target = document.createElement('div');
    target.id = 'workbench-panel-target';
    document.body.append(target);
    const onTogglePanel = vi.fn();
    const onShowPanel = vi.fn();
    app = createApp({
      render: () => h(Workbench, {
        nativePanel: true, panelReady: true, panelVisible: true, onTogglePanel, onShowPanel,
      }, { conversation: () => h('div', '真实会话') }),
    });
    try {
      app.mount(host);
      await nextTick();
      expect(host.querySelector('.workbench-panel-toggle')?.getAttribute('aria-expanded')).toBe('true');
      await click('收起工作台');
      expect(onTogglePanel).toHaveBeenCalledOnce();
      expect(onShowPanel).not.toHaveBeenCalled();
    } finally {
      target.remove();
    }
  });
  it('真实会话顶部可重命名当前会话并将当前工作台设为默认', async () => {
    app.unmount();
    const renamed = vi.fn();
    const desk = createDesk('research', '研究工作台');
    const session = desk.sessions[0]!;
    app = createApp({ render: () => h(Workbench, { realSessionTitle: '原会话标题', onRenameSession: renamed }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await click('设为默认');
    expect(securities.defaultDeskId).toBe(desk.id);
    expect([...host.querySelectorAll('button')].find((button) => button.textContent === '默认')?.getAttribute('aria-pressed')).toBe('true');
    await click('改名');
    const input = host.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    expect(input.value).toBe('原会话标题');
    input.value = '新的会话标题';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    await click('保存');
    expect(renamed).toHaveBeenCalledWith(session, '新的会话标题');
  });
  it.each([
    ['投行项目人员', 'banking', 'project', '项目资料自动检查'],
    ['机构销售', 'sales', 'reports', '核对版本，整理路演资料'],
  ] as const)('选择%s预设后可创建对应工作台和独立会话', async (name, role, tab, task) => {
    await click(name);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(name);
    await click('确认创建并进入对话');
    expect(securities.desks[0]).toMatchObject({ role, name: `${name}工作台`, sessions: [{ tab }] });
    expect(host.querySelector('[aria-label="工作台右栏"]')?.textContent).toContain(`${name}工作台`);
    expect(host.querySelector('[aria-label="工作台右栏"]')?.textContent).toContain(task);
    expect(host.querySelector('[aria-label="工作台右栏"]')?.textContent).not.toContain('投资顾问工作台');
  });

  it('窗口由宽变窄时收起遮挡会话的工作台右栏，用户仍可手动打开', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    expect(host.querySelector('[aria-label="工作台右栏"]')).not.toBeNull();
    vi.stubGlobal('innerWidth', 800);
    window.dispatchEvent(new Event('resize'));
    await nextTick();
    expect(host.querySelector('[aria-label="工作台右栏"]')).toBeNull();
    await click('打开工作台');
    expect(host.querySelector('[aria-label="工作台右栏"]')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('保存失败时在工作台提示刷新会丢失当前改动', async () => {
    const save = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Storage full', 'QuotaExceededError'); });
    try {
      createDesk('research', '示例工作台');
      await nextTick();
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('刷新后会丢失');
    } finally {
      save.mockRestore();
    }
  });

  it('新建会话绑定 Kimi 后保存到本地工作台状态', async () => {
    createDesk('research', '分析师台');
    const session = newSession(securities.desks[0]!);
    await nextTick();
    expect(bindKimiSession(session, 'kimi-persisted')).toBe(true);
    await nextTick();
    const saved = JSON.parse(localStorage.getItem('kimi-securities-workbench-demo-v1')!);
    expect(saved.desks[0].sessions.find((item: { id: string }) => item.id === session.id).kimiSessionId).toBe('kimi-persisted');
  });

  it('未绑定会话各用独立草稿范围，绑定后沿用真实会话范围', () => {
    createDesk('research', '分析师台');
    const desk = securities.desks[0]!;
    const a = desk.sessions[0]!;
    const b = newSession(desk);
    expect(workbenchDraftScope(a)).not.toBe(workbenchDraftScope(b));
    expect(bindKimiSession(a, 'kimi-a')).toBe(true);
    expect(workbenchDraftScope(a)).toBeUndefined();
  });

  it('Kimi 空字符串草稿状态可以打开新的工作台会话', async () => {
    createDesk('research', '分析师台');
    const session = securities.desks[0]!.sessions[0]!;
    const ready = await activateRealSession(session, {
      select: async () => {}, openDraft: () => true, activeId: () => '', current: () => true,
    });
    expect(ready).toBe(true);
  });

  it('真实会话切换完成前不允许使用旧的活动会话', async () => {
    createDesk('research', '分析师台');
    const session = securities.desks[0]!.sessions[0]!;
    bindKimiSession(session, 'kimi-a');
    let activeId: string | null = 'other';
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    let ready = false;
    const pending = activateRealSession(session, {
      select: async (id) => { await gate; activeId = id; },
      openDraft: () => { activeId = null; return true; },
      activeId: () => activeId,
      current: () => true,
    }).then((value) => { ready = value; });
    expect(ready).toBe(false);
    finish();
    await pending;
    expect(ready).toBe(true);
    expect(activeId).toBe('kimi-a');
    const stale = await activateRealSession(session, {
      select: async () => {}, openDraft: () => true, activeId: () => 'other', current: () => true,
    });
    expect(stale).toBe(false);
  });

  it('选中演示资料后保留名称、版本、标识和正文', () => {
    const quote = formatMaterialQuote({ id: 'm1', name: '合同公告', version: 'v1', kind: '公告', content: '合同金额 8 亿元', provenance: 'demo' });
    expect(quote.text).toContain('合同公告');
    expect(quote.text).toContain('合同金额 8 亿元');
    expect(quote.comment).toContain('v1');
    expect(quote.comment).toContain('演示');
    expect(quote.source).toContain('合同公告');
  });

  it('用户提供的资料和来源未标注的旧资料不会被标成演示资料', () => {
    const base = { id: 'real-1', name: '用户报告', version: '本会话', kind: '文件' as const, content: '用户提供的正文' };
    const provided = formatMaterialQuote({ ...base, provenance: 'user' });
    expect(provided.source).toContain('用户提供');
    expect(provided.source).not.toContain('演示');
    expect(provided.text).toContain('用户提供的正文');
    const unknown = formatMaterialQuote(base);
    expect(unknown.source).toContain('来源未标注');
    expect(unknown.source).not.toContain('演示');
    const legacy = formatMaterialQuote({ ...base, name: '粘贴的报告正文', version: '本会话 · 演示' });
    expect(legacy.source).toContain('来源未标注');
    expect(legacy.source).not.toContain('演示');
  });

  it('虚构行业变化提供可核对的数值并明确标示为本地样例', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    await click('比亚迪 经营数据更新');
    expect(host.textContent).toContain('本地构造的虚构样例');
    expect(host.textContent).toContain('净利润');
    expect(host.textContent).toContain('2.00 亿元');
    expect(host.textContent).toContain('2.40 亿元');
    expect(host.textContent).toContain('20.0%');
    expect(host.textContent).toContain('不代表公司实际披露');
  });

  it('半屏进入真实会话时默认收起右栏，仍可手动打开', async () => {
    vi.stubGlobal('innerWidth', 800);
    app.unmount();
    createDesk('research', '分析师台');
    app = createApp({ render: () => h(Workbench, null, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await nextTick();
    expect(host.querySelector('[aria-label="工作台右栏"]')).toBeNull();
    await click('打开工作台');
    expect(host.querySelector('[aria-label="工作台右栏"]')).not.toBeNull();
  });

  it('真实对话模式将岗位任务和选择的公告交给聊天输入框', async () => {
    vi.stubGlobal('innerWidth', 1400);
    app.unmount();
    createDesk('research', '分析师台');
    const task = vi.fn();
    const material = vi.fn((_material, complete: (success: boolean) => void) => complete(true));
    app = createApp({ render: () => h(Workbench, { onTaskPrompt: task, onSelectMaterial: material }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await nextTick();
    await click('准备晨会简报');
    expect(task).toHaveBeenCalledWith(expect.stringMatching(/^请根据所选行情和公告准备晨会简报。.*原预测/), securities.sessionId);
    await click('宁德时代关于签订重大合同的公告');
    expect(material).not.toHaveBeenCalled();
    await click('用于本次提问');
    expect(material).toHaveBeenCalledWith(expect.objectContaining({ name: '宁德时代关于签订重大合同的公告', version: expect.stringContaining('v1'), content: expect.stringContaining('合同金额') }), expect.any(Function));
  });

  it('真实对话槽位与工作台右栏同时显示，不展示演示发送框', async () => {
    vi.stubGlobal('innerWidth', 1400);
    app.unmount();
    createDesk('research', '分析师台');
    app = createApp({ render: () => h(Workbench, null, { conversation: () => h('div', '真实会话区域') }) });
    app.mount(host);
    await nextTick();
    expect(host.textContent).toContain('真实会话区域');
    expect(host.querySelector('[aria-label="工作台右栏"]')).not.toBeNull();
    expect(host.textContent).not.toContain('本地演示');
  });

  it('真实会话关联不会覆盖现有会话，也不能被其他工作台会话复用', () => {
    createDesk('research', '分析师台');
    const desk = securities.desks[0]!;
    const first = desk.sessions[0]!;
    const second = newSession(desk);
    expect(bindKimiSession(first, 'kimi-a')).toBe(true);
    expect(findWorkbenchSession('kimi-a')?.id).toBe(first.id);
    expect(bindKimiSession(second, 'kimi-a')).toBe(false);
    expect(bindKimiSession(first, 'kimi-b')).toBe(false);
    expect(first.kimiSessionId).toBe('kimi-a');
    expect(second.kimiSessionId).toBeUndefined();
    expect(bindKimiSession(second, 'kimi-b')).toBe(true);
    expect(findWorkbenchSession('kimi-b')?.id).toBe(second.id);
  });

  it('演示进度可展开，完成后保留折叠的状态说明', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '演示任务';
    await nextTick();
    await click('发送');
    const running = host.querySelector<HTMLDetailsElement>('details.progress')!;
    expect(running.textContent).toContain('演示进度：处理中');
    expect(running.open).toBe(false);
    running.open = true;
    expect(running.textContent).toContain('不代表真实处理步骤');
    vi.advanceTimersByTime(4000);
    await nextTick();
    const completed = host.querySelector<HTMLDetailsElement>('details.progress')!;
    expect(completed.textContent).toContain('演示进度：已完成');
    expect(completed.open).toBe(false);
    expect(completed.textContent).toContain('不代表真实处理步骤');
  });

  it('投顾右栏按原型显示两项任务并覆盖逾期与今日待办', async () => {
    createDesk('advisor', '客户服务');
    await nextTick();
    const actions = host.querySelectorAll<HTMLButtonElement>('.customer-actions button');
    expect([...actions].map((button) => button.textContent?.trim())).toEqual(['智能客户回访 ↗', '客户账户解释 ↗']);
    actions[0]!.click();
    await nextTick();
    expect(activeSession()?.input).toContain('逾期优先');
    expect(activeSession()?.input).toContain('今日待办');
  });

  it('投顾账户任务展示对应的演示稿及待核实提示', async () => {
    vi.useFakeTimers();
    createDesk('advisor', '客户服务');
    const current = securities.desks[0]!.sessions[0]!;
    await nextTick();
    host.querySelector<HTMLButtonElement>('.customer-actions button:nth-child(2)')!.click();
    await nextTick();
    expect(current.messages).toHaveLength(0);
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts[0]!.name).toBe('账户变化说明');
    expect(current.drafts[0]!.content).toContain('待核实');
    expect(current.drafts[0]!.content).toContain('【演示稿件】');
  });

  it('创建分析师工作台后保留输入与已选资料，浏览公告不会自动选材', async () => {
    await click('证券分析师');
    await click('确认创建并进入对话');
    const input = host.querySelector<HTMLTextAreaElement>('[aria-label="输入问题"]')!;
    input.value = '补充我的要求';
    input.dispatchEvent(new Event('input'));
    await click('选择资料');
    await click('宁德时代关于签订重大合同的公告');
    expect(securities.desks[0]!.sessions[0]!.materials).toHaveLength(0);
    await click('用于本次提问');
    expect(securities.desks[0]!.sessions[0]!.materials).toHaveLength(1);
    await click('返回');
    await click('准备晨会简报');
    expect(input.value).toContain('补充我的要求');
    expect(input.value).toContain('准备晨会简报');
    expect(securities.desks[0]!.sessions[0]!.materials).toHaveLength(1);
    expect(securities.desks[0]!.sessions[0]!.messages).toHaveLength(0);
  });

  it('真实会话选用公告后关闭资料详情并保留选择事件', async () => {
    app.unmount();
    const selected = vi.fn((_material, complete?: (success: boolean) => void) => complete?.(true));
    createDesk('research', '研究工作台');
    app = createApp({ render: () => h(Workbench, { onSelectMaterial: selected }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await click('宁德时代关于签订重大合同的公告');
    expect(host.querySelector('.source-modal')).not.toBeNull();
    await click('用于本次提问');
    expect(selected).toHaveBeenCalledOnce();
    expect(host.querySelector('.source-modal')).toBeNull();
  });

  it('真实会话选材失败时保留资料详情以便重试', async () => {
    app.unmount();
    const selected = vi.fn((_material, complete?: (success: boolean) => void) => complete?.(false));
    createDesk('research', '研究工作台');
    app = createApp({ render: () => h(Workbench, { onSelectMaterial: selected }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await click('宁德时代关于签订重大合同的公告');
    await click('用于本次提问');
    expect(selected).toHaveBeenCalledOnce();
    expect(host.querySelector('.source-modal')?.textContent).toContain('宁德时代关于签订重大合同的公告');
  });

  it('客户名单的账户解释任务绑定新切换的客户会话', async () => {
    app.unmount();
    const task = vi.fn();
    const desk = createDesk('advisor', '投顾工作台');
    const general = desk.sessions[0]!;
    app = createApp({ render: () => h(Workbench, { onTaskPrompt: task }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    const card = [...host.querySelectorAll<HTMLElement>('.client-card')].find((item) => item.textContent?.includes('王女士'))!;
    const button = [...card.querySelectorAll('button')].find((item) => item.textContent?.includes('解释账户'))!;
    button.click();
    await nextTick();
    const customer = desk.sessions.find((item) => item.customer === '王女士')!;
    expect(customer.id).not.toBe(general.id);
    expect(task).toHaveBeenCalledWith(expect.stringMatching(/^请解释本期账户变化并列出待核实项。.*核算单/), customer.id);
  });

  it('清空当前草稿后保留编辑器并允许继续输入', async () => {
    const desk = createDesk('research', '研究工作台');
    const current = desk.sessions[0]!;
    current.tab = 'artifacts';
    current.draft = '原始正文';
    current.activeDraftId = 'draft-1';
    current.drafts = [{ id: 'draft-1', name: '测试稿', content: '原始正文', created: 1 }];
    await nextTick();
    const editor = await editArtifact();
    editor.value = '';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.querySelector('[aria-label="编辑产物"]')).toBe(editor);
    const save = [...host.querySelectorAll<HTMLButtonElement>('.doc-toolbar button')].find((button) => button.textContent?.includes('保存到工作台'))!;
    expect(save.disabled).toBe(true);
    editor.value = '重新输入';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    expect(current.draft).toBe('重新输入');
    expect(current.drafts[0]!.content).toBe('重新输入');
    expect(save.disabled).toBe(false);
  });

  it('真实输入框点击草稿引用回到原稿选区，普通资料不触发', async () => {
    app.unmount();
    const desk = createDesk('research', '研究工作台');
    const current = desk.sessions[0]!;
    current.drafts = [{ id: 'draft-1', name: '测试稿', content: '第一段\n第二段', created: 1 }];
    const material = { id: 'quote-1', name: '测试稿', version: '所选段落', kind: '稿件' as const, content: '第二段', localDraft: true, quotedDraftId: 'draft-1', selectionStart: 4, selectionEnd: 7 };
    const quote = formatMaterialQuote(material);
    current.materialCatalog = [material];
    app = createApp({ render: () => h(Workbench, null, { conversation: () => h('div', [h('span', { class: 'quote-pill', 'data-quote-text': '普通资料', 'data-quote-source': '公告' }, '普通资料'), h('span', { class: 'quote-pill', 'data-quote-text': quote.text, 'data-quote-source': quote.source }, '稿件引用')]) }) });
    app.mount(host);
    const pills = host.querySelectorAll<HTMLElement>('.quote-pill');
    pills[0]!.click();
    await nextTick();
    expect(current.tab).not.toBe('artifacts');
    pills[1]!.click();
    await nextTick();
    await nextTick();
    expect(current.tab).toBe('artifacts');
    expect(current.activeDraftId).toBe('draft-1');
    const editor = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
    expect(editor.selectionStart).toBe(4);
    expect(editor.selectionEnd).toBe(7);
  });

  it('真实会话粘贴报告插入失败时保留正文以便重试', async () => {
    app.unmount();
    const selected = vi.fn((_material, complete?: (success: boolean) => void) => complete?.(false));
    createDesk('research', '研究工作台');
    app = createApp({ render: () => h(Workbench, { onSelectMaterial: selected }, { conversation: () => h('div', '真实会话') }) });
    app.mount(host);
    await click('共享');
    await click('添加资料');
    await click('粘贴报告正文');
    const input = host.querySelector<HTMLTextAreaElement>('[aria-label="报告正文"]')!;
    input.value = '需要保留的报告正文';
    input.dispatchEvent(new Event('input'));
    await nextTick();
    host.querySelector<HTMLButtonElement>('.modal footer .primary')!.click();
    await nextTick();
    expect(selected).toHaveBeenCalledOnce();
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="报告正文"]')?.value).toBe('需要保留的报告正文');
  });

  it('资料弹窗用键盘循环焦点，关闭后返回原入口', async () => {
    await click('证券分析师');
    await click('确认创建并进入对话');
    const trigger = [...host.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === '宁德时代关于签订重大合同的公告')!;
    trigger.focus();
    trigger.click();
    await nextTick();
    await nextTick();
    const dialog = host.querySelector<HTMLElement>('.source-modal')!;
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')];
    expect(document.activeElement).toBe(buttons[0]);
    buttons[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(buttons.at(-1));
    buttons.at(-1)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(buttons[0]);
    buttons[0]!.click();
    await nextTick();
    expect(document.activeElement).toBe(trigger);
  });

  it('切换会话时保留原公告并显示新会话自己的右栏', async () => {
    await click('证券分析师');
    await click('确认创建并进入对话');
    const research = securities.desks[0]!;
    const first = research.sessions[0]!;
    await click('宁德时代关于签订重大合同的公告');
    expect(host.textContent).toContain('合同概况');
    createDesk('advisor', '客户服务');
    await nextTick();
    expect(host.textContent).toContain('今日回访');
    expect(host.textContent).not.toContain('合同概况');
    openSession(research, first);
    await nextTick();
    expect(host.textContent).toContain('合同概况');
  });

  it('从有消息的分析师会话切换到空投顾会话时更新右栏', async () => {
    createDesk('research', '分析师台');
    const analyst = securities.desks[0]!;
    analyst.sessions[0]!.messages.push({
      id: 'sent',
      role: 'user',
      text: '示例提问',
      materials: [],
    });
    await nextTick();
    expect(host.textContent).toContain('示例提问');
    createDesk('advisor', '投顾台');
    await nextTick();
    const panel = host.querySelector('[aria-label="工作台右栏"]')!;
    expect(panel.textContent).toContain('投资顾问工作台');
    expect(panel.textContent).toContain('今日回访');
    expect(panel.textContent).not.toContain('行业情报');
    openSession(analyst, analyst.sessions[0]!);
    await nextTick();
    expect(host.textContent).toContain('示例提问');
    expect(host.querySelector('[aria-label="工作台右栏"]')!.textContent).toContain('行业情报');
  });

  it('选资料时包含本台共享资料并按客户隔离', async () => {
    createDesk('advisor', '客户服务');
    const desk = securities.desks[0]!;
    const general = desk.sessions[0]!;
    desk.shared.push(
      { id: 'general', name: '通用演示资料', version: 'v1', kind: '文件', content: '通用' },
      {
        id: 'wang',
        name: '王女士资料',
        version: 'v1',
        kind: '文件',
        content: '王',
        customer: '王女士',
      },
      {
        id: 'li',
        name: '李先生资料',
        version: 'v1',
        kind: '文件',
        content: '李',
        customer: '李先生',
      }
    );
    await nextTick();
    await click('选择资料');
    expect(host.textContent).toContain('通用演示资料');
    expect(host.textContent).not.toContain('王女士资料');
    expect(host.textContent).not.toContain('李先生资料');
    await click('关闭');
    const wang = newSession(desk, '王女士');
    await nextTick();
    await click('选择资料');
    expect(host.textContent).toContain('通用演示资料');
    expect(host.textContent).toContain('王女士资料');
    expect(host.textContent).not.toContain('李先生资料');
    await click('王女士资料');
    expect(wang.materials).toHaveLength(0);
    await click('用于本次提问');
    expect(wang.materials.map((item) => item.id)).toEqual(['wang']);
    expect(general.materials).toHaveLength(0);
  });

  it('客户会话的演示附件和粘贴材料显式保存后仅该客户可选', async () => {
    createDesk('advisor', '客户服务');
    const desk = securities.desks[0]!;
    const general = desk.sessions[0]!;
    const wang = newSession(desk, '王女士');
    await nextTick();
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['sample'], '客户示例.txt')] });
    input.dispatchEvent(new Event('change'));
    await nextTick();
    expect(desk.shared).toHaveLength(0);
    await click('保存附件客户示例.txt到工作台');
    expect(desk.shared[0]).toMatchObject({ name: '客户示例.txt', customer: '王女士' });
    await click('选择资料');
    await click('粘贴报告正文');
    const report = host.querySelector<HTMLTextAreaElement>('[aria-label="报告正文"]')!;
    report.value = '客户演示记录';
    report.dispatchEvent(new Event('input'));
    await click('用于本次提问');
    expect(wang.materials[0]).toMatchObject({ customer: '王女士', provenance: 'user', version: '本会话' });
    await click('粘贴的报告正文');
    const save = [
      ...host.querySelectorAll<HTMLButtonElement>('[aria-label="工作台右栏"] button'),
    ].find((button) => button.textContent?.trim() === '保存到工作台');
    expect(save).toBeDefined();
    save!.click();
    await nextTick();
    expect(desk.shared[1]).toMatchObject({ name: '粘贴的报告正文', customer: '王女士' });
    openSession(desk, general);
    await nextTick();
    await click('选择资料');
    expect(host.textContent).not.toContain('客户示例.txt');
    expect(host.textContent).not.toContain('粘贴的报告正文');
  });

  it('设置中保存工作台名称、热力图和默认工作台', async () => {
    const first = createDesk('research', '研究台');
    securities.defaultDeskId = first.id;
    await nextTick();
    await click('布置当前工作台');
    const dialog = host.querySelector('[role="dialog"]')!;
    const name = dialog.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!;
    name.value = '新的研究台';
    name.dispatchEvent(new Event('input'));
    const heatmap = dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    heatmap.click();
    await click('保存设置');
    expect(first.name).toBe('新的研究台');
    expect(first.heatmap).toBe(false);
    expect(securities.defaultDeskId).toBe(first.id);
  });

  it('取消当前默认设置时选择另一张工作台作为默认', async () => {
    const other = createDesk('advisor', '客户台');
    const current = createDesk('research', '研究台');
    securities.defaultDeskId = current.id;
    await nextTick();
    await click('布置当前工作台');
    const boxes = host.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]');
    boxes[1]!.click();
    await click('保存设置');
    expect(securities.defaultDeskId).toBe(other.id);
  });

  it('返回回访名单时预览当前客户而不切换会话', async () => {
    const desk = createDesk('advisor', '客户台');
    const current = newSession(desk, '李先生');
    await nextTick();
    await click('查看回访名单');
    expect(host.querySelector('.customer-preview')?.textContent).toContain('李先生');
    expect(host.querySelector('.client-previewed')?.textContent).toContain('李先生');
    expect(activeSession()?.id).toBe(current.id);
  });

  it('项目资料展示简要状态并保留完整演示详情', async () => {
    createDesk('banking', '项目台');
    await nextTick();
    const row = [...host.querySelectorAll<HTMLButtonElement>('.project-row')].find((item) => item.textContent?.includes('前十大客户合同'))!;
    expect(row.textContent).toContain('已登记 8 / 10 份');
    row.click();
    await nextTick();
    expect(host.querySelector('.detail')?.textContent).toContain('还缺合同 09 和合同 10');
  });

  it('投行资料目录可打开演示报告和行情并返回原任务', async () => {
    const desk = createDesk('banking', '项目台');
    const current = desk.sessions[0]!;
    current.input = '保留项目核对要求';
    await nextTick();
    await click('查看报告检查样稿');
    expect(host.querySelector('.detail')?.textContent).toContain('研究报告演示样稿');
    await click('返回');
    await click('打开多股行情图表');
    expect(host.querySelector('.market-panel > .section-title')?.textContent).toContain('合成样例');
    expect(current.input).toBe('保留项目核对要求');
    await click('返回项目资料');
    expect(host.querySelector('.project-panel')?.textContent).toContain('前十大客户合同');
    expect(current.input).toBe('保留项目核对要求');
  });

  it('机构销售选用演示研报时保留原型版本日期与来源', async () => {
    const desk = createDesk('sales', '路演台');
    const current = desk.sessions[0]!;
    await nextTick();
    const row = [...host.querySelectorAll<HTMLButtonElement>('.report-row')].find((item) => item.textContent?.includes('先进制造行业周报'))!;
    expect(row.textContent).toContain('v2 · 12/09');
    row.click();
    await nextTick();
    expect(host.querySelector('.detail')?.textContent).toContain('演示资料');
    expect(host.querySelector('.detail')?.textContent).toContain('v2 · 2026-12-09');
    await click('用于本次提问');
    expect(current.materials[0]).toMatchObject({ name: '先进制造行业周报', version: 'v2 · 2026-12-09', provenance: 'demo' });
  });

  it('行情摘要与图表中最新两个收盘价一致', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    expect(host.querySelector('.price')?.textContent).toContain('-0.16%');
    await click('宁德时代');
    expect(host.querySelector('.price')?.textContent).toContain('+0.86%');
    expect(host.querySelector('.heatmap')?.textContent).toContain('-0.16%');
  });

  it('默认行情与原型证券顺序一致并提供招商银行样例', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    expect([...host.querySelectorAll('.stock-tabs button')].map((button) => button.textContent?.trim())).toEqual(['贵州茅台', '宁德时代', '招商银行']);
    expect(host.querySelector('.stock-head')?.textContent).toContain('贵州茅台');
    expect(host.querySelector('.chart-axis')?.textContent).toContain('1542.91');
    expect(host.querySelector('.chart-axis')?.textContent).toContain('1294.63');
    await click('招商银行');
    expect(host.querySelectorAll('[aria-label="演示日K图"] button')).toHaveLength(60);
    expect(host.querySelector('.market-panel > .section-title')?.textContent).toContain('合成样例');
  });

  it('行情图按选择显示 20 日或 60 日演示数据', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    expect(host.querySelectorAll('[aria-label="演示日K图"] button')).toHaveLength(60);
    await click('20D');
    expect(host.querySelectorAll('[aria-label="演示日K图"] button')).toHaveLength(20);
    await click('60D');
    expect(host.querySelectorAll('[aria-label="演示日K图"] button')).toHaveLength(60);
    expect(host.querySelector('.market-panel > .section-title')?.textContent).toContain('合成样例');
  });

  it('演示行情均线按原型对窗口前五日使用可用收盘价', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    const values = quotes['贵州茅台'].slice(-60);
    const min = Math.min(...values.map((value) => value.low));
    const max = Math.max(...values.map((value) => value.high));
    const padding = (max - min) * 0.12 || 1;
    const high = max + padding;
    const span = high - (min - padding);
    const points = host.querySelector('polyline')!.getAttribute('points')!.split(' ').map((value) => value.split(',').map(Number));
    expect(points).toHaveLength(values.length);
    for (const index of [0, 1, 3, 4, 5]) {
      const sample = values.slice(Math.max(0, index - 4), index + 1);
      const average = sample.reduce((sum, value) => sum + value.close, 0) / sample.length;
      expect(points[index]![0]).toBeCloseTo(100 * (index + 0.5) / values.length, 8);
      expect(points[index]![1]).toBeCloseTo(100 * (high - average) / span, 8);
    }
  });

  it('行情初始只预览最新交易日，明确选点后才显示参考线', async () => {
    const desk = createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    const chart = host.querySelector('[aria-label="演示日K图"]')!;
    expect(chart.querySelector('.selected-close-line')).toBeNull();
    expect(desk.sessions[0]!.materials).toHaveLength(0);
    const first = chart.querySelector<HTMLButtonElement>('button')!;
    first.click();
    await nextTick();
    expect(chart.querySelector('.selected-close-line')).not.toBeNull();
    expect(host.querySelector('.chart-caption')?.textContent).toContain('收');
    expect(desk.sessions[0]!.materials).toHaveLength(0);
    await click('宁德时代');
    expect(host.querySelector('.chart .selected-close-line')).toBeNull();
    expect(desk.sessions[0]!.materials).toHaveLength(0);
  });

  it('选中交易日在行情图和成交量图中同步标记', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情')!.click();
    await nextTick();
    const chart = host.querySelector('[aria-label="演示日K图"]')!;
    const first = chart.querySelector<HTMLButtonElement>('button')!;
    const label = first.getAttribute('aria-label');
    first.click();
    await nextTick();
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(first.querySelector('.selected-close-dot')).not.toBeNull();
    expect(chart.querySelector('.selected-close-line')).not.toBeNull();
    expect(host.querySelector(`[aria-label="示例成交量"] button[aria-label="${label}"]`)?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.point')?.textContent).toContain(label?.replace('查看 ', '').replace(' 行情', ''));
  });

  it('行业情报逐家打开对应行情，保留公告位置且不自动选材', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    const codes = ['002594.SZ', '300750.SZ', '300014.SZ', '002074.SZ', '300207.SZ', '002460.SZ', '002466.SZ', '603799.SH', '002812.SZ', '300568.SZ'];
    for (const [index, code] of codes.entries()) {
      const item = host.querySelectorAll<HTMLButtonElement>('.industry-card')[index]!;
      const panel = host.querySelector<HTMLElement>('.panel-body')!;
      panel.scrollTop = 180;
      item.click();
      await nextTick();
      const title = host.querySelector('.source-modal h2')!.textContent;
      await click('查看该证券行情');
      expect(host.querySelector('.stock-head small')?.textContent).toContain(code);
      expect(host.querySelector('.stock-tabs .chosen')?.textContent).toBe(host.querySelector('.stock-head h2')?.textContent);
      expect(panel.scrollTop).toBe(0);
      await click('返回公告');
      expect(host.querySelector('.source-modal h2')?.textContent).toBe(title);
      host.querySelector<HTMLButtonElement>('.source-modal [aria-label="返回"]')!.click();
      await nextTick();
      expect(panel.scrollTop).toBe(180);
      expect(activeSession()?.materials).toHaveLength(0);
    }
  });

  it('关注列表有摘要但缺少日K样例时说明两者范围', async () => {
    createDesk('research', '分析师台');
    await nextTick();
    const market = [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行情');
    expect(market).toBeDefined();
    market!.click();
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === '行业情报')!.click();
    await nextTick();
    await click('比亚迪 经营数据更新');
    await click('查看该证券行情');
    expect(host.textContent).toContain('暂无该证券行情（日 K 样例）');
    expect(host.textContent).toContain('关注组涨跌为独立演示摘要');
    await click('宁德时代');
    expect(host.querySelector('[aria-label="演示日K图"]')).not.toBeNull();
    expect(host.textContent).not.toContain('暂无该证券行情（日 K 样例）');
  });

  it('从共享公告查看行情后返回原公告版本和原右栏', async () => {
    createDesk('research', '分析师台');
    const desk = securities.desks[0]!;
    const current = desk.sessions[0]!;
    current.tab = 'artifacts';
    desk.shared.push({
      id: 'notice-v2',
      provenance: 'demo',
      name: '乙公司公告',
      version: 'v2',
      kind: '公告',
      security: '乙公司',
      content: '乙公司 v2 公告正文',
    });
    await nextTick();
    await click('选择资料');
    await click('乙公司公告');
    expect(host.textContent).toContain('乙公司 v2 公告正文');
    await click('查看该证券行情');
    expect(host.textContent).toContain('暂无该证券行情');
    await click('返回公告');
    expect(host.textContent).toContain('乙公司 v2 公告正文');
    expect(host.textContent).toContain('公告 · 演示资料 · v2');
    await click('返回简报');
    expect(current.tab).toBe('artifacts');
  });

  it('查看已选共享稿件时显示选中的版本而非当前草稿', async () => {
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.draft = '当前草稿';
    current.materials.push({
      id: 'shared-v1',
      artifactId: 'shared',
      name: '共享报告',
      version: 'v1',
      kind: '稿件',
      content: '共享报告的旧版本',
    });
    await nextTick();
    await click('共享报告');
    const panel = host.querySelector('[aria-label="工作台右栏"]')!;
    expect(panel.textContent).toContain('共享报告的旧版本');
    expect(current.draft).toBe('当前草稿');
  });

  it('工作台设置仅修改当前工作台并写入本地状态', async () => {
    createDesk('research', '新能源');
    const first = securities.desks[0]!;
    createDesk('research', '银行');
    const second = securities.desks[1]!;
    openSession(first, first.sessions[0]!);
    await nextTick();
    await click('布置当前工作台');
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const name = dialog.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!;
    name.value = '新能源跟踪';
    name.dispatchEvent(new Event('input'));
    const heatmap = dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    heatmap.click();
    await click('保存');
    expect(first.name).toBe('新能源跟踪');
    expect(first.heatmap).toBe(false);
    expect(second.name).toBe('银行');
    expect(second.heatmap).toBe(true);
    await nextTick();
    const stored = JSON.parse(localStorage.getItem('kimi-securities-workbench-demo-v1')!);
    expect(stored.desks[0]).toMatchObject({ name: '新能源跟踪', heatmap: false });
    expect(stored.desks[1]).toMatchObject({ name: '银行', heatmap: true });
  });

  it('段落引用保留稿名、输入焦点并在切换稿件后返回原选区', async () => {
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.drafts = [
      { id: 'a', name: '晨会甲稿', content: '第一段\n第二段原文', created: 1 },
      { id: 'b', name: '晨会乙稿', content: '另一篇内容', created: 2 },
    ];
    current.activeDraftId = 'a';
    current.draft = current.drafts[0]!.content;
    current.tab = 'artifacts';
    current.input = '请按要求处理';
    await nextTick();
    const editor = await editArtifact();
    editor.setSelectionRange(4, 9);
    editor.dispatchEvent(new Event('select'));
    await nextTick();
    await click('用于本次提问');
    const input = host.querySelector<HTMLTextAreaElement>('[aria-label="输入问题"]')!;
    expect(current.materials[0]).toMatchObject({
      name: '晨会甲稿',
      quotedDraftId: 'a',
      version: '所选段落',
    });
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
    await click('打开工作台');
    await click('返回列表');
    await click('晨会乙稿');
    expect(current.activeDraftId).toBe('b');
    const quote = host.querySelector<HTMLButtonElement>('.chip button')!;
    quote.click();
    await nextTick();
    const restored = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
    expect(current.activeDraftId).toBe('a');
    expect(restored.value).toBe('第一段\n第二段原文');
    expect([restored.selectionStart, restored.selectionEnd]).toEqual([4, 9]);
  });

  it('切换其他稿件后采用建议会回到来源稿件', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.drafts = [
      { id: 'a', name: '甲稿', content: '第一段\n第二段原文', created: 1 },
      { id: 'b', name: '乙稿', content: '另一篇内容', created: 2 },
    ];
    current.activeDraftId = 'a';
    current.draft = current.drafts[0]!.content;
    current.tab = 'artifacts';
    await nextTick();
    const editor = await editArtifact();
    editor.setSelectionRange(4, 9);
    editor.dispatchEvent(new Event('select'));
    await nextTick();
    await click('用于本次提问');
    current.input = '请改写这段';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('打开工作台');
    await click('返回列表');
    await click('乙稿');
    await click('采用这段');
    expect(current.activeDraftId).toBe('a');
    expect(current.draft).toContain('【演示改写】第二段原文');
    expect(current.drafts.find((item) => item.id === 'b')!.content).toBe('另一篇内容');
    await click('返回列表');
    await click('乙稿');
    expect(host.textContent).not.toContain('撤销采用');
    await click('返回列表');
    const sourceDraft = [...host.querySelectorAll<HTMLButtonElement>('.list-card')].find((button) =>
      button.textContent?.includes('甲稿')
    );
    expect(sourceDraft).toBeDefined();
    sourceDraft!.click();
    await nextTick();
    await click('撤销采用');
    expect(current.draft).toBe('第一段\n第二段原文');
    expect(current.drafts.find((item) => item.id === 'b')!.content).toBe('另一篇内容');
  });

  it('选中稿件段落后可采用演示建议并撤销', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.draft = '第一段内容\n第二段原文';
    current.tab = 'artifacts';
    await nextTick();
    const editor = await editArtifact();
    editor.setSelectionRange(6, 11);
    editor.dispatchEvent(new Event('select'));
    await nextTick();
    await click('用于本次提问');
    expect(current.materials[0]!.content).toBe('第二段原文');
    const input = host.querySelector<HTMLTextAreaElement>('[aria-label="输入问题"]')!;
    input.value = '请改写这段';
    input.dispatchEvent(new Event('input'));
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('采用这段');
    expect(current.draft).toBe('第一段内容\n【演示改写】第二段原文');
    await click('打开工作台');
    await click('撤销采用');
    expect(current.draft).toBe('第一段内容\n第二段原文');
  });

  it('同段被修改且存在重复段落时提示，替换后可撤销到人工稿', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.draft = '相同内容\n相同内容\n末段';
    current.tab = 'artifacts';
    await nextTick();
    let editor = await editArtifact();
    editor.setSelectionRange(5, 9);
    editor.dispatchEvent(new Event('select'));
    await nextTick();
    await click('用于本次提问');
    current.input = '请改写这段';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('打开工作台');
    editor = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
    editor.value = '相同内容\n人工修改\n末段';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    await click('采用这段');
    expect(host.textContent).toContain('这段文字已修改');
    expect(current.draft).toBe('相同内容\n人工修改\n末段');
    await click('保留我的修改');
    expect(current.draft).toBe('相同内容\n人工修改\n末段');
    await click('采用这段');
    await click('用建议替换当前段');
    expect(current.draft).toBe('相同内容\n【演示改写】相同内容\n末段');
    await click('撤销采用');
    expect(current.draft).toBe('相同内容\n人工修改\n末段');
  });

  it('仅修改其他段时直接采用建议并保留其他段修改', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.draft = '第一段\n待改段\n第三段';
    current.tab = 'artifacts';
    await nextTick();
    let editor = await editArtifact();
    editor.setSelectionRange(4, 7);
    editor.dispatchEvent(new Event('select'));
    await nextTick();
    await click('用于本次提问');
    current.input = '请改写这段';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('打开工作台');
    editor = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
    editor.value = '第一段\n待改段\n人工修改的第三段';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    await click('采用这段');
    expect(host.textContent).not.toContain('这段文字已修改');
    expect(current.draft).toBe('第一段\n【演示改写】待改段\n人工修改的第三段');
  });

  it('生成演示期间发送默认作为当前任务的补充', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '原任务';
    await nextTick();
    await click('发送');
    current.input = '补充信息';
    await nextTick();
    await click('补充当前任务');
    expect(current.messages.at(-1)!.text).toBe('补充：补充信息');
    expect(current.queue).toHaveLength(0);
    expect(current.status).toBe('loading');
  });

  it('可搜索其他技能，多选移除后原任务补充保留技能', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '先核对再摘要';
    current.attachments.push('演示附件.txt');
    await nextTick();
    await click('选技能');
    expect(host.textContent).toContain('本岗位常用');
    expect(host.textContent).toContain('其他可用演示技能');
    const search = host.querySelector<HTMLInputElement>('input[placeholder="搜索技能"]')!;
    search.value = '事实核对';
    search.dispatchEvent(new Event('input'));
    await nextTick();
    await click('事实核对');
    await click('选技能');
    await click('资料摘要');
    expect(current.skills).toEqual(['事实核对', '资料摘要']);
    expect(current.input).toBe('先核对再摘要');
    expect(current.attachments).toEqual(['演示附件.txt']);
    await click('资料摘要 ×');
    expect(current.skills).toEqual(['事实核对']);
    await click('选技能');
    await click('资料摘要');
    await click('发送');
    expect(current.messages[0]!.skills).toEqual(['事实核对', '资料摘要']);
    expect(current.skills).toEqual([]);
    current.input = '补充一个要求';
    await nextTick();
    await click('补充当前任务');
    expect(current.messages[1]!.skills).toEqual(['事实核对', '资料摘要']);
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.skills).toEqual([]);
  });

  it('等待补充和失败重试沿用原任务技能', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '演示提问';
    current.skills = ['资料摘要'];
    current.demoMode = 'question';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('继续使用已选资料');
    expect(current.messages[2]!.skills).toEqual(['资料摘要']);
    current.input = '演示失败';
    current.skills = ['事实核对'];
    current.demoMode = 'failure';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    await click('重试演示');
    expect(current.messages.at(-1)!.skills).toEqual(['事实核对']);
  });

  it('停止演示后暂停队列并按入队资料继续', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '第一项任务';
    await nextTick();
    await click('发送');
    current.input = '排队任务';
    current.materials.push({
      id: 'v1',
      name: '公告',
      version: 'v1',
      kind: '公告',
      content: '版本一',
    });
    await nextTick();
    await click('加入队列');
    expect(current.queue[0]!.materials[0]!.version).toBe('v1');
    await click('停止生成');
    expect(current.queuePaused).toBe(true);
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.queue).toHaveLength(1);
    await click('继续队列');
    expect(current.messages.at(-1)!.materials[0]!.version).toBe('v1');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.queue).toHaveLength(0);
    expect(current.status).toBe('idle');
  });

  it('撤回排队问题保留入队资料，输入框有内容时不覆盖', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '当前任务';
    await nextTick();
    await click('发送');
    current.input = '待重发的问题';
    current.materials.push({ id: 'notice', name: '公告', version: 'v1', kind: '公告', content: '正文' });
    current.skills.push('事实核对');
    await nextTick();
    await click('加入队列');
    await click('停止生成');
    current.input = '正在写的其他问题';
    await nextTick();
    await click('撤回');
    expect(current.input).toBe('正在写的其他问题');
    expect(current.queue).toHaveLength(1);
    expect(current.error).toContain('输入框已有内容');
    current.input = '';
    await nextTick();
    await click('撤回');
    expect(current.queue).toHaveLength(0);
    expect(current.input).toBe('待重发的问题');
    expect(current.materials[0]!.version).toBe('v1');
    expect(current.skills).toEqual(['事实核对']);
    expect(current.error).toBeUndefined();
  });

  it('停止 A 的队列不影响 B 的演示任务', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const desk = securities.desks[0]!;
    const a = desk.sessions[0]!;
    a.input = '会话 A 的任务';
    await nextTick();
    await click('发送');
    const b = newSession(desk);
    b.input = '会话 B 的任务';
    await nextTick();
    await click('发送');
    expect(a.status).toBe('loading');
    expect(b.status).toBe('loading');
    openSession(desk, a);
    a.input = 'A 的排队任务';
    a.materials.push({
      id: 'v1',
      name: '演示资料',
      version: 'v1',
      kind: '公告',
      content: '旧版本',
    });
    await nextTick();
    await click('加入队列');
    await click('停止生成');
    expect(a.queuePaused).toBe(true);
    expect(a.queue[0]!.materials[0]!.version).toBe('v1');
    expect(b.status).toBe('loading');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(b.status).toBe('idle');
    expect(b.messages.some((message) => message.role === 'assistant')).toBe(true);
    expect(a.queue).toHaveLength(1);
    expect(securities.sessionId).toBe(a.id);
    await click('继续队列');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(a.queue).toHaveLength(0);
    expect(a.messages.at(-2)!.materials[0]!.version).toBe('v1');
  });

  it('演示稿件保留本次实际列出的出处版本并随共享稿传递', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const desk = securities.desks[0]!;
    const a = desk.sessions[0]!;
    a.input = '准备晨会简报';
    a.materials.push(
      {
        id: 'notice-b',
        name: '乙公司公告',
        version: 'v2',
        kind: '公告',
        content: '乙公司公告 v2 正文',
      },
      {
        id: 'quote',
        name: '乙公司行情',
        version: '示例 v1',
        kind: '行情',
        content: '示例行情记录',
      },
      { id: 'extra', name: '未引用资料', version: 'v1', kind: '文件', content: '其他材料' }
    );
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(a.messages.at(-1)!.materials.map((item) => item.name)).toEqual([
      '乙公司公告',
      '乙公司行情',
    ]);
    expect(a.drafts[0]!.sources?.map((item) => item.version)).toEqual(['v2', '示例 v1']);
    expect(host.textContent).toContain('查看出处：乙公司公告');
    expect(host.textContent).not.toContain('查看出处：未引用资料');
    a.draft += '\n人工编辑尚未共享';
    await nextTick();
    await click('查看出处：乙公司公告');
    expect(host.textContent).toContain('乙公司公告 v2 正文');
    await click('返回简报');
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!.value).toContain(
      '人工编辑尚未共享'
    );
    await click('保存到工作台');
    expect(desk.shared[0]!.sources?.[0]).toMatchObject({ name: '乙公司公告', version: 'v2' });
    const b = newSession(desk);
    b.tab = 'artifacts';
    await nextTick();
    const shared = [...host.querySelectorAll<HTMLButtonElement>('.list-card')].find((button) =>
      button.textContent?.includes('晨会简报')
    );
    expect(shared).toBeDefined();
    shared!.click();
    await nextTick();
    await click('编辑为本会话草稿');
    expect(b.drafts[0]!.sources?.[0]).toMatchObject({ name: '乙公司公告', version: 'v2' });
  });

  it('本会话草稿标明最近保存到工作台的版本和时间', async () => {
    const desk = createDesk('research', '分析师台');
    const current = desk.sessions[0]!;
    current.tab = 'artifacts';
    current.drafts.push({ id: 'draft-time', name: '晨会简报', content: '原稿', created: 1 });
    current.activeDraftId = 'draft-time';
    current.draft = '原稿';
    await nextTick();
    await click('保存到工作台');
    const savedVersion = desk.shared[0]!.version;
    await click('返回列表');
    const localCard = host.querySelector<HTMLButtonElement>('.artifact-panel .list-card')!;
    expect(localCard.textContent).toContain(`最近保存 ${savedVersion}`);
    current.draft = '后续未共享的修改';
    await nextTick();
    expect(localCard.textContent).toContain(`最近保存 ${savedVersion}`);
    expect(desk.shared[0]!.content).toBe('原稿');
  });

  it('重新生成时保留人工修改并新建可打开的演示稿件', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '生成初稿';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    const editor = await editArtifact();
    editor.value = '人工修订的原稿';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    current.input = '重新生成';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts).toHaveLength(2);
    expect(current.draft).toBe('人工修订的原稿');
    expect(current.drafts[0]!.content).toBe('人工修订的原稿');
    const cards = host.querySelectorAll<HTMLButtonElement>('.artifact-card');
    cards[1]!.click();
    await nextTick();
    expect(current.activeDraftId).toBe(current.drafts[1]!.id);
    expect(current.draft).toContain('演示稿件');
  });

  it('打开旧稿时提示共享新版，查看后保留当前修改并可另存', async () => {
    const desk = createDesk('research', '研究工作台');
    const current = desk.sessions[0]!;
    current.tab = 'artifacts';
    current.draft = '甲会话未共享修改';
    current.activeDraftId = 'draft-a';
    current.draftOrigin = 'shared-a';
    current.draftBase = 1;
    current.drafts = [{ id: 'draft-a', name: '晨会稿', content: current.draft, created: 1, draftOrigin: 'shared-a', draftBase: 1 }];
    desk.shared = [
      { id: 'v1', artifactId: 'shared-a', revision: 1, name: '晨会稿', version: 'v1', kind: '稿件', content: '原稿' },
      { id: 'v2', artifactId: 'shared-a', revision: 2, name: '晨会稿', version: 'v2', kind: '稿件', content: '乙会话新版' },
    ];
    await nextTick();
    expect(host.querySelector('.draft-update')?.textContent).toContain('工作台已有新版');
    const editor = await editArtifact();
    editor.focus(); editor.setSelectionRange(3, 3);
    await click('查看新版');
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('乙会话新版');
    await click('返回简报');
    expect(editor.value).toBe('甲会话未共享修改');
    expect(editor.selectionStart).toBe(3);
    await click('另存一份');
    expect(desk.shared.at(-1)?.content).toBe('甲会话未共享修改');
    expect(desk.shared.find((item) => item.id === 'v2')?.content).toBe('乙会话新版');
  });

  it('共享稿修改后提示旧版本冲突并保留原会话草稿', async () => {
    await click('证券分析师');
    await click('确认创建并进入对话');
    const desk = securities.desks[0]!;
    const first = desk.sessions[0]!;
    first.draft = '第一版原稿';
    first.tab = 'artifacts';
    await nextTick();
    await click('保存到工作台');
    expect(desk.shared[0]!.revision).toBe(1);
    const second = newSession(desk);
    second.tab = 'shared';
    await nextTick();
    host.querySelector<HTMLButtonElement>('.list-card')!.click();
    await nextTick();
    await click('编辑为本会话草稿');
    second.draft = '第二版修改';
    await nextTick();
    await click('保存到工作台');
    expect(desk.shared.at(-1)!.revision).toBe(2);
    openSession(desk, first);
    first.draft = '第一会话自己的修改';
    await nextTick();
    await click('保存到工作台');
    expect(host.textContent).toContain('工作台已有新版');
    expect(first.draft).toBe('第一会话自己的修改');
    expect(desk.shared).toHaveLength(2);
  });

  it('查看生成对话后返回原来的稿件和编辑位置', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '生成一份简报';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    const editor = await editArtifact();
    editor.value = '尚未共享的人工修改';
    editor.dispatchEvent(new Event('input'));
    editor.setSelectionRange(4, 4);
    await nextTick();
    const draftId = current.activeDraftId;
    await click('查看生成对话');
    await nextTick();
    await click('返回稿件');
    await nextTick();
    const restored = host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')!;
    expect(current.activeDraftId).toBe(draftId);
    expect(restored.value).toBe('尚未共享的人工修改');
    expect(restored.selectionStart).toBe(4);
    expect(document.activeElement).toBe(restored);
  });

  it('多稿件任务未指定主稿时保留选择入口', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '生成报告核查清单和晨会简报';
    current.materials.push({
      id: 'report',
      name: '演示报告',
      version: 'v1',
      kind: '文件',
      content: '报告正文',
    });
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts.map((item) => item.name)).toEqual(['报告核查清单', '晨会简报']);
    expect(current.activeDraftId).toBeUndefined();
    expect(host.querySelectorAll('.artifact-card')).toHaveLength(2);
    expect(current.tab).toBe('industry');
  });

  it('搜索无匹配稿件时不误报草稿不存在，清空后恢复编辑内容', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '准备晨会简报';
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts).toHaveLength(1);
    const editor = await editArtifact();
    editor.value = '尚未保存的演示文字';
    editor.dispatchEvent(new Event('input'));
    await click('返回列表');
    expect(host.querySelector('[aria-label="编辑产物"]')).toBeNull();
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索稿件"]')!;
    search.value = '不存在的稿名';
    search.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.textContent).toContain('没有匹配的本会话草稿');
    expect(host.textContent).toContain('没有匹配的共享稿件');
    expect(host.textContent).not.toContain('本会话还没有稿件');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    await nextTick();
    host.querySelector<HTMLButtonElement>('.artifact-panel .list-card')!.click();
    await nextTick();
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')?.value).toBe(
      '尚未保存的演示文字'
    );
  });

  it('缺少报告时保留核对请求，选入报告后手动发送生成检查清单', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '请核对报告中的数字和出处';
    await nextTick();
    await click('发送');
    expect(current.messages).toHaveLength(0);
    expect(current.input).toBe('请核对报告中的数字和出处');
    expect(host.textContent).toContain('请选择要检查的报告');
    await click('选择资料');
    await click('新能源行业研究报告样稿');
    await click('用于本次提问');
    expect(current.messages).toHaveLength(0);
    expect(current.input).toBe('请核对报告中的数字和出处');
    expect(current.status).toBe('idle');
    expect(host.textContent).not.toContain('请选择要检查的报告');
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts.map((draft) => draft.name)).toEqual(['报告核查清单']);
    expect(current.drafts[0]!.content).toContain('待补证');
  });

  it('添加演示附件后保留问题与选材，并明确未读取文件内容', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '请检查报告中的数字';
    current.materials.push({ id: 'notice', name: '演示公告', version: 'v1', kind: '公告', content: '公告正文' });
    await nextTick();
    await click('发送');
    expect(current.error).toContain('请选择要检查的报告');
    const fileInput = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(fileInput, 'files', { value: [new File(['报告正文'], '演示报告.txt')] });
    fileInput.dispatchEvent(new Event('change'));
    await nextTick();
    expect(current.input).toBe('请检查报告中的数字');
    expect(current.materials[0]!.name).toBe('演示公告');
    expect(current.messages).toHaveLength(0);
    expect(current.error).toBeUndefined();
    expect(host.textContent).toContain('仅记录文件名，未读取内容');
    await click('发送');
    expect(current.messages[0]!.attachments).toEqual(['演示报告.txt']);
    expect(current.messages[0]!.materials[0]!.name).toBe('演示公告');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts[0]!.name).toBe('报告核查清单');
  });

  it('生成中排队检查报告时缺报告保留输入且不中断当前任务', async () => {
    vi.useFakeTimers();
    createDesk('research', '分析师台');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '当前演示任务';
    await nextTick();
    await click('发送');
    current.input = '请检查报告中的数字';
    await nextTick();
    await click('加入队列');
    expect(current.status).toBe('loading');
    expect(current.input).toBe('请检查报告中的数字');
    expect(current.queue).toHaveLength(0);
    expect(host.textContent).toContain('请选择要检查的报告');
    await click('选择资料');
    await click('新能源行业研究报告样稿');
    await click('用于本次提问');
    expect(current.status).toBe('loading');
    expect(host.textContent).not.toContain('请选择要检查的报告');
    await click('加入队列');
    expect(current.queue[0]!.text).toBe('请检查报告中的数字');
    expect(current.queue[0]!.materials[0]!.kind).toBe('文件');
  });

  it('部分失败时可带清单和原资料回输入框', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '检查报告并写简报';
    current.demoMode = 'partial';
    current.materials.push({
      id: 'notice',
      name: '公告',
      version: 'v1',
      kind: '公告',
      content: '示例',
    });
    current.materials.push({
      id: 'report',
      name: '演示报告',
      version: 'v1',
      kind: '文件',
      content: '报告正文',
    });
    await nextTick();
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.status).toBe('failed');
    expect(current.drafts.map((item) => item.name)).toEqual(['报告核查清单']);
    await click('报告核查清单');
    await click('返回列表');
    expect(host.querySelector('[aria-label="编辑产物"]')).toBeNull();
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜索稿件"]')!;
    search.value = '报告核查';
    search.dispatchEvent(new Event('input'));
    await nextTick();
    host.querySelector<HTMLButtonElement>('.artifact-panel .list-card')!.click();
    await nextTick();
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="编辑产物"]')?.value).toContain(
      '报告核查清单'
    );
    await click('保存到工作台');
    expect(securities.desks[0]!.shared.at(-1)!.name).toBe('报告核查清单');
    await click('用这份清单继续写简报');
    expect(current.input).toContain('继续撰写简报');
    expect(current.materials.map((item) => item.name)).toEqual([
      '报告核查清单',
      '公告',
      '演示报告',
    ]);
    expect(current.materials[1]!.version).toBe('v1');
    expect(current.materials[2]!.version).toBe('v1');
    await click('发送');
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.drafts.map((item) => item.name)).toEqual(['报告核查清单', '晨会简报']);
    expect(current.messages.at(-1)!.artifacts?.map((item) => item.name)).toEqual(['晨会简报']);
  });

  it('任务等待回答时保留其他会话的编辑', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const desk = securities.desks[0]!;
    const first = desk.sessions[0]!;
    first.input = '需要选择的任务';
    first.demoMode = 'question';
    await nextTick();
    await click('发送');
    const second = newSession(desk);
    second.input = '其他会话草稿';
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(first.status).toBe('waiting');
    expect(second.input).toBe('其他会话草稿');
    openSession(desk, first);
    await nextTick();
    await click('继续使用已选资料');
    expect(first.status).toBe('idle');
    expect(second.input).toBe('其他会话草稿');
  });

  it('演示失败后保留后续输入并可按原资料重试', async () => {
    vi.useFakeTimers();
    await click('证券分析师');
    await click('确认创建并进入对话');
    const current = securities.desks[0]!.sessions[0]!;
    current.input = '第一条问题';
    current.demoMode = 'failure';
    current.materials.push({ id: 'a', name: '公告', version: 'v1', kind: '公告', content: '示例' });
    await nextTick();
    await click('发送');
    current.input = '之后写的要求';
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(current.status).toBe('failed');
    expect(current.input).toBe('之后写的要求');
    await click('重试演示');
    expect(current.input).toBe('之后写的要求');
    expect(current.messages.at(-1)!.materials[0]!.version).toBe('v1');
    expect(current.status).toBe('loading');
  });

  it('不同工作台的同名客户分组独立展开', async () => {
    createDesk('advisor', '第一张台');
    const first = securities.desks[0]!;
    const firstCustomer = newSession(first, '王女士');
    createDesk('advisor', '第二张台');
    const second = securities.desks[1]!;
    const secondCustomer = newSession(second, '王女士');
    const navHost = document.createElement('div');
    host.append(navHost);
    const navApp = createApp(WorkbenchNav).use(createKimiI18n({ locale: 'zh' }));
    navApp.mount(navHost);
    await nextTick();
    const toggles = [...navHost.querySelectorAll<HTMLButtonElement>('.customer-toggle')];
    expect(toggles.map((button) => button.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    openSession(first, firstCustomer);
    await nextTick();
    expect(toggles.map((button) => button.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    openSession(second, secondCustomer);
    await nextTick();
    expect(toggles.map((button) => button.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    navApp.unmount();
  });

  it('投顾通用会话固定在顶部，切换客户会话只改变选中项不重排', async () => {
    createDesk('advisor', '客户服务');
    const desk = securities.desks[0]!;
    const general = desk.sessions[0]!;
    const other = newSession(desk);
    const wangOld = newSession(desk, '王女士');
    const wangNew = newSession(desk, '王女士');
    const li = newSession(desk, '李先生');
    general.updated = 1;
    other.updated = 2;
    wangOld.updated = 3;
    wangNew.updated = 4;
    li.updated = 5;
    openSession(desk, wangOld);
    wangOld.updated = 6;
    const navHost = document.createElement('div');
    host.append(navHost);
    const navApp = createApp(WorkbenchNav, { desktop: true }).use(createKimiI18n({ locale: 'zh' }));
    navApp.mount(navHost);
    await nextTick();
    expect(navHost.querySelector('.desk-line.active')).toBeNull();
    expect(navHost.querySelector('[aria-label="新建工作台"]')).toBeNull();
    expect(navHost.querySelector('.sidebar-session-time')?.textContent).toBeTruthy();
    expect(general.name).toBe('通用会话');
    expect(other.name).toBe('新对话');
    const generalRows = [
      ...navHost.querySelectorAll<HTMLElement>('.desk > .desk-sessions > .session-line .session'),
    ];
    expect(generalRows.map((row) => row.textContent?.trim())).toEqual(['通用会话', '新对话']);
    const groups = [...navHost.querySelectorAll<HTMLElement>('.customer')];
    const wangGroup = groups.find((group) => group.textContent?.includes('王女士'))!;
    const liGroup = groups.find((group) => group.textContent?.includes('李先生'))!;
    const wangRows = [...wangGroup.querySelectorAll<HTMLElement>('.customer-session')];
    expect(wangRows).toHaveLength(2);
    expect(wangRows.every((row) => row.style.display !== 'none')).toBe(true);
    expect(liGroup.querySelector<HTMLElement>('.customer-session')!.style.display).toBe('none');
    expect(wangRows[1]!.classList.contains('selected')).toBe(true);
    wangRows[0]!.querySelector<HTMLButtonElement>('button.session')!.click();
    await nextTick();
    expect(securities.sessionId).toBe(wangNew.id);
    expect(wangGroup.querySelector('.customer-session')).toBe(wangRows[0]);
    expect(wangRows[0]!.classList.contains('selected')).toBe(true);
    wangGroup.querySelector<HTMLButtonElement>('[aria-label="为王女士新建会话"]')!.click();
    await nextTick();
    expect(desk.sessions[0]!.customer).toBe('王女士');
    expect(desk.sessions[0]!.id).not.toBe(wangOld.id);
    navApp.unmount();
  });

  it('桌面工作台名称超出可用宽度时才滚动', () => {
    createDesk('research', '证券分析师行业研究工作台');
    const nav = document.createElement('div');
    host.append(nav);
    const navApp = createApp(WorkbenchNav, { desktop: true }).use(createKimiI18n({ locale: 'zh' }));
    navApp.mount(nav);
    try {
      const button = nav.querySelector('.desk-name')!;
      const title = button.querySelector<HTMLElement>('.sidebar-session-title')!;
      const text = title.querySelector<HTMLElement>('.sidebar-session-title-inner')!;
      Object.defineProperty(text, 'scrollWidth', { value: 180 });
      const width = vi.spyOn(title, 'clientWidth', 'get').mockReturnValue(100);
      button.dispatchEvent(new MouseEvent('mouseenter'));
      expect(title.classList.contains('scrollable')).toBe(true);
      expect(title.style.getPropertyValue('--sb-scroll-d')).toBe('-88px');
      width.mockReturnValue(180);
      button.dispatchEvent(new MouseEvent('mouseenter'));
      expect(title.classList.contains('scrollable')).toBe(false);
    } finally {
      navApp.unmount();
    }
  });

  it('工作台重命名位于归档左侧，并校验同名', async () => {
    createDesk('research', '行业研究');
    createDesk('advisor', '客户服务');
    const nav = document.createElement('div');
    host.append(nav);
    const navApp = createApp(WorkbenchNav, { desktop: true }).use(createKimiI18n({ locale: 'zh' }));
    navApp.mount(nav);
    try {
      const rename = nav.querySelector<HTMLButtonElement>('[aria-label="重命名行业研究"]')!;
      expect(rename.nextElementSibling?.getAttribute('aria-label')).toBe('归档行业研究');
      expect(nav.querySelector('[aria-label="在行业研究新建会话"]')).toBeNull();
      rename.click();
      await nextTick();
      const dialog = document.querySelector('[aria-label="工作台名称"]')!.closest('[role="dialog"]')!;
      const input = dialog.querySelector<HTMLInputElement>('input')!;
      const save = [...dialog.querySelectorAll('button')].find(button => button.textContent?.trim() === '保存')!;
      input.value = '客户服务';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await nextTick();
      expect(save.disabled).toBe(true);
      input.value = '行业观察';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await nextTick();
      save.click();
      await nextTick();
      expect(nav.querySelector('[aria-label="重命名行业观察"]')).not.toBeNull();
    } finally {
      navApp.unmount();
    }
  });

  it('确认归档工作台，并隐藏首页的归档入口', async () => {
    createDesk('research', '行业研究');
    const desk = securities.desks[0]!;
    const session = desk.sessions[0]!;
    session.draft = '待编辑的稿件';
    const nav = document.createElement('div');
    host.append(nav);
    const navApp = createApp(WorkbenchNav, { desktop: true }).use(createKimiI18n({ locale: 'zh' }));
    const { current, settle, runAction } = useConfirmDialog();
    navApp.mount(nav);
    try {
      const archive = nav.querySelector<HTMLButtonElement>('[aria-label="归档行业研究"]')!;
      archive.click();
      expect(current.value?.message).toContain('行业研究');
      settle(false);
      await nextTick();
      expect(nav.querySelector('.desk')).not.toBeNull();

      archive.click();
      await runAction();
      await nextTick();
      expect(nav.querySelector('.desk')).toBeNull();
      expect(securities.sessionId).toBe('');

      expect(nav.textContent).not.toContain('已归档的工作台');
      setWorkbenchArchived(desk, false);
      await nextTick();
      expect(nav.querySelector('.desk')).not.toBeNull();
      expect(desk.sessions[0]?.draft).toBe('待编辑的稿件');
    } finally {
      settle(false);
      navApp.unmount();
    }
  });

  it('归档及恢复保留私稿和共享资料', async () => {
    createDesk('advisor', '客户服务');
    const desk = securities.desks[0]!;
    const archived = desk.sessions[0]!;
    archived.draft = '私有演示稿';
    archived.messages.push({ id: 'm', role: 'user', text: '历史消息', materials: [] });
    desk.shared.push({
      id: 's',
      name: '已共享稿',
      version: 'v1',
      kind: '稿件',
      content: '共享内容',
    });
    const other = newSession(desk);
    const navHost = document.createElement('div');
    host.append(navHost);
    const navApp = createApp(WorkbenchNav).use(createKimiI18n({ locale: 'zh' }));
    navApp.mount(navHost);
    await nextTick();
    const firstRow = [...navHost.querySelectorAll<HTMLElement>('.session-line')].find((row) =>
      row.textContent?.includes('通用会话')
    )!;
    firstRow.querySelector<HTMLButtonElement>('[aria-label="归档会话"]')!.click();
    await nextTick();
    expect(archived.archived).toBe(true);
    expect(navHost.textContent).not.toContain('通用会话');
    expect(securities.sessionId).toBe(other.id);
    expect(desk.shared[0]!.content).toBe('共享内容');
    const archiveButton = [...navHost.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.includes('已归档的会话')
    )!;
    archiveButton.click();
    await nextTick();
    navHost.querySelector<HTMLButtonElement>('[aria-label="恢复会话"]')!.click();
    await nextTick();
    expect(archived.archived).toBe(false);
    expect(archived.draft).toBe('私有演示稿');
    expect(archived.messages[0]!.text).toBe('历史消息');
    expect(desk.shared[0]!.content).toBe('共享内容');
    navApp.unmount();
  });

  it('投顾从名单切换客户并保留通用会话草稿', async () => {
    await click('投资顾问');
    await click('确认创建并进入对话');
    const input = host.querySelector<HTMLTextAreaElement>('[aria-label="输入问题"]')!;
    input.value = '通用草稿';
    input.dispatchEvent(new Event('input'));
    await click('王女士');
    expect(host.textContent).toContain('王女士 · 回访准备');
    expect(securities.desks[0]!.sessions.find((item) => !item.customer)?.input).toBe('通用草稿');
    expect(
      securities.desks[0]!.sessions.find((item) => item.id === securities.sessionId)?.customer
    ).toBe('王女士');
  });
});
