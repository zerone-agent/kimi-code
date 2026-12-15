import { afterEach, describe, expect, it, vi } from 'vitest';
import { panelLauncherItems, panelLauncherShortcutKeys } from '../../src/renderer/lib/panelLauncher';
import {
  resetAllShortcutBindings,
  setShortcutBinding,
} from '../../src/renderer/composables/useShortcuts';
import { setDebugModeEnabled } from '@moonshot-ai/app-client/trace';
import { formatShortcutText } from '@moonshot-ai/app-core/lib';

function stubPlatform(platform: string): void {
  vi.stubGlobal('navigator', { platform });
}

afterEach(() => {
  resetAllShortcutBindings();
});

const t = (key: string) => key;
const allOpen = { browser: true, btw: true, files: true, dashboard: true };

it('only offers the workbench in a bound conversation', () => {
  expect(panelLauncherItems(allOpen, t).some(item => item.type === 'workbench')).toBe(false);
  const items = panelLauncherItems({ ...allOpen, workbench: true }, t);
  expect(items.filter(item => item.type === 'workbench')).toMatchObject([{ disabled: false, label: 'panel.tabs.workbench' }]);
  expect(items.some(item => item.type === 'files')).toBe(true);
});

describe('panelLauncherShortcutKeys', () => {
  it('renders the resolved macOS glyphs for each launcher entry', () => {
    stubPlatform('MacIntel');
    vi.stubGlobal('kimiDesktop', {});
    expect(formatShortcutText(panelLauncherShortcutKeys('browser'))).toEqual(['⌘', 'T']);
    expect(formatShortcutText(panelLauncherShortcutKeys('btw'))).toEqual(['⌥', '⌘', 'B']);
    expect(formatShortcutText(panelLauncherShortcutKeys('files'))).toEqual(['⇧', '⌘', 'E']);
  });

  it('renders modifier names on non-Apple platforms', () => {
    stubPlatform('Win32');
    vi.stubGlobal('kimiDesktop', {});
    expect(formatShortcutText(panelLauncherShortcutKeys('browser'))).toEqual(['Ctrl', 'T']);
    expect(formatShortcutText(panelLauncherShortcutKeys('btw'))).toEqual(['Alt', 'Ctrl', 'B']);
    expect(formatShortcutText(panelLauncherShortcutKeys('files'))).toEqual(['Shift', 'Ctrl', 'E']);
  });

  it('follows user shortcut overrides', () => {
    stubPlatform('MacIntel');
    vi.stubGlobal('kimiDesktop', {});
    setShortcutBinding('toggleFilesPanel', 'ctrl+shift+j');
    expect(formatShortcutText(panelLauncherShortcutKeys('files'))).toEqual(['⌃', '⇧', 'J']);
  });
});

describe('panelLauncherItems', () => {
  it('offers Changes in project sessions and Terminal only with native support', () => {
    const project = { ...allOpen, diff: true, term: true };
    expect(panelLauncherItems(project, t).map(item => item.type)).toEqual(['diff', 'files', 'dashboard', 'btw']);
    vi.stubGlobal('kimiDesktop', {});
    const items = panelLauncherItems(project, t);
    expect(items.map(item => item.type)).toEqual(['diff', 'browser', 'term', 'files', 'dashboard', 'btw']);
    expect(items.every(item => !item.disabled)).toBe(true);
    expect(panelLauncherItems({ ...project, term: false }, t).some(item => item.type === 'term')).toBe(false);
  });

  it('omits Changes and Terminal even in a bound desktop workbench', () => {
    vi.stubGlobal('kimiDesktop', {});
    const original = panelLauncherItems(allOpen, t);
    const bound = panelLauncherItems({ ...allOpen, workbench: true, diff: true, term: true }, t);
    expect(bound.map(item => item.type)).toEqual(['workbench', 'browser', 'files', 'dashboard', 'btw']);
    expect(bound.slice(1)).toEqual(original);
    expect(bound.every(item => !item.disabled)).toBe(true);
  });

  it('offers changes on the web without desktop browser or terminal actions', () => {
    const bound = panelLauncherItems({ ...allOpen, workbench: true, diff: true, term: true }, t);
    expect(bound.map(item => item.type)).toEqual(['workbench', 'diff', 'files', 'dashboard', 'btw']);
    expect(bound.slice(2)).toEqual(panelLauncherItems(allOpen, t));
    expect(bound.every(item => !item.disabled && item.keys.length === 0)).toBe(true);
    const unavailable = panelLauncherItems({ ...allOpen, workbench: true, diff: false, browser: false }, t);
    expect(unavailable.find(item => item.type === 'diff')?.disabled).toBe(true);
    expect(unavailable.some(item => item.type === 'browser')).toBe(false);
  });

  it('omits Changes and Terminal while preserving the remaining order and availability', () => {
    vi.stubGlobal('kimiDesktop', {});
    const items = panelLauncherItems({ ...allOpen, browser: false }, t);
    expect(items.map((item) => item.type)).toEqual(['browser', 'files', 'dashboard', 'btw']);
    expect(items.map((item) => item.disabled)).toEqual([true, false, false, false]);
    expect(items.map((item) => item.label)).toEqual([
      'panel.tabs.browser',
      'panel.tabs.files',
      'panel.tabs.dashboard',
      'sideChat.title',
    ]);
  });

  it('carries configured shortcut hints without inventing one for the dashboard', () => {
    stubPlatform('MacIntel');
    vi.stubGlobal('kimiDesktop', {});
    const items = panelLauncherItems(allOpen, t);
    expect(items.find(item => item.type === 'dashboard')?.keys).toEqual([]);
    for (const item of items.filter(item => item.type !== 'dashboard')) {
      expect(item.keys.length, item.type).toBeGreaterThan(0);
    }
  });

  it('hides native entries and shortcut hints without the desktop bridge', () => {
    stubPlatform('MacIntel');
    const items = panelLauncherItems(allOpen, t);
    expect(items.map((item) => item.type)).toEqual(['files', 'dashboard', 'btw']);
    expect(items.map((item) => item.disabled)).toEqual([false, false, false]);
    for (const item of items) {
      expect(item.keys, item.type).toEqual([]);
    }
  });

  it('keeps availability flags on the remaining entries without the desktop bridge', () => {
    const items = panelLauncherItems({ ...allOpen, dashboard: false }, t);
    expect(items.map((item) => item.type)).toEqual(['files', 'dashboard', 'btw']);
    expect(items.map((item) => item.disabled)).toEqual([false, true, false]);
  });

  it('lists the inspector last only while debug mode is on', () => {
    vi.stubGlobal('kimiDesktop', {});
    setDebugModeEnabled(true);
    try {
      const items = panelLauncherItems(allOpen, t);
      expect(items.at(-1)).toMatchObject({ type: 'inspector', label: 'panel.tabs.inspector', disabled: false, keys: [] });
    } finally {
      setDebugModeEnabled(false);
    }
    expect(panelLauncherItems(allOpen, t).map((item) => item.type)).not.toContain('inspector');
  });
});
