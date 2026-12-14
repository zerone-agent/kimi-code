import { getClientApi } from '@moonshot-ai/app-client/client';
import { useComposerDraft } from '@moonshot-ai/app-client/composables';
import type { CustomWorkbenchSource, ProjectCustomWorkbench, WorkbenchPreset } from '@moonshot-ai/app-core/api';
import { computed, ref, watch } from 'vue';
import { activeDesk, bindKimiSession, makeSession, openWorkbenchBuilder, securities } from './state';

export type CustomWorkbenchController = ReturnType<typeof useCustomWorkbench>;

export function useCustomWorkbench(props: Readonly<{ workspaceId: string; ready: boolean; preset: WorkbenchPreset; sessionId?: string; refreshKey?: string; source?: CustomWorkbenchSource }>) {
  const drafts = useComposerDraft({ sessionId: () => undefined });
  const workbench = ref<ProjectCustomWorkbench | null>(null);
  const available = ref(false);
  const editing = ref(false);
  const busy = ref(false);
  const error = ref('');
  const revision = computed(() => editing.value ? workbench.value?.draft : workbench.value?.active);

  let refresh = 0;

  async function load(): Promise<void> {
    const request = ++refresh;
    if (!props.ready || !props.workspaceId) return;
    try {
      const current = await getClientApi().getCustomWorkbench(props.workspaceId);
      if (request !== refresh) return;
      workbench.value = current;
      const desk = activeDesk();
      const editor = desk?.workspaceId === props.workspaceId
        ? desk.sessions.find(item => item.kimiSessionId === current?.authoring_session_id && item.kimiSessionId)
        : undefined;
      if (editor) {
        editor.workbenchAuthoring = true;
        if (editor.id === securities.sessionId && !securities.selecting) securities.builder = true;
      }
      available.value = true;
      error.value = '';
    } catch (cause) {
      if (request === refresh) error.value = cause instanceof Error ? cause.message : '无法刷新工作台';
    }
  }

  watch([() => props.workspaceId, () => props.refreshKey, () => props.ready], (values, previous) => {
    if (values[0] !== previous?.[0]) {
      workbench.value = null;
      available.value = false;
      editing.value = false;
      error.value = '';
    }
    void load();
  }, { immediate: true });

  async function act(run: (workspaceId: string) => Promise<void>): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    error.value = '';
    const workspaceId = props.workspaceId;
    try {
      await run(workspaceId);
      if (props.workspaceId === workspaceId) await load();
    } catch (cause) {
      if (props.workspaceId === workspaceId) error.value = cause instanceof Error ? cause.message : '无法更新工作台';
    } finally {
      busy.value = false;
    }
  }

  function derive() {
    return act(async workspaceId => {
      await getClientApi().updateCustomWorkbench(workspaceId, { action: 'derive', preset: props.preset, ...(props.source ? { source: props.source } : {}) });
      const desk = activeDesk();
      if (desk?.workspaceId === workspaceId) delete desk.customWorkbenchSource;
      if (props.workspaceId === workspaceId) editing.value = true;
    });
  }

  function openEditor() {
    return act(async workspaceId => {
      const existing = workbench.value?.authoring_session_id;
      const session = existing ?? (await getClientApi().createSession({ workspaceId, title: '自定义工作台' })).id;
      if (!existing) {
        await getClientApi().updateCustomWorkbench(workspaceId, { action: 'bind_editor', session_id: session });
        drafts.saveDraft(session, '请使用 EditCustomWorkbench 先读取当前工作台版本，再按我的要求修改页签、页面、Skills、Prompts 或工具契约。我的修改要求是：');
      }
      const desk = activeDesk();
      if (desk?.workspaceId !== workspaceId || !securities.builder || securities.selecting) return;
      let target = desk.sessions.find(item => item.kimiSessionId === session && !item.archived);
      if (!target) {
        target = makeSession(desk);
        target.name = '自定义工作台';
        desk.sessions.unshift(target);
        if (!bindKimiSession(target, session)) {
          desk.sessions.splice(desk.sessions.indexOf(target), 1);
          throw new Error('未能关联编辑会话，请从会话列表重试。');
        }
      }
      target.workbenchAuthoring = true;
      openWorkbenchBuilder(desk, target);
    });
  }

  function enable() {
    const expected_revision = workbench.value?.draft.revision;
    if (expected_revision === undefined) return;
    return act(async workspaceId => {
      await getClientApi().updateCustomWorkbench(workspaceId, { action: 'enable', expected_revision });
      if (props.workspaceId === workspaceId) editing.value = false;
    });
  }
  function readRecords(toolId: string, version: number, write?: { request_id: string; values: Record<string, string> }) {
    const sessionId = props.sessionId;
    if (!sessionId) throw new Error('请在项目会话中稍后重试');
    return getClientApi().listCustomWorkbenchRecords(props.workspaceId, { session_id: sessionId, revision: version, tool_id: toolId, ...(write ? { write } : {}) });
  }

  async function readAdvisorSource(source: 'customers' | 'followups' | 'visits') {
    if (props.preset !== 'advisor' || !props.ready) throw new Error('此页签没有投顾资料权限');
    const api = getClientApi();
    switch (source) {
      case 'customers': return api.listAdvisorCustomers(props.workspaceId);
      case 'followups': return api.listAdvisorFollowups(props.workspaceId);
      case 'visits': return api.listAdvisorVisits(props.workspaceId);
    }
  }

  return { workbench, available, editing, busy, error, revision, load, derive, openEditor, enable, readRecords, readAdvisorSource, fromSavedVersion: () => Boolean(props.source) };
}


export function useSavedWorkbenches(projectIds: () => readonly string[], visible: () => boolean) {
  const cards = ref<{ projectId: string; workbench: ProjectCustomWorkbench }[]>([]);
  let request = 0;
  watch([projectIds, visible], async ([ids, shown]) => {
    const current = ++request;
    if (!shown) return;
    const results = await Promise.allSettled(ids.map(async projectId => ({
      projectId, workbench: await getClientApi().getCustomWorkbench(projectId),
    })));
    if (current !== request) return;
    cards.value = results.flatMap(result => {
      if (result.status !== 'fulfilled' || !result.value.workbench) return [];
      return [{ projectId: result.value.projectId, workbench: result.value.workbench }];
    });
  }, { immediate: true });
  return cards;
}
