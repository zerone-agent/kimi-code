// @vitest-environment jsdom
import { createApp, h, nextTick, ref, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clientState = vi.hoisted(() => ({
  activeSessionId: null as null | { value: string | null },
  skills: null as null | { value: { name: string; description: string; path: string; source: string }[] },
}));

vi.mock('@moonshot-ai/app-client/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const vue = await import('vue');
  clientState.activeSessionId = vue.ref<string | null>(null);
  clientState.skills = vue.ref([]);
  return {
    ...actual,
    useKimiWebClient: () => ({
      activeSessionId: clientState.activeSessionId!,
      activeWorkspaceId: vue.ref('ws-1'),
      activity: vue.ref('idle'),
      working: vue.ref(false),
      activeSessionEnvironment: vue.ref('local'),
      isStartingFirstPrompt: vue.ref(false),
      inFlight: vue.ref(false),
      queued: vue.ref([]),
      searchFiles: vi.fn(async () => []),
      uploadImage: vi.fn(),
      status: vue.ref({}),
      thinking: vue.ref('high'),
      planMode: vue.ref(false),
      planArmed: vue.ref(false),
      swarmMode: vue.ref(false),
      towerMode: vue.ref(false),
      goalMode: vue.ref(false),
      goal: vue.ref(null),
      activationBadges: vue.ref([]),
      models: vue.ref([]),
      recentModelIds: vue.ref([]),
      skills: clientState.skills!,
      skillsLoaded: vue.ref(true),
      chatGateVerdict: vue.ref(null),
      experimentalFlags: vue.ref({}),
      promptPrediction: vue.ref(null),
      acceptPromptPrediction: vi.fn(() => null),
      handlePromptPredictionInput: vi.fn(),
      handlePromptPredictionSubmit: vi.fn(),
      notify: vi.fn(),
      toggleGoalMode: vi.fn(),
      togglePlanMode: vi.fn(),
      toggleSwarmMode: vi.fn(),
      toggleTowerMode: vi.fn(),
      setThinking: vi.fn(),
      setPermission: vi.fn(),
      selectModel: vi.fn(),
    }),
  };
});

import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { initClientApi, resetClientApi } from '@moonshot-ai/app-client/client';
import { createFakeKimiWebApi } from '@moonshot-ai/app-client/testing';
import { composerSchema, createComposerSnapshot, serializeMention, serializePastedText, textToDoc, type ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';
import { createComposerEditor, discardStashedEditorState } from '@moonshot-ai/app-composer/runtime';
import Composer from '../src/composer/Composer.vue';

const LONG_TEXT = '撤回后必须保留的大段输入\n'.repeat(200);
let app: App | undefined;
let host: HTMLDivElement;
let composer: InstanceType<typeof Composer>;
const onSubmit = vi.fn();

function mountComposer(options: {
  deferSubmitReset?: boolean;
  draftScopeKey?: { value: string };
  beforeSubmit?: () => boolean;
  workbenchSkillPicker?: boolean;
  workbenchMethods?: InstanceType<typeof Composer>['$props']['workbenchMethods'];
  workbenchSkillCatalog?: ReadonlyMap<string, { title: string; category: string; common: boolean }>;
} = {}): void {
  app = createApp({
    render: () => h(Composer, {
      ref: (value) => { composer = value as InstanceType<typeof Composer>; },
      deferSubmitReset: options.deferSubmitReset,
      draftScopeKey: options.draftScopeKey?.value,
      beforeSubmit: options.beforeSubmit,
      workbenchSkillPicker: options.workbenchSkillPicker,
      workbenchMethods: options.workbenchMethods,
      workbenchSkillCatalog: options.workbenchSkillCatalog,
      onSubmit,
    }),
  });
  app.use(createKimiI18n({ locale: 'zh' }));
  app.mount(host);
}

function inputText(): string {
  return host.querySelector('[aria-label="消息输入框"]')?.textContent ?? '';
}

beforeEach(() => {
  discardStashedEditorState('__new__');
  onSubmit.mockClear();
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [new DOMRect(0, 0, 10, 20)] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 10, 20) });
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() { return storage.size; },
  });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) }),
  });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  clientState.activeSessionId!.value = null;
  initClientApi(createFakeKimiWebApi());
  host = document.createElement('div');
  document.body.append(host);
  mountComposer();
});

afterEach(() => {
  app?.unmount();
  app = undefined;
  host.remove();
  document.querySelectorAll('.add-menu').forEach(menu => menu.remove());
  resetClientApi();
  vi.restoreAllMocks();
});

describe('undo draft across session switches', () => {
  it('工作台选技能时保留已有文字并选择真实可用技能', async () => {
    app?.unmount();
    clientState.skills!.value = [{ name: 'test-skill', description: '测试技能', path: '/tmp/test-skill/SKILL.md', source: 'user' }];
    mountComposer({ workbenchSkillPicker: true });
    composer.loadForEdit('已经输入的问题');
    await nextTick();
    const open = host.querySelector<HTMLButtonElement>('.composer-attach');
    expect(open, '工作台应提供选技能入口').toBeDefined();
    open!.click();
    await nextTick();
    const skill = [...document.querySelectorAll<HTMLButtonElement>('.workbench-skill-menu button')].find((button) => button.textContent?.includes('test-skill'));
    expect(skill).toBeDefined();
    skill!.click();
    await nextTick();
    expect(inputText()).toContain('已经输入的问题');
    expect(inputText()).toContain('test-skill');
    expect(host.querySelector('.selected-skill .mention-pill-icon svg')).not.toBeNull();
    expect(host.querySelector('.selected-skill-remove')?.getAttribute('aria-label')).toBe('移除技能 test-skill');
    open!.click();
    await nextTick();
    const remove = document.querySelector('.workbench-skill-menu button[aria-label="移除技能 test-skill"]') as HTMLButtonElement | null;
    expect(remove, '已选择的技能应可单独移除').not.toBeNull();
    remove!.click();
    await nextTick();
    expect(inputText()).not.toContain('test-skill');
    expect(inputText()).toContain('已经输入的问题');
  });

  it('已安装的工作方法可以单独选取和移除，发送时展开说明并保留问题', async () => {
    app?.unmount();
    clientState.skills!.value = [];
    mountComposer({ workbenchSkillPicker: true, workbenchMethods: [
      { id: 'morning', name: '晨会简报', category: '晨会简报', origin: '机构工作方法', description: '整理晨会', common: true, prompt: '先核对公告再写简报。' },
      { id: 'custom', name: '自选技能', category: '行业研究', origin: '上传的 SKILL.md', description: '行业', common: false, prompt: '使用自选方法。' },
    ] });
    composer.loadForEdit('保留我的问题');
    await nextTick();
    const open = host.querySelector<HTMLButtonElement>('.composer-attach')!;
    async function pick(label: string): Promise<void> {
      if (open.getAttribute('aria-expanded') !== 'true') open.click();
      await nextTick();
      const button = [...document.querySelectorAll<HTMLButtonElement>('.workbench-skill-row button')].find(item =>
        item.getAttribute('aria-label') === label || item.textContent?.includes(label));
      expect(button).toBeDefined();
      button!.click();
      await nextTick();
    }
    await pick('晨会简报');
    await pick('晨会简报');
    await pick('自选技能');
    expect(inputText()).toContain('晨会简报');
    expect(inputText()).toContain('自选技能');
    await pick('移除技能 自选技能');
    expect(inputText()).not.toContain('自选技能');
    await pick('自选技能');
    const selected = host.querySelectorAll('.selected-skill');
    expect([...selected].map(pill => pill.textContent)).toEqual(['晨会简报', '自选技能']);
    expect(host.querySelector('.quote-pill-comment')).toBeNull();
    const remove = host.querySelector<HTMLButtonElement>('.selected-skill-remove[aria-label="移除技能 自选技能"]')!;
    remove.click();
    await nextTick();
    expect(inputText()).not.toContain('自选技能');
    expect(onSubmit).not.toHaveBeenCalled();
    composer.submit();
    await nextTick();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0]![0];
    expect(payload.text).toContain('保留我的问题');
    expect(payload.text.match(/先核对公告再写简报。/g)).toHaveLength(1);
    expect(payload.text).not.toContain('使用自选方法。');
    expect(payload.text).not.toContain('pasted-text/');
    expect(payload.skills).toBeUndefined();
  });

  it('工作台里普通粘贴的多行文本继续显示行数，不能凭第一行当成技能', async () => {
    app?.unmount();
    mountComposer({ workbenchSkillPicker: true });
    composer.loadForEdit(serializePastedText({ text: '技能 · 晨会简报\n这是我自己粘贴的文字\n第三行' }));
    await nextTick();
    expect(host.querySelector('.selected-skill')).toBeNull();
    expect(host.querySelector('.pasted-text-pill .quote-pill-comment')?.textContent).toContain('3');
  });

  it('岗位快捷技能可直接多选，保留问题，不预填任务，不在加号重复显示', async () => {
    app?.unmount();
    mountComposer({ workbenchSkillPicker: true, workbenchMethods: [
      { id: 'morning', name: '晨会简报', category: '晨会', origin: '机构工作方法', description: '', common: true, prompt: '核实公告。', recommendationPrompt: '准备晨会。', presetOnly: true },
      { id: 'industry', name: '行业情报', category: '行业', origin: '机构工作方法', description: '', common: true, prompt: '仅列重要变化。', recommendationPrompt: '分析行业。' },
      { id: 'custom', name: '其他方法', category: '其他', origin: '我的技能', description: '', common: false, prompt: '按时间排序。' },
    ] });
    composer.loadForEdit('保留要求');
    await nextTick();
    const quick = host.querySelectorAll<HTMLButtonElement>('.workbench-quick-skills button');
    expect([...quick].map(button => button.textContent?.trim())).toEqual(['晨会简报', '行业情报']);
    for (const index of [0, 1, 0]) {
      quick[index]!.click();
      await nextTick();
    }
    expect(quick[0]!.getAttribute('aria-pressed')).toBe('true');
    expect([...host.querySelectorAll('.selected-skill')].map(pill => pill.textContent)).toEqual(['晨会简报', '行业情报']);
    expect(inputText()).toContain('保留要求');
    expect(inputText()).not.toMatch(/准备晨会。|分析行业。/);
    host.querySelector<HTMLButtonElement>('.composer-attach')!.click();
    await nextTick();
    const menu = document.querySelector('.add-menu .workbench-skill-menu')!;
    expect(menu.textContent).toContain('其他方法');
    expect(menu.textContent).not.toMatch(/晨会简报|行业情报/);
    menu.querySelector<HTMLButtonElement>('.workbench-skill-row button')!.click();
    await nextTick();
    expect(host.querySelectorAll('.selected-skill')).toHaveLength(3);
    expect(onSubmit).not.toHaveBeenCalled();
    composer.submit();
    await nextTick();
    const payload = onSubmit.mock.calls[0]![0];
    expect(payload.text.match(/核实公告。/g)).toHaveLength(1);
    expect(payload.text).toContain('仅列重要变化。');
    expect(payload.text).toContain('按时间排序。');
    expect(payload.text).toContain('保留要求');
  });

  it('首次推荐保留输入，改选替换草稿并仅发送新任务的技能', async () => {
    app?.unmount();
    mountComposer({ workbenchSkillPicker: true, workbenchMethods: [
      { id: 'morning', name: '晨会简报', category: '晨会', origin: '机构工作方法', description: '', common: true, prompt: '逐一核对公告。', recommendationPrompt: '准备晨会。', presetOnly: true },
      { id: 'industry', name: '行业情报', category: '行业', origin: '机构工作方法', description: '', common: true, prompt: '仅列重要变化。', recommendationPrompt: '分析行业。' },
    ] });
    composer.loadForEdit('已有问题');
    await nextTick();
    composer.insertQuote('公告原文', '', '公告 A');
    await nextTick();
    expect(inputText()).toContain('已有问题');
    composer.prependTaskPrompt('准备晨会。');
    await nextTick();
    expect(inputText()).toContain('已有问题');
    expect(host.querySelector('.quote-pill')).not.toBeNull();
    expect(host.querySelector('.selected-skill')?.textContent).toBe('晨会简报');
    composer.prependTaskPrompt('准备晨会。');
    await nextTick();
    expect(inputText().match(/准备晨会。/g)).toHaveLength(1);
    expect(host.querySelectorAll('.selected-skill')).toHaveLength(1);
    composer.prependTaskPrompt('分析行业。');
    await nextTick();
    expect(inputText()).not.toContain('已有问题');
    expect(inputText()).not.toContain('晨会');
    expect(host.querySelector('.quote-pill')).toBeNull();
    expect(host.querySelector('.selected-skill')?.textContent).toBe('行业情报');
    expect(onSubmit).not.toHaveBeenCalled();
    composer.submit();
    await nextTick();
    const payload = onSubmit.mock.calls[0]![0];
    expect(payload.text).toContain('分析行业。');
    expect(payload.text.match(/仅列重要变化。/g)).toHaveLength(1);
    expect(payload.text).not.toMatch(/核对公告|公告原文|已有问题/);
  });

  it('只将真实存在的岗位技能列为常用技能', async () => {
    app?.unmount();
    clientState.skills!.value = [
      { name: '研究报告检查', description: '核对报告', path: '/tmp/report/SKILL.md', source: 'user' },
      { name: 'other-skill', description: '其他', path: '/tmp/other/SKILL.md', source: 'user' },
    ];
    clientState.skills!.value.push({ name: 'git-release', description: '发布', path: '/tmp/git/SKILL.md', source: 'user' });
    mountComposer({ workbenchSkillPicker: true, workbenchSkillCatalog: new Map([
      ['研究报告检查', { title: '研究报告检查', category: '公告研报', common: true }],
      ['晨会简报', { title: '晨会简报', category: '晨会简报', common: true }],
      ['other-skill', { title: 'other-skill', category: '文档资料', common: false }],
    ]) });
    await nextTick();
    host.querySelector<HTMLButtonElement>('.composer-attach')!.click();
    await nextTick();
    const menu = document.querySelector('.workbench-skill-menu')!;
    const common = menu.querySelector('[aria-label="本岗位常用技能"]');
    expect(menu.textContent).not.toContain('git-release');
    expect(menu.textContent).not.toContain('晨会简报');
    expect(common?.textContent).toContain('研究报告检查');
    expect(common?.textContent).not.toContain('other-skill');
    expect(menu.querySelector('[aria-label="其他可用技能"]')?.textContent).toContain('other-skill');
    const category = menu.querySelector('select')!;
    category.value = '公告研报';
    category.dispatchEvent(new Event('change'));
    await nextTick();
    expect(menu.textContent).toContain('研究报告检查');
    expect(menu.textContent).not.toContain('other-skill');
  });

  it('keeps unsent drafts separate for two workbench scopes', async () => {
    app?.unmount();
    const scope = ref('securities:first');
    mountComposer({ draftScopeKey: scope });
    composer.loadForEdit('会话 A 未发送');
    await nextTick();
    scope.value = 'securities:second';
    await nextTick();
    expect(inputText()).not.toContain('会话 A 未发送');
    composer.loadForEdit('会话 B 未发送');
    await nextTick();
    scope.value = 'securities:first';
    await nextTick();
    expect(inputText()).toContain('会话 A 未发送');
    expect(inputText()).not.toContain('会话 B 未发送');
  });

  it('prepends a task prompt while preserving existing input', async () => {
    composer.loadForEdit('已有要求');
    await nextTick();
    composer.prependTaskPrompt('准备晨会简报');
    await nextTick();
    expect(inputText()).toContain('准备晨会简报');
    expect(inputText()).toContain('已有要求');
    expect(inputText().indexOf('准备晨会简报')).toBeLessThan(inputText().indexOf('已有要求'));
  });

  it.each([true, false])('sends a task through the normal composer gate when allowed is %s', async (allowed) => {
    app?.unmount();
    const beforeSubmit = vi.fn(() => allowed);
    mountComposer({ deferSubmitReset: true, beforeSubmit });
    composer.insertPrompt('请整理一份晨会简报。');
    await nextTick();
    composer.submit();
    expect(beforeSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls.map(([payload]) => payload.text)).toEqual(allowed ? ['请整理一份晨会简报。'] : []);
    expect(inputText()).toContain('请整理一份晨会简报。');
  });

  it('inserts a task prompt while preserving the current draft and browser reference', async () => {
    const doc = composerSchema.nodes.doc.create(null, composerSchema.nodes.paragraph.create(null, [
      composerSchema.text('已添加资料 '),
      composerSchema.nodes.browser_reference.create({ refId: 'ref-task', label: 'Research source' }),
    ]));
    const references = [{ id: 'ref-task', captureId: 'cap-task', comment: '保留原始出处', includeScreenshot: false }];
    composer.loadForEdit('', createComposerSnapshot(doc, [], [], { references, captures: [] }));
    await nextTick();
    expect(composer.insertPrompt('请整理一份晨会简报。')).toBe(true);
    await nextTick();
    expect(inputText()).toContain('已添加资料');
    expect(inputText()).toContain('请整理一份晨会简报。');
    expect(host.querySelector('[data-browser-ref-id="ref-task"]')).not.toBeNull();
    expect(localStorage.getItem('kimi-web.draft-snapshot.__new__')).toContain('保留原始出处');
  });

  it('enables sending after a recommendation replaces an empty draft', async () => {
    app?.unmount();
    mountComposer({ deferSubmitReset: true });
    const send = host.querySelector<HTMLButtonElement>('button.send')!;
    expect(send.disabled).toBe(true);
    expect(composer.insertPrompt('准备晨会简报。', 'replace')).toBe(true);
    await nextTick();

    expect(inputText()).toContain('准备晨会简报。');
    expect(send.disabled).toBe(false);
    send.click();
    expect(onSubmit.mock.calls.map(([payload]) => payload.text)).toEqual(['准备晨会简报。']);
  });

  it('replaces the draft and revives the latest chosen skill as a single mention', async () => {
    composer.loadForEdit('先前的草稿');
    await nextTick();
    const first = serializeMention({ kind: 'skill', name: 'review', path: '/skills/review/SKILL.md' });
    const second = serializeMention({ kind: 'skill', name: 'briefing', path: '/skills/briefing/SKILL.md' });

    expect(composer.insertPrompt(first, 'replace')).toBe(true);
    expect(composer.insertPrompt(second, 'replace')).toBe(true);
    expect(inputText().replaceAll('\u200b', '').trim()).toBe('briefing');
    expect(host.querySelectorAll('.mention-skill')).toHaveLength(1);
  });

  it('clears a deferred composer only when dispatch is confirmed', async () => {
    app?.unmount();
    mountComposer({ deferSubmitReset: true });
    const submitted = createComposerSnapshot(textToDoc('保留到真正发送'), [], []);
    composer.loadForEdit('保留到真正发送', submitted);
    await nextTick();

    const input = host.querySelector('[aria-label="消息输入框"]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await nextTick();
    expect(inputText()).toBe('保留到真正发送');

    composer.clearAfterDispatch(submitted);
    await nextTick();
    expect(inputText()).toBe('');
  });

  it('keeps newer input when a deferred dispatch finishes', async () => {
    app?.unmount();
    mountComposer({ deferSubmitReset: true });
    const submitted = createComposerSnapshot(textToDoc('第一条'), [], []);
    composer.loadForEdit('第一条', submitted);
    await nextTick();
    host.querySelector('[aria-label="消息输入框"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await nextTick();

    composer.loadForEdit('下一条', createComposerSnapshot(textToDoc('下一条'), [], []));
    await nextTick();
    composer.clearAfterDispatch(submitted);
    await nextTick();

    expect(inputText()).toBe('下一条');
  });

  it('keeps browser reference edits made while a deferred dispatch finishes', async () => {
    app?.unmount();
    mountComposer({ deferSubmitReset: true });
    const doc = composerSchema.nodes.doc.create(null, composerSchema.nodes.paragraph.create(null, composerSchema.nodes.browser_reference.create({ refId: 'ref-1', label: 'Page' })));
    const current = createComposerSnapshot(doc, [], [], { references: [{ id: 'ref-1', captureId: 'cap-1', comment: 'new comment', includeScreenshot: false }], captures: [] });
    const submitted = { ...current, browserReferences: [{ id: 'ref-1', captureId: 'cap-1', comment: 'old comment', includeScreenshot: true }] };
    composer.loadForEdit('', current);
    await nextTick();

    composer.clearAfterDispatch(submitted);
    await nextTick();

    expect(inputText()).toContain('Page');
  });

  it.each([null, 'created-session'])('keeps the recalled snapshot when the first session scope is %s', async (firstScope) => {
    clientState.activeSessionId!.value = firstScope;
    await nextTick();
    const snapshot = createComposerSnapshot(textToDoc(LONG_TEXT), [], []);
    composer.loadForEdit(LONG_TEXT, snapshot);
    await nextTick();
    expect(inputText()).toContain('撤回后必须保留的大段输入');

    clientState.activeSessionId!.value = 'other-session';
    await vi.waitFor(() => expect(inputText()).not.toContain('撤回后必须保留的大段输入'));

    clientState.activeSessionId!.value = firstScope;
    await vi.waitFor(() => expect(inputText()).toContain('撤回后必须保留的大段输入'));
  });

  it('keeps the recalled text when undo swaps the docked composer for the empty-session composer', async () => {
    app?.unmount();
    const hasTurns = ref(true);
    let current: { loadForEdit: (value: string, snapshot?: ComposerDocumentSnapshot) => void } | null = null;
    app = createApp({
      render: () => h(Composer, {
        key: hasTurns.value ? 'docked' : 'empty',
        ref: (value) => { if (value) current = value as { loadForEdit: (value: string, snapshot?: ComposerDocumentSnapshot) => void }; },
      }),
    });
    app.use(createKimiI18n({ locale: 'zh' }));
    clientState.activeSessionId!.value = 'created-session';
    app.mount(host);
    await nextTick();

    hasTurns.value = false;
    await nextTick();
    const snapshot = createComposerSnapshot(textToDoc(LONG_TEXT), [], []);
    current!.loadForEdit(LONG_TEXT, snapshot);
    await nextTick();
    expect(inputText()).toContain('撤回后必须保留的大段输入');

    clientState.activeSessionId!.value = 'other-session';
    hasTurns.value = true;
    await nextTick();
    expect(inputText()).not.toContain('撤回后必须保留的大段输入');

    clientState.activeSessionId!.value = 'created-session';
    hasTurns.value = false;
    await nextTick();
    expect(inputText()).toContain('撤回后必须保留的大段输入');
  });

  it('keeps newly entered text when an older empty editor state was stashed after mounting', async () => {
    clientState.activeSessionId!.value = 'stale-handoff-session';
    await nextTick();
    const staleHost = document.createElement('div');
    host.append(staleHost);
    const stale = createComposerEditor(staleHost, { initialText: '', onChange: () => {}, handleKeyDown: () => false });
    stale.stashState('stale-handoff-session');
    stale.destroy();
    staleHost.remove();

    expect(composer.insertPrompt('会话中未发送的新内容')).toBe(true);
    await nextTick();
    const probeHost = document.createElement('div');
    host.append(probeHost);
    const probe = createComposerEditor(probeHost, { initialText: '', onChange: () => {}, handleKeyDown: () => false });
    expect(probe.restoreState('stale-handoff-session')).toBe(false);
    expect(localStorage.getItem('kimi-web.draft-snapshot.stale-handoff-session')).toContain('会话中未发送的新内容');
    probe.destroy();
    probeHost.remove();
  });

  it.each([null, 'created-session'])('does not restore an older empty editor stash after a programmatic recall in scope %s', async (firstScope) => {
    const scope = firstScope ?? '__new__';
    clientState.activeSessionId!.value = firstScope;
    await nextTick();
    const staleHost = document.createElement('div');
    host.append(staleHost);
    const stale = createComposerEditor(staleHost, {
      initialText: '',
      onChange: () => {},
      handleKeyDown: () => false,
    });
    stale.stashState(scope);
    stale.destroy();
    staleHost.remove();

    composer.loadForEdit(LONG_TEXT, createComposerSnapshot(textToDoc(LONG_TEXT), [], []));
    await nextTick();

    const probeHost = document.createElement('div');
    host.append(probeHost);
    const probe = createComposerEditor(probeHost, {
      initialText: '',
      onChange: () => {},
      handleKeyDown: () => false,
    });
    expect(probe.restoreState(scope)).toBe(false);
    expect(probe.getText()).toBe('');
    expect(localStorage.getItem(`kimi-web.draft-snapshot.${scope}`)).toContain('撤回后必须保留的大段输入');
    probe.destroy();
    probeHost.remove();
  });
});
