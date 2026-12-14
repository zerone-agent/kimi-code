// @vitest-environment jsdom
import type { CustomWorkbenchVersion } from '@moonshot-ai/app-core/api';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import WorkbenchLayoutEditor from '../../src/renderer/securities/WorkbenchLayoutEditor.vue';

let app: App;

function mountEditor(tabs: CustomWorkbenchVersion['definition']['tabs']) {
  const revision = ref<CustomWorkbenchVersion>({
    revision: 3,
    definition: {
      title: '回访工作台', web: '<main>概览</main>', system_prompt: '', tools: [], skills: [], collections: [],
      ...(tabs ? { tabs } : {}),
    },
  });
  const save = vi.fn();
  const close = vi.fn();
  const busy = ref(false);
  const nativeTabs = [{ id: 'customers', label: '客户资料' }, { id: 'advisor-todos', label: '待办' }];
  app = createApp({
    render: () => h(WorkbenchLayoutEditor, {
      revision: revision.value, nativeTabs, busy: busy.value, error: '', onSave: save, onClose: close,
    }),
  }).use(createKimiI18n({ locale: 'zh' }));
  app.mount(document.createElement('div'));
  return { revision, save, close, busy };
}

function button(name: string) {
  const target = [...document.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name);
  expect(target, name).toBeDefined();
  return target!;
}

function field(label: string) {
  return document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
}

function enter(label: string, value: string) {
  const input = field(label);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

afterEach(() => app.unmount());

describe('工作台布局编辑', () => {
  it('通过键盘和按钮调整默认页，改名、隐藏和恢复后只提交有序的页签标识与名称', async () => {
    const pages = [{ id: 'customers', label: '客户资料' }, { id: 'notes', label: '速记', web: '<main>速记</main>' }];
    const { save, revision } = mountEditor(pages);
    expect(button('保存草稿').disabled).toBe(true);
    enter('工作台名称', ' 投顾回访 ');
    enter('第 2 个页签名称', '回访速记');
    field('第 2 个页签名称').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true }));
    await nextTick();
    expect(field('第 1 个页签名称').value).toBe('回访速记');
    expect(button('上移回访速记').disabled).toBe(true);
    button('隐藏回访速记').click();
    await nextTick();
    expect(document.querySelector('[role="status"]')?.textContent).toContain('重新生成');
    button('添加回访速记').click();
    button('添加待办').click();
    await nextTick();
    expect(document.querySelector('[role="status"]')).toBeNull();
    button('上移待办').click();
    await nextTick();
    expect(revision.value.definition.tabs).toEqual(pages);
    expect(revision.value.definition.title).toBe('回访工作台');
    expect(save).not.toHaveBeenCalled();
    button('保存草稿').click();
    expect(save).toHaveBeenCalledExactlyOnceWith({
      expected_revision: 3, title: '投顾回访',
      tabs: [{ id: 'notes', label: '回访速记' }, { id: 'advisor-todos', label: '待办' }, { id: 'customers', label: '客户资料' }],
    });
  });

  it('兼容旧版概览，在其他会话更新后阻止覆盖，重新载入才允许保存', async () => {
    const { revision, save, busy } = mountEditor(undefined);
    expect(field('第 1 个页签名称').value).toBe('回访工作台');
    enter('工作台名称', '本次修改');
    revision.value = { revision: 4, definition: { ...revision.value.definition, title: '新版本' } };
    await nextTick();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('版本 4');
    expect(field('工作台名称').value).toBe('本次修改');
    expect(button('保存草稿').disabled).toBe(true);
    button('重新载入').click();
    await nextTick();
    expect(field('工作台名称').value).toBe('新版本');
    enter('第 1 个页签名称', '速记');
    await nextTick();
    button('保存草稿').click();
    busy.value = true;
    await nextTick();
    expect(button('保存草稿').disabled).toBe(true);
    expect(save).toHaveBeenCalledExactlyOnceWith({ expected_revision: 4, title: '新版本', tabs: [{ id: 'overview', label: '速记' }] });
  });

  it('未保留页签或名称为空时提示用户，取消不提交', async () => {
    const { close, save } = mountEditor([]);
    expect(button('保存草稿').disabled).toBe(true);
    button('添加待办').click();
    await nextTick();
    enter('第 1 个页签名称', '   ');
    await nextTick();
    expect(button('保存草稿').disabled).toBe(true);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('页签');
    enter('第 1 个页签名称', '新待办');
    enter('工作台名称', '  ');
    await nextTick();
    expect(button('保存草稿').disabled).toBe(true);
    button('取消').click();
    expect(close).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
});
