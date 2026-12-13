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
  vi.stubGlobal('onload', null);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(html: string) {
  return installDashboardWorker(parseHTML as unknown as Parameters<typeof installDashboardWorker>[0], html, widgetConfigSchema.parse({}));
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
