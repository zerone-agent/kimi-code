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
afterEach(() => { app.unmount(); host.remove(); localStorage.clear(); });

describe('真实回复转工作台草稿', () => {
  it('主动选择回复后创建当前会话草稿，标注模型生成并提示出处待核实', async () => {
    await click('产物');
    await click('模型生成的正文');
    expect((host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement).value).toBe('模型生成的正文');
    expect(host.textContent).toContain('模型生成');
    expect(host.textContent).toContain('出处待核实');
    expect(host.textContent).not.toContain('演示草稿');
    expect(activeSession()!.drafts).toHaveLength(1);
    expect(host.querySelector<HTMLDetailsElement>('.reply-picker')?.open).toBe(false);
  });
  it('真实回复草稿可以请求定位生成对话并返回草稿', async () => {
    app.unmount();
    const locate = vi.fn();
    app = createApp({ render: () => h(Workbench, { realReplies: [reply], onViewRealOrigin: locate }, { conversation: () => h('div', '原生对话') }) });
    app.mount(host);
    await nextTick();
    if (!host.querySelector('[aria-label="工作台右栏"]')) await click('打开工作台');
    await click('产物');
    await click('模型生成的正文');
    await click('查看生成对话');
    expect(locate).toHaveBeenCalledWith({ sessionId: 'kimi-1', turnId: 'reply-1' });
    await click('返回稿件');
    expect((host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement).value).toBe('模型生成的正文');
  });
  it('保存共享及再次编辑后仍保留模型来源和待核实提示', async () => {
    await click('产物');
    await click('模型生成的正文');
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
    await click('模型生成的正文');
    expect(host.textContent).toContain('未共享 · 模型生成');
    await click('保存到工作台');
    expect(host.textContent).toContain('已保存到工作台 · 模型生成');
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
  it('重复选择同一回复时保留人工修改', async () => {
    await click('产物');
    await click('模型生成的正文');
    const editor = host.querySelector('[aria-label="编辑产物"]') as HTMLTextAreaElement;
    editor.value = '人工修改的正文';
    editor.dispatchEvent(new Event('input'));
    await nextTick();
    await click('模型生成的正文');
    expect(activeSession()!.drafts).toHaveLength(1);
    expect(activeSession()!.drafts[0]!.content).toBe('人工修改的正文');
  });
});
