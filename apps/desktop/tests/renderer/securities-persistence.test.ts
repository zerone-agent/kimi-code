// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import type { AppSession, AppWorkspace, UpdateSessionInput } from '@moonshot-ai/app-core/api';
import { restoreWorkbenches, useWorkbenchPersistence } from '../../src/renderer/securities/persistence';
import { bindKimiSession, newSession, securities } from '../../src/renderer/securities/state';

function setup(name = '证券分析师工作台') {
  const workspace: AppWorkspace = {
    id: 'project', kind: 'managed', root: '/home/example/Kimi证券工作台/operation', name,
    additionalDirs: [], sessionCount: 1,
  };
  const anchor: AppSession = {
    cwd: workspace.root, title: '新对话', model: '', busy: false, messageCount: 0,
    createdAt: '2026-12-11T00:00:00Z', updatedAt: '2026-12-12T00:00:00Z',
    usage: {
      inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0,
      totalCostUsd: 0, contextLimit: 0, contextTokens: 0, turnCount: 0,
    },
    id: 'anchor', workspaceId: workspace.id, workbenchCreationId: 'operation',
    metadata: { workbench_creation_id: 'operation', unrelated: 'keep' }, archived: false,
  };
  const sessions = [anchor];
  const api = {
    listWorkspaces: vi.fn(async () => [workspace]),
    getFsHome: async () => ({ home: '/home/example', recentRoots: [] }),
    listSessions: vi.fn(async () => ({ items: sessions, total: sessions.length, nextPageToken: null as string | null, hasMore: false })),
    getSession: vi.fn(async () => anchor),
    migrateAdvisorWorkbench: vi.fn(async (_id: string, _anchorId: string) => {
      workspace.securitiesWorkbenchRole = 'advisor';
      return workspace;
    }),
    updateSession: vi.fn(async (_id: string, input: UpdateSessionInput) => {
      anchor.metadata = input.metadata;
      return { session: anchor };
    }),
  };
  const warn = vi.fn();
  return { api, workspace, anchor, sessions, warn, restore: () => restoreWorkbenches(api, () => true, warn) };
}

function emptyBrowser() {
  Object.assign(securities, { active: false, selecting: false, defaultDeskId: undefined, desks: [], expanded: [], deskId: '', sessionId: '' });
  localStorage.clear();
  sessionStorage.clear();
}

beforeEach(emptyBrowser);

describe('按真实项目恢复证券工作台', () => {
  it.each([
    ['证券分析师工作台', 'research', 'industry'],
    ['投资顾问工作台', 'advisor', 'followups'],
    ['投行项目经理工作台', 'banking', 'project'],
    ['机构销售工作台', 'sales', 'reports'],
  ])('从空浏览器还原%s，迁移一次并保留本机草稿', async (name, role, tab) => {
    const { api, restore, anchor } = setup(name);
    await restore();
    const desk = securities.desks[0]!;
    expect(desk).toMatchObject({ role, name, workspaceId: 'project', sessions: [{ tab, kimiSessionId: 'anchor' }] });
    expect(anchor.metadata).toEqual({ unrelated: 'keep', workbench_creation_id: 'operation', securities_workbench: { version: 1, role } });
    desk.sessions[0]!.draft = '未保存的修改';
    await restore();
    expect(securities.desks).toHaveLength(1);
    expect(securities.desks[0]!.sessions[0]!.draft).toBe('未保存的修改');
    expect(api.updateSession).toHaveBeenCalledTimes(1);
    expect(api.migrateAdvisorWorkbench.mock.calls).toEqual(role === 'advisor' ? [['project', 'anchor']] : []);
    expect(desk.advisorProjectReady).toBe(role === 'advisor');
  });

  it('迁移失败时保留可访问的原工作台并在下次恢复重试', async () => {
    const { api, restore, warn } = setup('投资顾问工作台');
    api.migrateAdvisorWorkbench.mockRejectedValueOnce(new Error('network error'));
    await restore();
    const desk = securities.desks[0]!;
    expect(desk.sessions[0]?.kimiSessionId).toBe('anchor');
    expect(desk.advisorProjectReady).toBe(false);
    desk.sessions[0]!.draft = '原草稿';
    expect(warn).toHaveBeenCalled();
    await restore();
    expect(desk.advisorProjectReady).toBe(true);
    expect(desk.sessions[0]?.draft).toBe('原草稿');
  });

  it('恢复默认工作台时保留空白面板和初始会话', async () => {
    const { anchor, restore } = setup('默认工作台');
    anchor.metadata = { securities_workbench: { version: 1, role: 'research', blank: true } };
    await restore();
    expect(securities.desks).toMatchObject([{
      name: '默认工作台', blank: true, sessions: [{ kimiSessionId: anchor.id }],
    }]);
  });

  it('默认工作台冷恢复时跳过最近编辑的构建者会话', async () => {
    const { sessions, anchor, restore } = setup();
    anchor.metadata = { securities_workbench: {
      version: 1, role: 'research', defaultAt: 1,
      sessions: { editor: { customer: '', name: '构建者', archived: false, workbenchAuthoring: true } },
    } };
    sessions.push({ ...anchor, id: 'editor', workbenchCreationId: undefined, updatedAt: '2026-12-14T00:00:00Z' });
    await restore();
    expect(securities.desks[0]?.sessions.find(item => item.id === securities.sessionId)?.kimiSessionId).toBe('anchor');
    expect(securities.builder).toBe(false);
  });

  it('恢复期间打开普通项目时仍加载默认工作台，但不切走项目', async () => {
    const { api, anchor, warn } = setup();
    anchor.metadata = { securities_workbench: { version: 1, role: 'research', defaultAt: 1 } };
    let onHome = true;
    const restoring = restoreWorkbenches(api, () => true, warn, () => onHome);
    onHome = false;
    await restoring;
    expect(securities.desks).toHaveLength(1);
    expect(securities.defaultDeskId).toBe(securities.desks[0]!.id);
    expect(securities.active).toBe(false);
    expect(securities.sessionId).toBe('');
  });

  it('Windows 重启后恢复同一工作台，但不接纳相邻目录或不符的创建标记', async () => {
    const { api, workspace, anchor, restore } = setup();
    api.getFsHome = async () => ({ home: 'C:\\Users\\example', recentRoots: [] });
    workspace.root = 'C:/Users/example/Kimi证券工作台副本/operation';
    await restore();
    expect(api.listSessions).not.toHaveBeenCalled();
    workspace.root = 'C:/Users/example/Kimi证券工作台/operation';
    anchor.cwd = workspace.root;
    anchor.workbenchCreationId = 'other';
    await restore();
    expect(securities.desks).toHaveLength(0);
    anchor.workbenchCreationId = 'operation';
    await restore();
    expect(securities.desks).toMatchObject([{ workspaceId: workspace.id, workspaceRoot: workspace.root }]);
    const desk = securities.desks[0]!;
    desk.workspaceRoot = workspace.root.replaceAll('/', '\\');
    await restore();
    expect(securities.desks).toHaveLength(1);
    expect(desk.workspaceRoot).toBe(workspace.root);
  });

  it('跳过普通项目、创建标记不符、归属不符以及未知岗位', async () => {
    const { api, workspace, anchor, restore } = setup();
    const root = workspace.root;
    workspace.root = '/other/operation';
    await restore();
    expect(api.listSessions).not.toHaveBeenCalled();
    workspace.root = root;
    anchor.workbenchCreationId = 'wrong';
    await restore();
    anchor.workbenchCreationId = 'operation';
    anchor.workspaceId = 'other';
    await restore();
    anchor.workspaceId = workspace.id;
    workspace.name = '其他项目';
    await restore();
    expect(securities.desks).toEqual([]);
    expect(api.updateSession).not.toHaveBeenCalled();
  });

  it('分页定位首会话，只带回有映射的本项目会话', async () => {
    const { api, anchor, restore } = setup('自定义名');
    anchor.metadata!.securities_workbench = {
      version: 1, role: 'advisor',
      sessions: { second: { name: '第二次回访', customer: '王女士', archived: true } },
    };
    const second = { ...anchor, id: 'second', metadata: undefined, workbenchCreationId: undefined };
    api.listSessions.mockResolvedValueOnce({
      items: [second, { ...second, id: 'ordinary' }], total: 3, nextPageToken: 'more', hasMore: true,
    });
    await restore();
    expect(api.listSessions).toHaveBeenLastCalledWith(expect.objectContaining({ pageToken: 'more', archived: 'all' }));
    const rows = securities.desks[0]!.sessions;
    expect(rows).toHaveLength(2);
    expect(rows.find(item => item.kimiSessionId === 'second')).toMatchObject({ customer: '王女士', archived: true });
    expect(rows.find(item => item.kimiSessionId === 'anchor')?.isGeneralHome).toBe(true);
  });

  it('保存岗位、默认、名称和客户分组，换浏览器恢复，不上传未发送的草稿', async () => {
    const { api, anchor, sessions, warn, restore } = setup('投资顾问工作台');
    const scope = effectScope();
    try {
      scope.run(() => useWorkbenchPersistence(api, ref(true), warn));
      await vi.waitFor(() => expect(securities.desks).toHaveLength(1));
      const desk = securities.desks[0]!;
      desk.name = '客户服务';
      desk.heatmap = false;
      securities.defaultDeskId = desk.id;
      const draft = newSession(desk, '王女士');
      draft.draft = '私人草稿';
      draft.runtimeWorkbenchId = 'enabled';
      sessions.push({ ...anchor, id: 'second', metadata: undefined, workbenchCreationId: undefined });
      expect(bindKimiSession(draft, 'second')).toBe(true);
      await nextTick();
      await vi.waitFor(() => expect(anchor.metadata?.securities_workbench).toMatchObject({
        name: '客户服务', defaultAt: expect.any(Number), heatmap: false,
        sessions: { second: { customer: '王女士', runtimeWorkbenchId: 'enabled' } },
      }));
      expect(JSON.stringify(anchor.metadata)).not.toContain('私人草稿');
      expect(warn).not.toHaveBeenCalled();
    } finally {
      scope.stop();
    }
    emptyBrowser();
    await restore();
    const restored = securities.desks[0]!;
    expect(restored).toMatchObject({ role: 'advisor', name: '客户服务', heatmap: false });
    expect(restored.id).toBe(securities.defaultDeskId);
    expect(restored.sessions.find(item => item.customer === '王女士')).toMatchObject({ kimiSessionId: 'second', runtimeWorkbenchId: 'enabled' });
  });

  it('保存中断保留本地修改，重连后重新读取元数据并补写', async () => {
    const { api, anchor, warn } = setup();
    const scope = effectScope();
    const connected = ref(true);
    try {
      scope.run(() => useWorkbenchPersistence(api, connected, warn));
      await vi.waitFor(() => expect(securities.desks).toHaveLength(1));
      api.updateSession.mockRejectedValueOnce(new Error('offline'));
      securities.desks[0]!.heatmap = false;
      await vi.waitFor(() => expect(warn).toHaveBeenCalled());
      expect(securities.desks[0]!.binding?.pending?.heatmap).toBe(false);
      connected.value = false;
      await nextTick();
      anchor.metadata!.other = 'another client';
      connected.value = true;
      await vi.waitFor(() => expect(securities.desks[0]!.binding?.pending).toBeUndefined());
      expect(anchor.metadata).toMatchObject({ other: 'another client', securities_workbench: { heatmap: false } });
    } finally {
      scope.stop();
    }
  });

  it('跳过未来版本，保留本地记录和服务端自定义字段', async () => {
    const { api, anchor, restore, warn } = setup();
    await restore();
    const id = securities.desks[0]!.id;
    anchor.metadata!.securities_workbench = { version: 2, role: 'sales' };
    await restore();
    expect(warn).toHaveBeenCalled();
    expect(api.updateSession).toHaveBeenCalledTimes(1);
    expect(securities.desks[0]!.id).toBe(id);
  });
});
