// @vitest-environment jsdom
import type { CustomWorkbenchTab, CustomWorkbenchVersion, ProjectCustomWorkbench } from '@moonshot-ai/app-core/api';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, createApp, h, nextTick, ref, type App } from 'vue';
import CustomWorkbenchPage from '../../src/renderer/securities/CustomWorkbenchPage.vue';
import type { CustomWorkbenchController } from '../../src/renderer/securities/useCustomWorkbench';

let app: App;

function mountPage(preview = false, web = '<input id="note">') {
  const version: CustomWorkbenchVersion = {
    revision: 3,
    definition: {
      title: '回访', web: '', skills: [], system_prompt: '',
      collections: [{ id: 'items', title: '回访记录', fields: [{ id: 'description', label: '事项', required: true }] }],
      tools: [
        { id: 'list_items', collection: 'items', description: '读取回访记录', operation: 'list_records' },
        { id: 'add_item', collection: 'items', description: '添加回访记录', operation: 'add_record' },
      ],
    },
  };
  const workbench = ref<ProjectCustomWorkbench>({ id: 'desk', preset: 'advisor', draft: version, active: version });
  const page = ref<CustomWorkbenchTab & { web: string }>({
    id: 'notes', label: '回访速记', web, advisor_sources: ['customers'],
  });
  const editing = computed(() => false);
  const revision = computed(() => workbench.value.active);
  const readRecords = vi.fn<CustomWorkbenchController['readRecords']>().mockResolvedValue([]);
  const readAdvisorSource = vi.fn<CustomWorkbenchController['readAdvisorSource']>().mockResolvedValue([]);
  const readQuotes = vi.fn<CustomWorkbenchController['readQuotes']>().mockResolvedValue([]);
  const query = vi.fn<CustomWorkbenchController['query']>().mockResolvedValue({ source: 'fixture', items: [], fetched_at: 'today' });
  const controller = { workbench, editing, revision, readQuotes, readRecords, readAdvisorSource, query };
  const task = vi.fn();
  const sessionId = ref('session');
  const refreshKey = ref('');
  app = createApp({
    render: () => h(CustomWorkbenchPage, {
      controller, page: page.value, preview, sessionId: sessionId.value, refreshKey: refreshKey.value, onTaskPrompt: task,
    }),
  }).use(createKimiI18n({ locale: 'zh' }));
  const host = document.createElement('div');
  document.body.append(host);
  app.mount(host);
  const frame = host.querySelector('iframe')!;
  const target = frame.contentWindow!;
  const source = new DOMParser().parseFromString(frame.srcdoc, 'text/html');
  const channel = atob(source.querySelector('script')!.nonce);
  const reply = vi.spyOn(target, 'postMessage').mockImplementation(() => {});
  let id = 0;
  function send(action: string, data: unknown, sender: Window = target, token = channel) {
    window.dispatchEvent(new MessageEvent('message', {
      source: sender, data: { version: 1, channel: token, id: ++id, action, data },
    }));
  }
  return { host, workbench, frame, channel, sessionId, page, refreshKey, send, reply, task, readQuotes, readRecords, readAdvisorSource, query };
}

function button(label: string) {
  const target = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === label);
  expect(target, label).toBeDefined();
  return target!;
}

afterEach(() => {
  app.unmount();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const entry = { id: 'add_item', values: { description: '核对回访时间' } };

describe('自定义工作台页面', () => {
  it('仅允许按当前页签的绑定刷新，页面不能更改查询参数', async () => {
    const { page, query, send, reply } = mountPage();
    page.value.bindings = [{ id: 'watch', tool: 'kimi.quote', symbols: ['sh600519'] }];
    send('workbench-query', { id: 'unknown' });
    send('workbench-query', { id: 'watch', symbols: ['sz000001'] });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect(query).not.toHaveBeenCalled();
    send('workbench-query', { id: 'watch' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 3, ok: true }), '*'));
    send('workbench-query', { id: 'watch' });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenLastCalledWith('notes', 'watch', 3);
  });

  it('按配置通知当前页刷新，切换会话后停止旧计时器', async () => {
    vi.useFakeTimers();
    const { page, sessionId, reply, channel } = mountPage();
    page.value.refresh_seconds = 60;
    await nextTick();
    vi.advanceTimersByTime(60_000);
    expect(reply).toHaveBeenCalledExactlyOnceWith({ version: 1, channel, action: 'workbench-refresh' }, '*');
    sessionId.value = '';
    await nextTick();
    vi.advanceTimersByTime(60_000);
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it('预览不会执行外部查询', async () => {
    const { page, query, send, reply } = mountPage(true);
    page.value.bindings = [{ id: 'history', tool: 'kimi.history', symbols: ['sz399001'], days: 40 }];
    send('workbench-query', { id: 'history' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ result: { items: [], preview: true } }), '*'));
    expect(query).not.toHaveBeenCalled();
  });

  it('将已声明的外部工具和回写目标交给用户核对，只填入会话草稿', async () => {
    const { page, query, send, task, readRecords } = mountPage();
    page.value.bindings = [{ id: 'lookup', tool: 'chat', name: 'mcp__example__search', save_as: 'add_item' }];
    send('workbench-tool', { id: 'lookup', values: entry.values });
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('mcp__example__search');
    expect(task).not.toHaveBeenCalled();
    button('填入对话框').click();
    await vi.waitFor(() => expect(task).toHaveBeenCalledWith(expect.stringContaining('add_item')));
    expect(query).not.toHaveBeenCalled();
    expect(readRecords).not.toHaveBeenCalled();
  });

  it('按页面声明读取个股行情，忽略脚本传入的其他代码', async () => {
    const { readQuotes, reply, send } = mountPage(false, '<div data-quote-symbols="sh600519 sz000001"></div>');
    send('quotes', { symbols: ['sz300750'] });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: true, result: [] }), '*'));
    expect(readQuotes).toHaveBeenCalledWith(['sh600519', 'sz000001']);
  });

  it('在宿主弹窗核对表单，取消不会保存，确认后按当前版本写入并显示反馈', async () => {
    const { host, send, reply, readRecords } = mountPage();
    send('write-slot', entry);
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('核对回访时间');
    expect(host.contains(dialog)).toBe(false);
    expect(readRecords).not.toHaveBeenCalled();
    button('取消').click();
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('已取消保存'));
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: false, id: 1 }), '*');
    expect(readRecords).not.toHaveBeenCalled();
    send('write-slot', entry);
    await nextTick();
    button('保存记录').click();
    await vi.waitFor(() => expect(host.querySelector('[role="status"]')?.textContent).toContain('已保存'));
    expect(readRecords).toHaveBeenCalledExactlyOnceWith('add_item', 3, { request_id: expect.any(String), values: entry.values });
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: true, id: 2 }), '*');
  });

  it('只允许已声明工具发起对话，确认后仅填入可信提示，不代替用户执行', async () => {
    const { host, send, reply, readRecords, task, frame, refreshKey, channel } = mountPage();
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    send('submit', { id: 'list_items' }, window);
    send('submit', { id: 'list_items' }, frame.contentWindow!, 'unknown');
    send('submit', { id: 'missing' });
    send('submit', { id: 'list_items', prompt: '自由输入' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    send('submit', { id: 'list_items' });
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('list_items');
    expect(task).not.toHaveBeenCalled();
    button('填入对话框').click();
    await vi.waitFor(() => expect(task).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/RunCustomWorkbench.*list_items/)));
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: true, result: { sent: false } }), '*');
    expect(readRecords).not.toHaveBeenCalled();
    refreshKey.value = 'turn-1';
    await nextTick();
    expect(reply).toHaveBeenLastCalledWith({ version: 1, action: 'workbench-refresh', channel }, '*');
    expect(host.querySelector('iframe')).toBe(frame);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('如果没看到最新记录，可手动刷新。');
    button('刷新数据').click();
    await nextTick();
    button('刷新页面').click();
    await vi.waitFor(() => expect(host.querySelector('iframe')).not.toBe(frame));
  });

  it('写入失败后保留表单和错误信息，后台查询不会清除错误，允许重新确认保存', async () => {
    const { host, frame, readRecords, send, reply } = mountPage();
    readRecords.mockRejectedValueOnce(new Error('保存失败，请重试。'));
    send('write-slot', entry);
    await nextTick();
    button('保存记录').click();
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 1, ok: false }), '*'));
    send('read-slot', { id: 'list_items' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 2, ok: true }), '*'));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('保存失败');
    expect(host.querySelector('iframe')).toBe(frame);
    send('write-slot', entry);
    await nextTick();
    button('保存记录').click();
    await vi.waitFor(() => expect(host.querySelector('[role="status"]')?.textContent).toContain('已保存'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('让 AI 整理时先展示表单内容，允许取消，确认后只带入已声明的数据，不执行保存', async () => {
    const { send, task, readRecords, reply } = mountPage();
    send('submit', { id: 'add_item', values: { extra: '未声明字段' } });
    send('submit', { ...entry, prompt: '直接保存' });
    send('submit', { id: 'add_item', values: { description: 'x'.repeat(4001) } });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(3));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    send('submit', entry);
    await nextTick();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('核对回访时间');
    expect(task).not.toHaveBeenCalled();
    button('取消').click();
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 4, ok: false }), '*'));
    expect(task).not.toHaveBeenCalled();
    send('submit', entry);
    await nextTick();
    button('填入对话框').click();
    await vi.waitFor(() => expect(task).toHaveBeenCalledOnce());
    expect(task).toHaveBeenCalledWith(expect.stringContaining('核对回访时间'));
    expect(task).toHaveBeenCalledWith(expect.stringContaining('add_item'));
    expect(task).toHaveBeenCalledWith(expect.stringContaining('确认后'));
    expect(readRecords).not.toHaveBeenCalled();
  });

  it('过滤空选填字段再保存，空必填或未声明的字段不能绕过确认', async () => {
    const { workbench, send, readRecords, reply } = mountPage();
    workbench.value.active!.definition.collections[0]!.fields.push({ id: 'memo', label: '备注', required: false });
    send('write-slot', { id: 'add_item', values: { description: '  ' } });
    send('write-slot', { id: 'add_item', values: { ...entry.values, other: '' } });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(2));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    send('write-slot', { id: 'add_item', values: { ...entry.values, memo: '  ' } });
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('备注');
    button('保存记录').click();
    await vi.waitFor(() => expect(readRecords).toHaveBeenCalledExactlyOnceWith('add_item', 3, {
      request_id: expect.any(String), values: entry.values,
    }));
  });

  it('页面可并行加载三类已授权的投顾资料和工作台记录', async () => {
    const { page, send, reply, readRecords, readAdvisorSource } = mountPage();
    page.value.advisor_sources = ['customers', 'followups', 'visits'];
    await nextTick();
    for (const id of page.value.advisor_sources) send('read-advisor-source', { id });
    send('read-slot', { id: 'list_items' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(4));
    expect(readAdvisorSource).toHaveBeenCalledTimes(3);
    expect(readRecords).toHaveBeenCalledExactlyOnceWith('list_items', 3);
    for (const [message] of reply.mock.calls) expect(message).toMatchObject({ ok: true, result: [] });
  });

  it('预览使用空数据，不调用真实项目接口、不写入、不填入对话', async () => {
    const { send, reply, task, readRecords, readAdvisorSource, refreshKey } = mountPage(true);
    refreshKey.value = 'turn-2';
    await nextTick();
    expect(reply).not.toHaveBeenCalled();
    send('read-slot', { id: 'list_items' });
    send('read-advisor-source', { id: 'customers' });
    send('write-slot', entry);
    send('submit', { id: 'list_items' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(4));
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 1, ok: true, result: [] }), '*');
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 2, ok: true, result: [] }), '*');
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 3, ok: false }), '*');
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ id: 4, ok: false }), '*');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(readRecords).not.toHaveBeenCalled();
    expect(readAdvisorSource).not.toHaveBeenCalled();
    expect(task).not.toHaveBeenCalled();
  });

  it('按页签和工具授权读取，拒绝越权数据和契约之外的字段', async () => {
    const { send, reply, readRecords, readAdvisorSource } = mountPage();
    send('read-advisor-source', { id: 'visits' });
    send('read-slot', { id: 'add_item' });
    send('write-slot', { id: 'add_item', values: { description: '事项', unexpected: '额外字段' } });
    send('read-advisor-source', { id: 'customers' });
    send('read-slot', { id: 'list_items' });
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(5));
    expect(readAdvisorSource).toHaveBeenCalledExactlyOnceWith('customers');
    expect(readRecords).toHaveBeenCalledExactlyOnceWith('list_items', 3);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('对话更新后保留同一页面，不自动丢弃输入，切换会话时撤销旧页面的待确认请求', async () => {
    const { host, workbench, page, frame, sessionId, send, refreshKey, readRecords } = mountPage();
    const source = frame.srcdoc;
    workbench.value = { ...workbench.value, active: { ...workbench.value.active! } };
    page.value = { ...page.value };
    refreshKey.value = 'turn-2';
    await nextTick();
    button('刷新数据').click();
    await nextTick();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('尚未保存');
    button('取消').click();
    await nextTick();
    expect(host.querySelector('iframe')).toBe(frame);
    expect(frame.srcdoc).toBe(source);
    send('write-slot', entry);
    await nextTick();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    sessionId.value = 'other';
    await nextTick();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('iframe')).not.toBe(frame);
    send('write-slot', entry);
    await nextTick();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(readRecords).not.toHaveBeenCalled();
  });
});
