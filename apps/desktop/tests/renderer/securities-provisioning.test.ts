// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSession, AppWorkspace, KimiWebApi } from '@moonshot-ai/app-core/api';
import { copyWorkbenchDraft, provisionKey, provisionWorkbench, readPendingProvision, resolveLegacyWorkbench, type ProvisionPort } from '../../src/renderer/securities/provisioning';

const input = { id: 'test-operation-1', role: 'research' as const, name: '测试工作台' };
const root = '/home/example/Kimi证券工作台/test-operation-1';
const workspace = { id: 'project-1', root, name: input.name } as AppWorkspace;
const session = { id: 'session-1', workspaceId: workspace.id, title: '', workbenchCreationId: input.id } as AppSession;

function setup() {
  const api = {
    getFsHome: vi.fn().mockResolvedValue({ home: '/home/example', recentRoots: [] }),
    mkdirFs: vi.fn().mockResolvedValue({ path: '' }),
    addWorkspace: vi.fn().mockResolvedValue(workspace),
    createSession: vi.fn().mockResolvedValue(session),
    listSessions: vi.fn().mockResolvedValue({ items: [session], nextPageToken: null }),
    getSession: vi.fn().mockResolvedValue(session),
  };
  const port: ProvisionPort = { storage: localStorage, api: api as unknown as KimiWebApi, onWorkspace: vi.fn(), onSession: vi.fn() };
  return { port, api };
}

beforeEach(() => localStorage.clear());

describe('工作台创建与恢复', () => {
  it('按专属目录、项目和真实会话的顺序创建并记录关联', async () => {
    const { port, api } = setup();
    const result = await provisionWorkbench(port, input);
    expect(result).toMatchObject({ stage: 'ready', root, workspaceId: workspace.id, sessionId: session.id });
    expect(api.mkdirFs.mock.calls.map(([path]) => path)).toEqual(['/home/example/Kimi证券工作台', root]);
    expect(api.addWorkspace).toHaveBeenCalledWith({ root, name: input.name, idempotencyKey: input.id, securitiesWorkbenchRole: input.role });
    expect(api.createSession).toHaveBeenCalledWith({ workspaceId: workspace.id, cwd: root, metadata: { workbench_creation_id: input.id, securities_workbench: { version: 1, role: input.role } } });
    expect(readPendingProvision(localStorage)).toMatchObject({ stage: 'ready', sessionId: session.id });
  });

  it('接受 Windows 项目返回的正斜杠目录并用它创建工作台会话', async () => {
    const { port, api } = setup();
    const home = 'C:/Users/example';
    const serverRoot = `${home}/Kimi证券工作台/${input.id}`;
    api.getFsHome.mockResolvedValue({ home, recentRoots: [] });
    api.addWorkspace.mockResolvedValue({ ...workspace, root: serverRoot });
    const result = await provisionWorkbench(port, input);
    expect(result.root).toBe(serverRoot);
    expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({ cwd: serverRoot }));
    expect(readPendingProvision(localStorage)?.root).toBe(serverRoot);
  });

  it.each([
    ['C:/Users/example', 'D:/Users/example/Kimi证券工作台/test-operation-1'],
    ['/home/example', '/home/Example/Kimi证券工作台/test-operation-1'],
  ])('工作台目录与注册结果不一致时停止创建会话 %s', async (home, otherRoot) => {
    const { port, api } = setup();
    api.getFsHome.mockResolvedValue({ home, recentRoots: [] });
    api.addWorkspace.mockResolvedValue({ ...workspace, root: otherRoot });
    await expect(provisionWorkbench(port, input)).rejects.toThrow('创建的项目目录与预期不一致');
    expect(api.createSession).not.toHaveBeenCalled();
    expect(readPendingProvision(localStorage)?.stage).toBe('project');
  });

  it('保留服务端确认的投顾角色，即使初始会话创建需要恢复', async () => {
    const { port, api } = setup();
    api.addWorkspace.mockResolvedValue({ ...workspace, securitiesWorkbenchRole: 'advisor' });
    api.createSession.mockRejectedValueOnce(new Error('连接中断'));
    const advisor = { ...input, role: 'advisor' as const };
    await expect(provisionWorkbench(port, advisor)).rejects.toThrow('连接中断');
    expect(readPendingProvision(localStorage)?.advisorProjectReady).toBe(true);
    const recovered = await provisionWorkbench(port, advisor);
    expect(recovered.advisorProjectReady).toBe(true);
  });

  it('为默认工作台创建真实会话，并保存空白面板标记供恢复', async () => {
    const { port, api } = setup();
    await provisionWorkbench(port, { ...input, name: '默认工作台', blank: true });
    expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({
      metadata: { workbench_creation_id: input.id, securities_workbench: { version: 1, role: input.role, blank: true } },
    }));
    expect(readPendingProvision(localStorage)?.blank).toBe(true);
  });

  it('会话创建响应丢失后通过项目和元数据恢复，不重复创建', async () => {
    const { port, api } = setup();
    api.createSession.mockRejectedValueOnce(new Error('连接中断'));
    await expect(provisionWorkbench(port, input)).rejects.toThrow('连接中断');
    expect(readPendingProvision(localStorage)?.stage).toBe('session-pending');
    const recovered = await provisionWorkbench(port, input);
    expect(recovered.sessionId).toBe(session.id);
    expect(api.createSession).toHaveBeenCalledTimes(1);
    expect(api.addWorkspace).toHaveBeenCalledTimes(1);
  });

  it('会话创建结果不明确时保留记录，不盲目重试', async () => {
    const { port, api } = setup();
    api.createSession.mockRejectedValueOnce(new Error('连接中断'));
    await expect(provisionWorkbench(port, input)).rejects.toThrow();
    api.listSessions.mockResolvedValueOnce({ items: [], nextPageToken: null });
    await expect(provisionWorkbench(port, input)).rejects.toThrow('创建结果尚不明确');
    expect(api.createSession).toHaveBeenCalledTimes(1);
    expect(readPendingProvision(localStorage)?.stage).toBe('session-pending');
  });

  it('项目注册响应失败后使用同一幂等键恢复，不创建第二个目录', async () => {
    const { port, api } = setup();
    api.addWorkspace.mockRejectedValueOnce(new Error('注册中断'));
    await expect(provisionWorkbench(port, input)).rejects.toThrow('注册中断');
    expect(readPendingProvision(localStorage)?.stage).toBe('project');
    await provisionWorkbench(port, input);
    expect(api.mkdirFs).toHaveBeenCalledTimes(2);
    expect(api.addWorkspace).toHaveBeenCalledTimes(2);
    expect(api.addWorkspace.mock.calls[0]).toEqual(api.addWorkspace.mock.calls[1]);
  });

  it('真实会话不属于目标项目时不标记创建成功', async () => {
    const { port, api } = setup();
    api.createSession.mockResolvedValueOnce({ ...session, workspaceId: 'wrong-project' });
    await expect(provisionWorkbench(port, input)).rejects.toThrow('项目与工作台不一致');
    expect(readPendingProvision(localStorage)?.stage).toBe('session-pending');
    expect(port.onSession).not.toHaveBeenCalled();
  });

  it('浏览器不能保存创建记录时不创建目录或项目', async () => {
    const { port, api } = setup();
    port.storage = { getItem: () => null, setItem: () => { throw new Error('存储不可用'); }, removeItem: () => {} };
    await expect(provisionWorkbench(port, input)).rejects.toThrow('存储不可用');
    expect(api.mkdirFs).not.toHaveBeenCalled();
    expect(api.addWorkspace).not.toHaveBeenCalled();
  });

  it('已有未完成操作时阻止另一项覆盖恢复记录', async () => {
    const { port, api } = setup();
    localStorage.setItem(provisionKey, JSON.stringify({ ...input, stage: 'project', root }));
    await expect(provisionWorkbench(port, { ...input, id: 'other-operation' })).rejects.toThrow('尚未完成');
    expect(api.addWorkspace).not.toHaveBeenCalled();
    expect(readPendingProvision(localStorage)?.id).toBe(input.id);
  });
});

describe('旧工作台的项目归属', () => {
  it('所有真实会话属于同一项目时返回该项目', async () => {
    const api = { getSession: vi.fn().mockResolvedValue(session), listWorkspaces: vi.fn().mockResolvedValue([workspace]) };
    await expect(resolveLegacyWorkbench(api, ['one', 'two'])).resolves.toEqual(workspace);
  });

  it('会话分属不同项目时拒绝推断项目', async () => {
    const api = { getSession: vi.fn().mockResolvedValueOnce(session).mockResolvedValueOnce({ ...session, workspaceId: 'other' }), listWorkspaces: vi.fn() };
    await expect(resolveLegacyWorkbench(api, ['one', 'two'])).rejects.toThrow('不同项目');
    expect(api.listWorkspaces).not.toHaveBeenCalled();
  });

  it('只有未绑定草稿时保留原状态并提示先绑定', async () => {
    const api = { getSession: vi.fn(), listWorkspaces: vi.fn() };
    await expect(resolveLegacyWorkbench(api, [])).rejects.toThrow('原草稿已保留');
    expect(api.getSession).not.toHaveBeenCalled();
  });
});

describe('旧会话输入缓存绑定', () => {
  it('复制旧草稿和附件缓存到真实会话，保留原记录', () => {
    localStorage.setItem('kimi-web.draft.securities:old', 'draft');
    localStorage.setItem('kimi-web.draft-atts.securities:old', 'attachments');
    copyWorkbenchDraft(localStorage, 'old', 'session-new');
    expect(localStorage.getItem('kimi-web.draft.session-new')).toBe('draft');
    expect(localStorage.getItem('kimi-web.draft-atts.session-new')).toBe('attachments');
    expect(localStorage.getItem('kimi-web.draft.securities:old')).toBe('draft');
  });

  it('目标已有不同草稿时停止，不覆盖目标或删除来源', () => {
    localStorage.setItem('kimi-web.draft.securities:old', 'draft');
    localStorage.setItem('kimi-web.draft.session-new', 'other');
    expect(() => copyWorkbenchDraft(localStorage, 'old', 'session-new')).toThrow('已有不同');
    expect(localStorage.getItem('kimi-web.draft.session-new')).toBe('other');
    expect(localStorage.getItem('kimi-web.draft.securities:old')).toBe('draft');
  });
});
