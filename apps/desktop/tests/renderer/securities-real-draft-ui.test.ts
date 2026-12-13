// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import Workbench from '../../src/renderer/securities/Workbench.vue';
import { activeSession, bindKimiSession, createDesk, securities } from '../../src/renderer/securities/state';

let app: App;
let host: HTMLElement;
const reply = { turnId: 'reply-1', sessionId: 'kimi-1', text: '模型生成的正文' };
async function click(label: string): Promise<void> {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes(label));
  expect(button, `找不到按钮 ${label}`).toBeDefined();
  button!.click();
  await nextTick();
}
beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  securities.desks = [];
  securities.expanded = [];
  createDesk('research', '测试工作台');
  bindKimiSession(activeSession()!, 'kimi-1');
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => h(Workbench, { realReplies: [reply] }, { conversation: () => h('div', '原生对话') }) });
  app.mount(host);
  await nextTick();
  if (!host.querySelector('[aria-label="工作台右栏"]')) await click('打开工作台');
});
afterEach(() => { app.unmount(); host.remove(); localStorage.clear(); vi.unstubAllGlobals(); });

describe('真实回复转工作台草稿', () => {
  it('默认阅读排版后的稿件，编辑时实时预览，切换视图保留未共享的正文和选区', async () => {
    await click('产物');
    await click('从回复建稿');
    const field = host.querySelector<HTMLTextAreaElement>('.editor')!;
    const preview = () => host.querySelector('[aria-label="产物预览"]');
    expect(field.style.display).toBe('none');
    await vi.waitFor(() => expect(preview()?.textContent).toContain(reply.text));
    await click('编辑');
    expect(field.style.display).not.toBe('none');
    field.value = '## 今日变化\n\n**待复核**';
    field.dispatchEvent(new Event('input'));
    field.setSelectionRange(3, 7);
    await vi.waitFor(() => expect(preview()?.querySelector('h2')?.textContent).toContain('今日变化'));
    expect(preview()?.querySelector('strong')?.textContent).toContain('待复核');
    host.querySelector<HTMLInputElement>('.draft-controls input')!.click();
    await nextTick();
    expect(preview()).toBeNull();
    expect(field.style.display).not.toBe('none');
    await click('完成编辑');
    await vi.waitFor(() => expect(preview()?.querySelector('h2')?.textContent).toContain('今日变化'));
    expect(field.style.display).toBe('none');
    await click('编辑');
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 7]);
    expect(activeSession()!.drafts[0]?.content).toBe(field.value);
    expect(securities.desks[0]!.shared).toHaveLength(0);
    await click('返回列表');
    await click('模型回复草稿');
    expect(preview()).not.toBeNull();
  });
  it('主动选择回复后创建当前会话草稿，标注模型生成并提示出处待核实', async () => {
    await click('产物');
    await click('从回复建稿');
    expect((host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement).value).toBe('模型生成的正文');
    expect(host.textContent).toContain('模型生成');
    expect(host.textContent).toContain('出处待核实');
    expect(host.textContent).not.toContain('演示草稿');
    expect(activeSession()!.drafts).toHaveLength(1);
    expect(host.querySelector('.reply-picker')).toBeNull();
    expect(host.querySelector('.artifact-panel .list-card')).toBeNull();
    expect(securities.desks[0]!.shared).toHaveLength(0);
  });
  it('真实回复草稿可以请求定位生成对话并返回草稿', async () => {
    app.unmount();
    const locate = vi.fn();
    app = createApp({ render: () => h(Workbench, { realReplies: [reply], onViewRealOrigin: locate }, { conversation: () => h('div', '原生对话') }) });
    app.mount(host);
    await nextTick();
    if (!host.querySelector('[aria-label="工作台右栏"]')) await click('打开工作台');
    await click('产物');
    await click('从回复建稿');
    await click('查看生成对话');
    expect(locate).toHaveBeenCalledWith({ sessionId: 'kimi-1', turnId: 'reply-1' });
    await click('返回稿件');
    expect((host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement).value).toBe('模型生成的正文');
  });
  it('保存共享及再次编辑后仍保留模型来源和待核实提示', async () => {
    await click('产物');
    await click('从回复建稿');
    await click('保存到工作台');
    expect(securities.desks[0]!.shared[0]).toMatchObject({ provenance: 'model', content: '模型生成的正文' });
    await click('共享');
    await click('模型回复草稿');
    expect(host.textContent).toContain('模型生成');
    await click('编辑为本会话草稿');
    expect(host.textContent).toContain('出处待核实');
    expect(host.textContent).toContain('未共享 · 模型生成');
  });
  it('保存后区分已共享版本与当前草稿的后续修改', async () => {
    await click('产物');
    await click('从回复建稿');
    expect(host.textContent).toContain('未共享 · 模型生成');
    await click('保存到工作台');
    expect(host.textContent).toContain('已保存到工作台 · 模型生成');
    await click('编辑');
    const editor = host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement;
    editor.value = '保存后继续修改';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    expect(host.textContent).toContain('有未共享的修改 · 模型生成');
    expect(securities.desks[0]!.shared[0]!.content).toBe('模型生成的正文');
  });
  it('工作台队列暂停时提供明确的继续入口', async () => {
    app.unmount();
    const resume = vi.fn();
    app = createApp({ render: () => h(Workbench, { queuePaused: true, onResumeQueue: resume }, { conversation: () => h('div', '原生对话') }) });
    app.mount(host);
    await nextTick();
    expect(host.textContent).toContain('队列已暂停');
    await click('继续队列');
    expect(resume).toHaveBeenCalledTimes(1);
  });
  it('所有回复已成稿时隐藏建稿入口，列表按稿名重开保留人工修改', async () => {
    await click('产物');
    await click('从回复建稿');
    await click('编辑');
    const editor = host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement;
    editor.value = '人工修改的正文';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    await click('返回列表');
    expect(host.querySelector('.reply-picker')).toBeNull();
    expect(host.textContent).not.toContain('有完整回复后即可建稿');
    expect(host.textContent).not.toContain('打开已有稿');
    await click('模型回复草稿');
    expect(activeSession()!.draft).toBe('人工修改的正文');
    expect(activeSession()!.drafts).toHaveLength(1);
    expect(activeSession()!.drafts[0]!.content).toBe('人工修改的正文');
  });
  it('多条回复可取消或选较早的一条，已有稿件不重复建稿', async () => {
    app.unmount();
    const recent = { ...reply, turnId: 'second', text: '最新的追问回复' };
    const other = { ...recent, sessionId: 'another', text: '其他会话' };
    app = createApp({ render: () => h(Workbench, { realReplies: [recent, other, reply] }, { conversation: () => h('div') }) });
    app.mount(host);
    await click('产物');
    await click('从回复建稿');
    expect(host.querySelectorAll('.reply-options .list-card')).toHaveLength(2);
    await click('取消');
    expect(activeSession()!.drafts).toHaveLength(0);
    await click('从回复建稿');
    await click('模型生成的正文');
    expect(activeSession()!.draft).toBe(reply.text);
    await click('返回列表');
    await click('从回复建稿');
    expect(host.querySelector('.reply-options')).toBeNull();
    expect(activeSession()!.draft).toBe(recent.text);
    expect(activeSession()!.drafts.map(draft => draft.originMessageId)).toEqual([reply.turnId, recent.turnId]);
    await click('返回列表');
    expect(host.querySelector('.build-draft')).toBeNull();
    expect(host.querySelectorAll('.artifact-panel .list-card')).toHaveLength(2);
    expect([...host.querySelectorAll('.draft-excerpt')].map(item => item.textContent)).toEqual([reply.text, recent.text]);
  });
  it('混合会话的选择器只列出未成稿的回复，连续点击也只建一份', async () => {
    app.unmount();
    const current = activeSession()!;
    current.drafts.push({ id: 'old', name: '昨日稿', created: 1, content: '原稿手改', sourceKind: 'model',
      originMessageId: reply.turnId, originSessionId: current.id });
    const second = { ...reply, turnId: 'second', text: '次日纪要' };
    const third = { ...reply, turnId: 'third', text: '今日纪要' };
    const realReplies = [third, second, reply, { ...reply, turnId: 'empty', text: '   ' }];
    app = createApp({ render: () => h(Workbench, { realReplies }, { conversation: () => h('div') }) });
    app.mount(host);
    await click('产物');
    await click('从回复建稿');
    const choices = host.querySelectorAll<HTMLButtonElement>('.reply-options .list-card');
    expect([...choices].map(item => item.querySelector('b')?.textContent)).toEqual([third.text, second.text]);
    choices[1]!.click();
    choices[1]!.click();
    await nextTick();
    expect(current.drafts.map(item => item.content)).toEqual(['原稿手改', second.text]);
    expect(current.draft).toBe(second.text);
    expect(securities.desks[0]!.shared).toHaveLength(0);
  });
  it('原会话无可用回复时禁止转换', async () => {
    activeSession()!.kimiSessionId = 'another';
    await click('产物');
    expect(host.querySelector<HTMLButtonElement>('.build-draft')?.disabled).toBe(true);
    expect(host.textContent).toContain('有完整回复后即可建稿');
  });
  it('从编辑返回列表后按稿名搜索，保留正文与光标，另一个客户的稿件不可见', async () => {
    const current = activeSession()!;
    securities.desks[0]!.shared.push({ id: 'other', customer: 'other', kind: '稿件', name: '不可见稿件', version: 'v1', content: 'private' });
    await click('产物');
    expect(host.textContent).not.toContain('不可见稿件');
    const search = host.querySelector<HTMLInputElement>('.artifact-panel .search')!;
    search.value = '模型';
    search.dispatchEvent(new Event('input'));
    await click('从回复建稿');
    await click('编辑');
    const field = host.querySelector<HTMLTextAreaElement>('.editor')!;
    field.value = '改过的段落';
    field.dispatchEvent(new Event('input'));
    field.setSelectionRange(2, 4);
    await click('返回列表');
    expect(host.querySelector<HTMLInputElement>('.artifact-panel .search')!.value).toBe('模型');
    await click('模型回复草稿');
    await nextTick();
    const restored = host.querySelector<HTMLTextAreaElement>('.editor')!;
    expect([restored.selectionStart, restored.selectionEnd]).toEqual([2, 4]);
    expect(restored.value).toBe('改过的段落');
    expect(current.drafts).toHaveLength(1);
  });
  it('同一回复已有两份产物时选择目标，保留旧稿和人工修改', async () => {
    const current = activeSession()!;
    for (const id of ['清单', '简报']) {
      current.drafts.push({ id, name: id, created: 1, content: id + '手改内容', sourceKind: 'model',
        originMessageId: reply.turnId, originSessionId: current.id });
    }
    await click('产物');
    expect(host.querySelector('.build-draft')).toBeNull();
    expect(host.querySelectorAll('.artifact-panel .list-card')).toHaveLength(2);
    await click('清单');
    expect(current.draft).toBe('清单手改内容');
    await click('返回列表');
    host.querySelectorAll<HTMLButtonElement>('.artifact-panel .list-card')[1]!.click();
    await nextTick();
    expect(current.draft).toBe('简报手改内容');
    expect(current.drafts.map(item => item.content)).toEqual(['清单手改内容', '简报手改内容']);
  });
  it('同名共享稿按稿件分组，可打开历史版本且不覆盖当前草稿', async () => {
    const desk = securities.desks[0]!;
    for (const [id, artifactId, revision] of [['a1', 'a', 1], ['a2', 'a', 2], ['b1', 'b', 1]] as const) {
      desk.shared.push({ id, artifactId, revision, name: '同名稿', kind: '稿件', version: 'v' + revision, content: id });
    }
    await click('产物');
    expect(host.querySelectorAll('.artifact-panel .past-versions')).toHaveLength(1);
    expect(host.querySelectorAll('.artifact-panel .list-card')).toHaveLength(3);
    host.querySelector<HTMLButtonElement>('.past-versions button')!.click();
    await nextTick();
    await vi.waitFor(() => expect(host.querySelector('[aria-label="资料预览"]')?.textContent).toContain('a1'));
    await click('查看原文');
    expect(host.querySelector('.source-paper')?.textContent).toContain('a1');
    await click('编辑为本会话草稿');
    expect(host.querySelector<HTMLTextAreaElement>('.editor')!.style.display).not.toBe('none');
    expect(activeSession()!.draftBase).toBe(1);
    expect(activeSession()!.draft).toBe('a1');
    expect(desk.shared).toHaveLength(3);
  });
});
