import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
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
