import { describe, expect, it } from 'vitest';
import { validateDashboardHtml } from '#/app/dashboard/dashboardHtml';

describe('custom dashboard publication', () => {
  it('accepts an interactive card with inline assets and the state bridge', () => {
    expect(() => validateDashboardHtml('<button id="save">保存</button><script>document.querySelector("#save").onclick = async () => { await dashboard.saveState({text:"hello"}); };</script>')).not.toThrow();
  });

  it.each([
    '', '<iframe src="about:blank"></iframe>', '<script src="https://example.test/a.js"></script>',
    '<meta http-equiv="refresh" content="0;url=https://example.test">', '<a href="javascript:alert(1)">link</a>',
    '<script>const value = ;</script>', '<script type="module">export const value = 1;</script>',
    '<button onclick="const =">save</button>',
  ])('rejects unsupported or broken content before replacing the saved revision: %s', html => {
    expect(() => validateDashboardHtml(html)).toThrow();
  });
});
