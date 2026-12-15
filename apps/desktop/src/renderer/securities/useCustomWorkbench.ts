import { getClientApi } from '@moonshot-ai/app-client/client';
import type { CustomWorkbenchAction, CustomWorkbenchSource, ProjectCustomWorkbench, WorkbenchPreset } from '@moonshot-ai/app-core/api';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { activeDesk, bindKimiSession, makeSession, openWorkbenchBuilder, securities, type Desk, type Session } from './state';
import { copyWorkbenchDraft } from './provisioning';

export type CustomWorkbenchController = ReturnType<typeof useCustomWorkbench>;
export type LayoutEdit = Omit<Extract<CustomWorkbenchAction, { action: 'edit_layout' }>, 'action' | 'session_id'>;

interface Options {
  workspaceId: string;
  ready: boolean;
  preset: WorkbenchPreset;
  building: boolean;
  sessionId?: string;
  refreshKey?: string;
  source?: CustomWorkbenchSource;
}

function workbenchError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : '';
  if (message.includes('source workbench version')) return '来源版本已变化，请重新选择要派生的工作台。';
  if (message.includes('draft has changed')) return '草稿已更新，请重新核对最新版本。';
  if (message.includes('existing project records')) return '现有记录正在使用这些字段，请保留原字段后再启用。';
  return message || '无法更新工作台，请重试。';
}

export function useCustomWorkbench(props: Readonly<Options>) {
  const workbench = shallowRef<ProjectCustomWorkbench | null>(null);
  const available = ref(false);
  const comparing = ref(false);
  const editing = computed(() => props.building && !comparing.value);
  const busy = ref(false);
  const error = ref('');
  const revision = computed(() => editing.value ? workbench.value?.draft : workbench.value?.active);
  const bound = computed(() => Boolean(props.sessionId && props.sessionId === workbench.value?.authoring_session_id && props.ready));
  let generation = 0;
  let reloadAfterUpdate = false;
  onScopeDispose(() => { generation++; });

  function apply(current: ProjectCustomWorkbench | null) {
    const previous = workbench.value;
    if (previous?.draft.revision !== current?.draft.revision || !current?.active) comparing.value = false;
    workbench.value = current;
    available.value = true;
  }

  function attachEditor(workspaceId: string, sessionId: string) {
    const desk = activeDesk();
    if (desk?.workspaceId !== workspaceId || !props.building) return;
    let target = desk.sessions.find(item => item.kimiSessionId === sessionId);
    if (!target) {
      desk.sessions.unshift(makeSession(desk));
      target = desk.sessions[0]!;
      target.name = '自定义工作台';
      if (!bindKimiSession(target, sessionId)) {
        desk.sessions.shift();
        throw new Error('未能关联编辑会话，请刷新后重试。');
      }
    }
    target.archived = false;
    target.workbenchAuthoring = true;
    if (securities.sessionId !== target.id) openWorkbenchBuilder(desk, target);
  }

  async function load(): Promise<void> {
    const workspaceId = props.workspaceId;
    if (!props.ready) return;
    if (!workspaceId) {
      if (props.building) error.value = '尚未确认工作台的项目和岗位，请重新连接后再试。';
      return;
    }
    if (busy.value) {
      reloadAfterUpdate = true;
      return;
    }
    const request = ++generation;
    busy.value = true;
    error.value = '';
    try {
      const api = getClientApi();
      let current = await api.getCustomWorkbench(workspaceId);
      if (request !== generation) return;
      const desk = activeDesk();
      if (props.building && !current) {
        current = await api.updateCustomWorkbench(workspaceId, {
          action: 'derive', preset: props.preset, ...(props.source ? { source: props.source } : {}),
        });
        if (request !== generation) return;
        if (desk?.workspaceId === workspaceId) delete desk.customWorkbenchSource;
      }
      apply(current);
      if (!current) return;
      if (!props.building) {
        if (current.authoring_session_id && current.authoring_session_id === props.sessionId && desk?.workspaceId === workspaceId) {
          securities.builder = true;
        }
        return;
      }
      if (!current.authoring_session_id) {
        const session = await api.createSession({ workspaceId, title: '自定义工作台' });
        if (request !== generation) return;
        current = await api.updateCustomWorkbench(workspaceId, { action: 'bind_editor', session_id: session.id });
        if (request !== generation) return;
        apply(current);
      }
      if (!current.authoring_session_id) throw new Error('未能关联构建会话，请重试。');
      attachEditor(workspaceId, current.authoring_session_id);
    } catch (cause) {
      if (request === generation) error.value = workbenchError(cause);
    } finally {
      finish(request);
    }
  }

  function finish(request: number) {
    if (request !== generation) return;
    busy.value = false;
    if (reloadAfterUpdate) {
      reloadAfterUpdate = false;
      void load();
    }
  }

  watch([() => props.workspaceId, () => props.sessionId, () => props.building, () => props.ready], (values, previous) => {
    generation++;
    busy.value = false;
    reloadAfterUpdate = false;
    error.value = '';
    if (values[0] !== previous?.[0]) {
      workbench.value = null;
      available.value = false;
    }
    if (values[2] !== previous?.[2] || values[0] !== previous?.[0]) comparing.value = false;
    void load();
  }, { immediate: true });
  watch(() => props.refreshKey, key => { if (key) void load(); });

  async function update(action: CustomWorkbenchAction): Promise<boolean> {
    if (busy.value || !props.building || !bound.value) return false;
    const request = ++generation;
    const workspaceId = props.workspaceId;
    busy.value = true;
    error.value = '';
    try {
      const next = await getClientApi().updateCustomWorkbench(workspaceId, action);
      if (request !== generation) return false;
      apply(next);
      comparing.value = false;
      return true;
    } catch (cause) {
      if (request !== generation) return false;
      error.value = workbenchError(cause);
      try {
        const latest = await getClientApi().getCustomWorkbench(workspaceId);
        if (request === generation) apply(latest);
      } catch {
        if (request === generation) error.value += ' 请刷新版本后再试。';
      }
      return false;
    } finally {
      finish(request);
    }
  }

  function saveLayout(layout: LayoutEdit) {
    return update({ action: 'edit_layout', session_id: props.sessionId ?? '', ...layout });
  }

  function restoreActive(expected_revision: number) {
    return update({ action: 'restore_active', session_id: props.sessionId ?? '', expected_revision });
  }

  function enable(expected_revision: number) {
    return update({ action: 'enable', expected_revision });
  }

  async function businessSession(desk: Desk, candidate?: Session, current = workbench.value) {
    const workspaceId = desk.workspaceId;
    if (!workspaceId || !current?.active || busy.value) return;
    if (candidate?.kimiSessionId && candidate.runtimeWorkbenchId === current.id) return candidate;
    const request = ++generation;
    busy.value = true;
    error.value = '';
    try {
      const api = getClientApi();
      if (candidate?.kimiSessionId) {
        const previous = await api.getSession(candidate.kimiSessionId);
        if (request !== generation) return;
        if (previous.workspaceId !== workspaceId) throw new Error('会话与工作台不匹配。');
        if (!previous.archived && !previous.busy && !previous.lastPrompt && !previous.lastTurnReason && !previous.messageCount) {
          candidate.runtimeWorkbenchId = current.id;
          return candidate;
        }
      }
      const created = await api.createSession({ workspaceId });
      if (request !== generation) return;
      if (created.workspaceId !== workspaceId) throw new Error('新会话与工作台不匹配。');
      const draft = candidate?.kimiSessionId ? undefined : candidate;
      if (draft) copyWorkbenchDraft(localStorage, draft.id, created.id, draft.input);
      else desk.sessions.unshift(makeSession(desk));
      const target = draft ?? desk.sessions[0]!;
      if (!bindKimiSession(target, created.id)) {
        if (!draft) desk.sessions.shift();
        throw new Error('无法关联工作台会话，请重试。');
      }
      target.runtimeWorkbenchId = current.id;
      return target;
    } catch (cause) {
      if (request === generation) error.value = workbenchError(cause);
    } finally {
      finish(request);
    }
  }

  function readQuotes(symbols: string[]) {
    return getClientApi().getCustomWorkbenchQuotes(props.workspaceId, symbols);
  }

  function readRecords(toolId: string, version: number, write?: { request_id: string; values: Record<string, string> }) {
    const sessionId = props.sessionId;
    if (!sessionId) throw new Error('请在项目会话中稍后重试');
    return getClientApi().listCustomWorkbenchRecords(props.workspaceId, { session_id: sessionId, revision: version, tool_id: toolId, ...(write ? { write } : {}) });
  }

  function query(tabId: string, bindingId: string, version: number) {
    if (!props.sessionId || !props.ready) throw new Error('请先打开工作台会话。');
    return getClientApi().queryCustomWorkbench(props.workspaceId, {
      session_id: props.sessionId, revision: version, tab_id: tabId, binding_id: bindingId,
    });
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

  return { workbench, available, editing, comparing, busy, bound, error, revision, load, saveLayout, restoreActive, enable, businessSession, readQuotes, readRecords, query, readAdvisorSource };
}

export function useSavedWorkbenches(projectIds: () => readonly string[], visible: () => boolean) {
  const cards = ref<{ projectId: string; workbench: ProjectCustomWorkbench }[]>([]);
  const failed = ref(0);
  const retry = ref(0);
  let request = 0;
  watch([projectIds, visible, retry], async ([ids, shown]) => {
    const current = ++request;
    failed.value = 0;
    cards.value = [];
    if (!shown) return;
    const results = await Promise.allSettled(ids.map(async projectId => ({
      projectId, workbench: await getClientApi().getCustomWorkbench(projectId),
    })));
    if (current !== request) return;
    failed.value = results.filter(result => result.status === 'rejected').length;
    cards.value = results.flatMap(result => {
      if (result.status !== 'fulfilled' || !result.value.workbench) return [];
      return [{ projectId: result.value.projectId, workbench: result.value.workbench }];
    });
  }, { immediate: true });
  return { cards, failed, reload: () => { retry.value++; } };
}
