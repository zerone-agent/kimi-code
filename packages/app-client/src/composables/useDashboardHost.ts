import { computed, ref, watch, type Ref } from 'vue';
import type { Dashboard, DashboardEditTarget } from '@moonshot-ai/app-core/api';
import { getClientApi, getDeviceApi } from '../client/api';
import type { useKimiWebClient } from '../client/useKimiWebClient';
import { workspacesStore } from '../stores/workspaces';
import { useComposerDraft } from './useComposerDraft';

type DashboardConversationClient = Pick<ReturnType<typeof useKimiWebClient>, 'experimentalFlags' | 'openSessionLink'>;

export function useDashboardHost(projectWorkspaceId: Readonly<Ref<string | null | undefined>>, client: DashboardConversationClient) {
  const workspaces = workspacesStore();
  const customError = ref('');
  const openingConversation = ref(false);
  const drafts = useComposerDraft({ sessionId: () => undefined });
  const customHost = computed(() => projectWorkspaceId.value ? workspaces.workspacesView.find(item => item.id === projectWorkspaceId.value)?.hostId : undefined);
  const customApi = computed(() => {
    try { return getDeviceApi(customHost.value).getDashboardApi?.(); }
    catch { return undefined; }
  });
  const remoteCustomEnabled = ref(false);
  watch(customHost, async (hostId, _, cleanup) => {
    remoteCustomEnabled.value = false;
    if (!hostId) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    try {
      const meta = await getDeviceApi(hostId).getMeta({ signal: controller.signal });
      if (!controller.signal.aborted) remoteCustomEnabled.value = meta.experimentalFlags['custom_dashboard'] === true;
    } catch { if (!controller.signal.aborted) remoteCustomEnabled.value = false; }
  }, { immediate: true });
  const customizable = computed(() => (customHost.value ? remoteCustomEnabled.value : client.experimentalFlags.value['custom_dashboard'] === true) && !!customApi.value);
  const executionWorkspaces = computed(() => workspaces.workspacesView.filter(item => item.hostId === customHost.value && workspaces.visibleWorkspaceIds.has(item.id)).map(item => ({ id: item.id, name: item.name })));
  async function modifyDashboard(input: { board: Dashboard; target: DashboardEditTarget }) {
    if (openingConversation.value) return;
    customError.value = '';
    const workspaceId = input.board.execution_workspace_id;
    const api = customApi.value;
    if (!workspaceId || !api) { customError.value = '请先为此看板选择执行项目。'; return; }
    openingConversation.value = true;
    try {
      const clientApi = getClientApi();
      if (!(await clientApi.getWorkspaceTrust(workspaceId)).trusted) throw new Error('请先在项目中完成信任确认，再修改看板。');
      const widget = input.board.widgets.find(item => item.id === input.target.widget_id);
      const text = [
        `看板：${input.board.title}${widget ? `\n修改目标：${widget.title}${input.target.selector ? '（已选元素）' : ''}` : '\n修改目标：整个看板'}`,
        `看板编辑上下文：${JSON.stringify({ dashboard_id: input.board.id, expected_revision: input.board.revision, target: input.target })}`,
        '使用 EditDashboard 工具读取当前看板，再按我的要求修改指定内容并保留其他卡片。需要新的展示时可生成 HTML 卡片，通过 dashboard 宿主桥保存状态和读取已授权数据。不要直接修改磁盘上的看板文件。',
        '我的修改要求：',
      ].join('\n\n');
      const session = await clientApi.createSession({ workspaceId, title: `修改看板 · ${widget?.title ?? input.board.title}` });
      await api.grant(input.board.id, session.id, workspaceId, input.target);
      drafts.saveDraft(session.id, text);
      if (await client.openSessionLink(session.id, 'deep_link') === undefined) throw new Error('聊天草稿已准备好，但未能打开会话，请从会话列表重试。');
    } catch (cause) { customError.value = cause instanceof Error ? cause.message : String(cause); }
    finally { openingConversation.value = false; }
  }
  return { customError, customHost, customApi, customizable, executionWorkspaces, modifyDashboard, openingConversation };
}
