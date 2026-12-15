import { JSDOM } from 'jsdom';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { widgetConfigSchema } from '../src/api/dashboard';
import { installDashboardWorker } from '../src/lib/dashboardWorker';

const messages: unknown[] = [];
const listeners = new Map<string, (event: unknown) => void>();

beforeEach(() => {
  vi.useFakeTimers();
  messages.length = 0;
  listeners.clear();
  vi.stubGlobal('postMessage', (message: unknown) => messages.push(message));
  vi.stubGlobal('addEventListener', (type: string, listener: (event: unknown) => void) => listeners.set(type, listener));
  vi.stubGlobal('dashboard', undefined);
  vi.stubGlobal('FormData', globalThis.FormData);
  vi.stubGlobal('onload', null);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(html: string, formTools?: string[]) {
  return installDashboardWorker(parseHTML as unknown as Parameters<typeof installDashboardWorker>[0], html, widgetConfigSchema.parse({}), formTools);
}

function dispatch(element: Element, type: string, state: Record<string, unknown> = {}) {
  listeners.get('message')!({ data: { kind: 'event', node: element.getAttribute('data-dashboard-node'), type, ...state } });
}

function rendered() {
  const frames = messages.filter((message): message is { kind: 'render'; html: string } =>
    typeof message === 'object' && message !== null && 'kind' in message && message.kind === 'render' && 'html' in message && typeof message.html === 'string');
  expect(frames.length).toBeGreaterThan(0);
  return new JSDOM(frames.at(-1)!.html).window.document;
}

describe('dashboard worker DOM bridge', () => {
  it('forwards page-local binding IDs and the input of a confirmed chat handoff', () => {
    const { dashboard } = start('<p>来源</p>');
    void dashboard.query('series');
    void dashboard.requestTool('lookup', { topic: 'example' });
    expect(messages).toContainEqual({ kind: 'request', id: 1, action: 'workbench-query', data: { id: 'series' } });
    expect(messages).toContainEqual({ kind: 'request', id: 2, action: 'workbench-tool', data: { id: 'lookup', values: { topic: 'example' } } });
  });

  it('keeps literal textarea input intact through HTML rendering, further typing and form submission', async () => {
    const runtime = start('<form><textarea name="note">\nA &amp; B <b>原文</b></textarea></form>');
    const form = runtime.document.querySelector('form')!;
    const note = form.querySelector('textarea')!;
    runtime.ready();
    const text = 'A &amp; B\nC </textarea> D';
    dispatch(note, 'input', { value: text });
    await vi.runOnlyPendingTimersAsync();
    const field = rendered().querySelector('textarea')!;
    expect(field.value).toBe(text);
    const updated = '\n' + field.value + '<button>继续</button>';
    dispatch(note, 'input', { value: updated });
    await vi.runOnlyPendingTimersAsync();
    const visible = rendered();
    expect(visible.querySelector('textarea')?.value).toBe(updated);
    expect(visible.querySelector('button')).toBeNull();
    expect(new runtime.window.FormData(form).get('note')).toBe(updated);
    form.reset();
    await vi.runOnlyPendingTimersAsync();
    expect(rendered().querySelector('textarea')?.value).toBe('A & B <b>原文</b>');
    expect(new runtime.window.FormData(form).get('note')).toBe('A & B <b>原文</b>');
  });

  it('only attaches the triggering form to a declared workbench write task and supports explicit values', () => {
    const runtime = start('<form><input name="other" value="other"></form><form><textarea name="note"></textarea><button type="button">整理</button></form>', ['add_note']);
    const button = runtime.document.querySelector('button')!;
    button.addEventListener('click', () => {
      void runtime.dashboard.submit('add_note');
      void runtime.dashboard.submit('list_notes');
    });
    runtime.ready();
    dispatch(runtime.document.querySelector('textarea')!, 'input', { value: '下周跟进' });
    dispatch(button, 'click');
    expect(messages.at(-2)).toMatchObject({ action: 'submit', data: { id: 'add_note', values: { note: '下周跟进' } } });
    expect(messages.at(-1)).toEqual({ kind: 'request', id: 2, action: 'submit', data: { id: 'list_notes' } });
    void runtime.dashboard.submit('add_note');
    expect(messages.at(-1)).toEqual({ kind: 'request', id: 3, action: 'submit', data: { id: 'add_note' } });
    void runtime.dashboard.submit('add_note', { note: '已选择' });
    expect(messages.at(-1)).toMatchObject({ action: 'submit', data: { id: 'add_note', values: { note: '已选择' } } });
  });

  it('validates generated forms before saving and focuses the first invalid field', async () => {
    const runtime = start('<form><input name="task" required maxlength="8"><select required><option value="">选择</option><option>今天</option></select><input required disabled></form>');
    const form = runtime.document.querySelector('form')!;
    const task = form.querySelector('input')!;
    const day = form.querySelector('select')!;
    runtime.ready();
    expect(form.reportValidity()).toBe(false);
    await vi.runOnlyPendingTimersAsync();
    expect(messages.at(-1)).toMatchObject({ kind: 'render', focus: task.getAttribute('data-dashboard-node') });
    dispatch(task, 'input', { value: '回访' });
    expect(form.checkValidity()).toBe(false);
    dispatch(day, 'change', { selectedIndices: [1] });
    expect(form.reportValidity()).toBe(true);
    dispatch(task, 'input', { value: '123456789' });
    expect(form.reportValidity()).toBe(false);
  });

  it('reads a generated workbench form as FormData, then restores defaults and requests focus after saving', async () => {
    const runtime = start(`<form>
      <input name="customer" value="示例"><textarea name="note">待联系</textarea><input name="optional">
      <select name="priority"><option value="normal">一般</option><option value="urgent">优先</option></select>
      <select name="tags" multiple><option selected>资料</option><option selected>回访</option></select>
      <input type="checkbox" name="notify" checked><input type="radio" name="channel" value="phone" checked>
      <input type="radio" name="channel" value="online"><input name="ignored" disabled><input value="unnamed">
      <button name="action" value="save">保存</button>
    </form>`);
    const form = runtime.document.querySelector('form')!;
    const customer = form.querySelector('input')!;
    const note = form.querySelector('textarea')!;
    const priority = form.querySelector('select')!;
    const notify = form.querySelector<HTMLInputElement>('[name=notify]')!;
    const submit = form.querySelector('button')!;
    runtime.ready();
    dispatch(customer, 'input', { value: '样例甲' });
    dispatch(note, 'input', { value: '下周回访' });
    dispatch(priority, 'change', { selectedIndices: [1] });
    dispatch(notify, 'change', { checked: false });
    const values = new runtime.window.FormData(form);
    expect([...values.entries()]).toEqual([
      ['customer', '样例甲'], ['note', '下周回访'], ['optional', ''], ['priority', 'urgent'],
      ['tags', '资料'], ['tags', '回访'], ['channel', 'phone'],
    ]);
    expect(new FormData(form, submit).get('action')).toBe('save');
    form.addEventListener('reset', event => event.preventDefault(), { once: true });
    form.reset();
    expect(customer.value).toBe('样例甲');
    form.reset();
    customer.focus();
    await vi.runOnlyPendingTimersAsync();
    const visible = rendered();
    expect(visible.querySelector('input')?.value).toBe('示例');
    expect(visible.querySelector('textarea')?.value).toBe('待联系');
    expect(visible.querySelector('select')?.value).toBe('normal');
    expect(visible.querySelector<HTMLInputElement>('[name=notify]')?.checked).toBe(true);
    expect(messages.at(-1)).toMatchObject({ kind: 'render', focus: customer.getAttribute('data-dashboard-node') });
    expect(values.get('customer')).toBe('样例甲');
  });

  it('dispatches local form submission once, respecting handlers that cancel the original event', () => {
    const runtime = start('<form><input><button><span>Save</span></button></form>');
    const input = runtime.document.querySelector('input')!;
    const button = runtime.document.querySelector('button')!;
    const saved = vi.fn((event: Event) => { event.preventDefault(); return input.value; });
    runtime.document.querySelector('form')!.addEventListener('submit', saved);
    runtime.ready();
    dispatch(input, 'input', { value: '回访样例' });
    dispatch(button.firstElementChild!, 'click', { submitForm: true });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved).toHaveReturnedWith('回访样例');
    button.addEventListener('click', event => event.preventDefault());
    dispatch(button, 'click', { submitForm: true });
    expect(saved).toHaveBeenCalledTimes(1);
    dispatch(input, 'keydown', { key: 'Enter', value: '另一条', submitForm: true });
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved).toHaveLastReturnedWith('另一条');
  });

  it('refreshes workbench records without recreating the document or discarding typed text', async () => {
    const runtime = start('<input id="note"><output></output>');
    const note = runtime.document.querySelector('input')!;
    const output = runtime.document.querySelector('output')!;
    runtime.document.addEventListener('workbench-refresh', () => {
      void runtime.dashboard.readSlot('list_items').then(result => { output.textContent = String(result); });
    });
    runtime.ready();
    dispatch(note, 'input', { value: '尚未提交的回访记录' });
    listeners.get('message')!({ data: { kind: 'workbench-refresh' } });
    expect(messages.at(-1)).toMatchObject({ kind: 'request', id: 1, action: 'read-slot', data: { id: 'list_items' } });
    listeners.get('message')!({ data: { kind: 'response', id: 1, ok: true, result: '来自对话的最新事项' } });
    await vi.runOnlyPendingTimersAsync();
    const visible = rendered();
    expect(visible.querySelector('input')?.value).toBe('尚未提交的回访记录');
    expect(visible.querySelector('output')?.textContent).toBe('来自对话的最新事项');
    expect(runtime.document.querySelector('input')).toBe(note);
  });

  it('keeps single and multiple selections, checkboxes, radio groups and editable values in the rendered controls', async () => {
    const runtime = start('<select id="market"><option value="cn">A 股</option><option value="hk">港股</option></select><select id="sectors" multiple><option value="a">A</option><option value="b">B</option><option value="c">C</option></select><input id="enabled" type="checkbox" checked><input id="first" type="radio" name="period" checked><input id="second" type="radio" name="period"><input id="name"><textarea id="note"></textarea>');
    const market = runtime.document.querySelector<HTMLSelectElement>('#market')!;
    const sectors = runtime.document.querySelector<HTMLSelectElement>('#sectors')!;
    const enabled = runtime.document.querySelector<HTMLInputElement>('#enabled')!;
    const changed = vi.fn();
    market.onchange = () => changed(market.value);
    runtime.ready();
    expect(market.value).toBe('cn');
    dispatch(market, 'change', { value: 'hk', selectedIndices: [1] });
    dispatch(sectors, 'change', { value: 'a', selectedIndices: [0, 2] });
    dispatch(enabled, 'change', { value: 'on', checked: false });
    await vi.runOnlyPendingTimersAsync();
    const visible = rendered();
    expect(changed).toHaveBeenCalledExactlyOnceWith('hk');
    expect(visible.querySelector<HTMLSelectElement>('#market')!.value).toBe('hk');
    expect(Array.from(visible.querySelector<HTMLSelectElement>('#sectors')!.selectedOptions, option => option.value)).toEqual(['a', 'c']);
    expect(visible.querySelector<HTMLInputElement>('#enabled')!.checked).toBe(false);
    market.value = 'cn';
    sectors.options[1]!.selected = true;
    enabled.checked = true;
    runtime.document.querySelector<HTMLInputElement>('#second')!.checked = true;
    runtime.document.querySelector<HTMLInputElement>('#name')!.value = '自选股';
    runtime.document.querySelector<HTMLTextAreaElement>('#note')!.value = '观察成交量';
    await vi.runOnlyPendingTimersAsync();
    const edited = rendered();
    expect(edited.querySelector<HTMLSelectElement>('#market')!.value).toBe('cn');
    expect(Array.from(edited.querySelector<HTMLSelectElement>('#sectors')!.selectedOptions, option => option.value)).toEqual(['a', 'b', 'c']);
    expect(edited.querySelector<HTMLInputElement>('#enabled')!.checked).toBe(true);
    expect(edited.querySelector<HTMLInputElement>('#first')!.checked).toBe(false);
    expect(edited.querySelector<HTMLInputElement>('#second')!.checked).toBe(true);
    expect(edited.querySelector<HTMLInputElement>('#name')!.value).toBe('自选股');
    expect(edited.querySelector<HTMLTextAreaElement>('#note')!.value).toBe('观察成交量');
  });

  it('initializes document and window once, keeps onclick handlers and renders timer changes including head styles', async () => {
    const runtime = start('<button id="increment">增加</button><output id="count">0</output>');
    const phases: string[] = [];
    runtime.document.addEventListener('DOMContentLoaded', () => phases.push(`document:${runtime.document.readyState}`));
    runtime.window.addEventListener('DOMContentLoaded', () => phases.push('window:dom'));
    runtime.window.addEventListener('load', () => phases.push(`window:${runtime.document.readyState}`));
    runtime.window.onload = () => phases.push('onload');
    const button = runtime.document.querySelector<HTMLButtonElement>('#increment')!;
    const count = runtime.document.querySelector('#count')!;
    button.onclick = () => { count.textContent = String(Number(count.textContent) + 1); };
    runtime.ready();
    runtime.ready();
    expect(phases).toEqual(['document:interactive', 'window:dom', 'window:complete', 'onload']);
    dispatch(button, 'click', { eventSequence: 8 });
    await vi.runOnlyPendingTimersAsync();
    expect(rendered().querySelector('#count')!.textContent).toBe('1');
    expect(messages.at(-1)).toMatchObject({ kind: 'render', eventSequence: 8 });
    setTimeout(() => {
      const style = runtime.document.createElement('style');
      style.textContent = '#count{color:green}';
      runtime.document.head.append(style);
      count.textContent = '2';
    }, 100);
    await vi.runOnlyPendingTimersAsync();
    await vi.runOnlyPendingTimersAsync();
    expect(rendered().querySelector('#count')!.textContent).toBe('2');
    expect(rendered().querySelector('style')!.textContent).toBe('#count{color:green}');
  });

  it('reports rejected asynchronous card operations to the trusted frame', () => {
    start('<p>卡片</p>');
    const preventDefault = vi.fn();
    listeners.get('unhandledrejection')!({ reason: new Error('数据来源已失效'), preventDefault });
    expect(messages.at(-1)).toEqual({ kind: 'error', message: '数据来源已失效' });
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it('keeps a task request pending while the user spends more than fifteen seconds confirming it', async () => {
    const runtime = start('<p>运行任务</p>');
    const result = runtime.dashboard.submit('task-slot');
    const settled = vi.fn();
    const observation = result.then(settled);
    expect(messages.at(-1)).toMatchObject({ kind: 'request', id: 1, action: 'submit', data: { id: 'task-slot' } });
    await vi.advanceTimersByTimeAsync(16000);
    expect(settled).not.toHaveBeenCalled();
    listeners.get('message')!({ data: { kind: 'response', id: 1, ok: true, result: { run_id: 'accepted-run' } } });
    await expect(result).resolves.toEqual({ run_id: 'accepted-run' });
    await observation;
    expect(settled).toHaveBeenCalledExactlyOnceWith({ run_id: 'accepted-run' });
  });
});
