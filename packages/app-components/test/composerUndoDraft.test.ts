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
import { composerSchema, createComposerSnapshot, textToDoc, type ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';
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
  workbenchSkillRole?: 'research' | 'advisor';
} = {}): void {
  app = createApp({
    render: () => h(Composer, {
      ref: (value) => { composer = value as InstanceType<typeof Composer>; },
      deferSubmitReset: options.deferSubmitReset,
      draftScopeKey: options.draftScopeKey?.value,
      beforeSubmit: options.beforeSubmit,
      workbenchSkillPicker: options.workbenchSkillPicker,
      workbenchSkillRole: options.workbenchSkillRole,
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
    const open = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('选技能'));
    expect(open, '工作台应提供选技能入口').toBeDefined();
    open!.click();
    await nextTick();
    const skill = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('test-skill'));
    expect(skill).toBeDefined();
    skill!.click();
    await nextTick();
    expect(inputText()).toContain('已经输入的问题');
    expect(inputText()).toContain('test-skill');
    open!.click();
    await nextTick();
    const remove = host.querySelector('button[aria-label="移除技能 test-skill"]') as HTMLButtonElement | null;
    expect(remove, '已选择的技能应可单独移除').not.toBeNull();
    remove!.click();
    await nextTick();
    expect(inputText()).not.toContain('test-skill');
    expect(inputText()).toContain('已经输入的问题');
  });

  it('只将真实存在的岗位技能列为常用技能', async () => {
    app?.unmount();
    clientState.skills!.value = [
      { name: '研究报告检查', description: '核对报告', path: '/tmp/report/SKILL.md', source: 'user' },
      { name: 'other-skill', description: '其他', path: '/tmp/other/SKILL.md', source: 'user' },
    ];
    mountComposer({ workbenchSkillPicker: true, workbenchSkillRole: 'research' });
    await nextTick();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('选技能'))!.click();
    await nextTick();
    const common = host.querySelector('[aria-label="本岗位常用技能"]');
    expect(common?.textContent).toContain('研究报告检查');
    expect(common?.textContent).not.toContain('other-skill');
    expect(host.querySelector('[aria-label="其他可用技能"]')?.textContent).toContain('other-skill');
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
