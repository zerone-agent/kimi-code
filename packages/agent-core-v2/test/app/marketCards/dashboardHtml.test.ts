import { Script } from 'node:vm';
import { Event, parseHTML } from 'linkedom';
import { describe, expect, it, vi } from 'vitest';
import { applyWorkbenchPatch, workbenchPreset } from '#/app/custom-workbench/customWorkbenchManifest';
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

it('keeps long generated records within the sandbox render limit and pages through every entry newest first', async () => {
  const fields = Array.from({ length: 12 }, (_, i) => ({ id: 'note' + i, label: '备注' + i, required: true }));
  const form = applyWorkbenchPatch(workbenchPreset('advisor'), { record_form: { id: 'notes', label: '速记', fields } });
  const { document } = parseHTML(`<html><body>${form.tabs?.[0]?.web}</body></html>`);
  const script = new Script(document.querySelector('script')!.textContent!);
  const records = Array.from({ length: 21 }, (_, index) => ({
    values: Object.fromEntries(fields.map(field => [field.id, field.id === 'note0' ? '【' + index + '】' : '&'.repeat(4000)])),
  }));
  await script.runInNewContext({ document, dashboard: { readSlot: () => records.slice() } });
  const next = document.getElementById('next')!;
  const entries: string[] = [];
  for (let page = 0; page < records.length; page++) {
    expect(document.body.innerHTML.length).toBeLessThan(1_000_000);
    entries.push(...document.getElementById('items')!.textContent!.match(/【\d+】/gu) ?? []);
    if (next.hasAttribute('disabled')) break;
    next.dispatchEvent(new Event('click'));
  }
  expect(entries).toEqual(records.map((_, index) => '【' + index + '】').toReversed());
  document.getElementById('previous')!.dispatchEvent(new Event('click'));
  expect(document.getElementById('items')!.textContent).not.toContain('【0】');
  records.push({ values: { note0: '最新记录' } });
  document.dispatchEvent(new Event('workbench-refresh'));
  await vi.waitFor(() => expect(document.getElementById('items')!.textContent).toContain('最新记录'));
  expect(document.getElementById('previous')!.hasAttribute('disabled')).toBe(true);
});
