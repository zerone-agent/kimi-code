import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { dashboardSandboxDocument, isDashboardBridgeMessage, sanitizeDashboardMarkup } from '../src/lib/dashboardSandbox';
import { widgetConfigSchema } from '../src/api/dashboard';

describe('dashboard sandbox document', () => {
  it('places the restrictive policy and bridge before user content without interpreting config as markup', () => {
    const config = widgetConfigSchema.parse({ text: '</script><img src="https://example.test/private">' });
    const source = dashboardSandboxDocument('<button>Save</button>', 'a-channel', config);
    const document = new JSDOM(source).window.document;
    const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content');
    expect(policy).toContain("connect-src 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).not.toContain('unsafe-eval');
    expect(document.querySelectorAll('script')).toHaveLength(1);
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).toContain('Save');
  });

  it('accepts only messages for this runtime version and instance', () => {
    expect(isDashboardBridgeMessage({ version: 1, channel: 'one', action: 'save-state', id: 1 }, 'one')).toBe(true);
    for (const input of [null, { version: 2, channel: 'one', action: 'save-state' }, { version: 1, channel: 'other', action: 'read-state' }, { version: 1, channel: 'one', action: 'read-state', id: -1 }]) {
      expect(isDashboardBridgeMessage(input, 'one')).toBe(false);
    }
  });

  function testFrame(html: string) {
    const postMessage = vi.fn();
    let render!: (focus?: string) => void;
    const source = dashboardSandboxDocument(html, 'instance', widgetConfigSchema.parse({}));
    const { window } = new JSDOM(source, {
      runScripts: 'dangerously',
      beforeParse(view) {
        view.URL.createObjectURL = () => 'blob:test';
        view.URL.revokeObjectURL = () => {};
        Object.defineProperty(view, 'Worker', { value: class extends view.EventTarget {
          constructor() {
            super();
            render = focus => { this.dispatchEvent(new view.MessageEvent('message', { data: { kind: 'render', html, focus } })); };
          }
          postMessage = postMessage;
        } });
      },
    });
    return { window, postMessage, render };
  }

  it('preserves workbench form constraints and follows focus requests in the rendered frame', () => {
    const { window, postMessage, render } = testFrame('<form data-dashboard-node="1"><input required maxlength="24" data-dashboard-node="2"><button data-dashboard-node="3">保存</button><p hidden>已保存</p></form>');
    try {
      const button = window.document.querySelector('button')!;
      button.focus();
      button.click();
      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'click', submitForm: false }));
      render('2');
      const input = window.document.querySelector('input')!;
      expect(input.maxLength).toBe(24);
      expect(window.document.querySelector('p')?.hidden).toBe(true);
      expect(window.document.activeElement).toBe(input);
      input.value = '样例';
      window.document.querySelector('button')!.click();
      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'click', submitForm: true }));
    } finally {
      window.close();
    }
  });

  it('forwards submit controls to the isolated worker without relying on native form navigation', () => {
    const { window, postMessage } = testFrame('<form data-dashboard-node="1"><input data-dashboard-node="2"><button data-dashboard-node="3"><span data-dashboard-node="4">Save</span></button><button type="button" data-dashboard-node="5">Other</button></form>');
    try {
      const input = window.document.querySelector('input')!;
      const send = window.document.querySelector('span')!;
      const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
      send.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
      expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ node: '4', type: 'click', submitForm: true }));
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ node: '2', type: 'keydown', submitForm: true }));
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      window.document.querySelector('button[type=button]')!.click();
      expect(postMessage.mock.calls.slice(2).some(([event]) => event.submitForm)).toBe(false);
    } finally {
      window.close();
    }
  });

  it('only forwards a payload-free workbench refresh from the current parent channel', () => {
    const { window, postMessage } = testFrame('<input>');
    try {
      const data = { version: 1, action: 'workbench-refresh', channel: 'instance' };
      window.dispatchEvent(new window.MessageEvent('message', { data }));
      for (const change of [{ version: 2 }, { channel: 'previous' }, { id: 2 }, { action: 'other' }]) {
        window.dispatchEvent(new window.MessageEvent('message', { source: window.parent, data: { ...data, ...change } }));
      }
      expect(postMessage).not.toHaveBeenCalled();
      window.dispatchEvent(new window.MessageEvent('message', { source: window.parent, data: { ...data, extra: 'private' } }));
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'workbench-refresh' });
    } finally {
      window.close();
    }
  });

  it('uses a validated host nonce for the trusted frame script without allowing arbitrary scripts', () => {
    const config = widgetConfigSchema.parse({});
    for (const [provided, expected] of [['SG9zdC9ub25jZSs=', 'SG9zdC9ub25jZSs='], ['invalid nonce', btoa('instance').replaceAll('=', '')]]) {
      const document = new JSDOM(dashboardSandboxDocument('<p>卡片</p>', 'instance', config, provided)).window.document;
      const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!;
      expect(document.querySelector('script')!.getAttribute('nonce')).toBe(expected);
      expect(policy.split(';').find(directive => directive.trim().startsWith('script-src'))?.trim()).toBe(`script-src 'nonce-${expected}' blob:`);
      expect(policy).not.toContain('unsafe-eval');
      expect(policy).not.toContain('*');
    }
  });

  it('preserves visible form submission feedback', () => {
    const document = new JSDOM().window.document;
    const content = sanitizeDashboardMarkup(document, '<form><output id="status" aria-live="polite">已保存</output></form>');
    expect(content.querySelector('output')?.textContent).toBe('已保存');
    expect(content.querySelector('output')?.getAttribute('aria-live')).toBe('polite');
  });

  it('renders semantic controls and SVG while removing navigation and executable markup from every update', () => {
    const document = new JSDOM().window.document;
    const content = sanitizeDashboardMarkup(document, '<div><input aria-label="Note"><button onclick="navigate()">Save</button><svg viewBox="0 0 10 10"><path d="M0 0L10 10" stroke="red"/><use href="#line"/></svg><script>navigate()</script><meta http-equiv="refresh" content="0;url=https://example.test"><iframe srcdoc="unsafe"></iframe><a href="https://example.test" ping="https://example.test">Open</a><img src="https://example.test" onerror="navigate()"><svg><foreignObject><input></foreignObject><animate attributeName="href" to="https://example.test"/></svg></div>');
    expect(content.querySelector('input')?.getAttribute('aria-label')).toBe('Note');
    expect(content.querySelector('path')?.getAttribute('d')).toBe('M0 0L10 10');
    expect(content.querySelector('use')?.getAttribute('href')).toBe('#line');
    expect(content.querySelector('script, meta, iframe, foreignObject, animate')).toBeNull();
    expect(content.querySelector('button')?.hasAttribute('onclick')).toBe(false);
    expect(content.querySelector('a')?.getAttributeNames()).toEqual([]);
    expect(content.querySelector('img')?.getAttributeNames()).toEqual([]);
  });
});
