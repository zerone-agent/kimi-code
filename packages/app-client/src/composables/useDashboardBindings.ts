import { computed, onScopeDispose, ref, watch, type Ref } from 'vue';
import { getClientApi } from '../client/api';
import { dashboardSchema, type AppWorkspaceTask, type Dashboard, type DashboardApi, type DashboardWidget } from '@moonshot-ai/app-core/api';

interface DashboardBindingInputs {
  board: Readonly<Ref<Dashboard>>;
  widget: Readonly<Ref<DashboardWidget>>;
  api: Readonly<Ref<DashboardApi>>;
  workspaces: Readonly<Ref<{ id: string; name: string }[]>>;
  saved: (board: Dashboard) => void;
}

export function useDashboardBindings(input: DashboardBindingInputs) {
  const kind = ref<'file' | 'task'>('file');
  const workspace = ref(input.board.value.execution_workspace_id ?? input.workspaces.value[0]?.id ?? '');
  const slotId = ref('data');
  const query = ref('');
  const selectedPath = ref('');
  const matches = ref<{ path: string; name: string }[]>([]);
  const tasks = ref<AppWorkspaceTask[]>([]);
  const selectedTask = ref('');
  const cursor = ref<string>();
  const busy = ref(false);
  const error = ref('');
  const notice = ref('');
  let paging = new AbortController();
  let readingMore = false;
  const context = computed(() => JSON.stringify([input.board.value.id, input.widget.value.id, workspace.value, kind.value]));
  watch(context, () => { paging.abort(); paging = new AbortController(); readingMore = false; });
  onScopeDispose(() => paging.abort());
  const task = computed(() => tasks.value.find(item => `${item.sessionId}/${item.taskId}` === selectedTask.value));
  watch([workspace, query, kind, context], async ([id, text, type], _, cleanup) => {
    const controller = new AbortController();
    cleanup(() => controller.abort());
    matches.value = [];
    selectedPath.value = '';
    error.value = '';
    if (!id || type !== 'file' || !text.trim()) return;
    try {
      const result = await getClientApi().suggestFiles(id, { query: text, limit: 12 }, { signal: controller.signal });
      if (!controller.signal.aborted) matches.value = result.items.filter(item => item.kind === 'file');
    } catch (cause) { if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause); }
  });
  watch([workspace, kind, context], async ([id, type], _, cleanup) => {
    const controller = new AbortController();
    cleanup(() => controller.abort());
    tasks.value = [];
    selectedTask.value = '';
    cursor.value = undefined;
    if (!id || type !== 'task') return;
    try {
      const result = await getClientApi().listWorkspaceTasks(id, { limit: 50 }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      tasks.value = result.items;
      cursor.value = result.nextCursor;
      if (result.incompleteSessionIds.length) error.value = '部分任务记录暂时不可用。';
    } catch (cause) { if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause); }
  }, { immediate: true });

  async function moreTasks() {
    if (readingMore || !cursor.value || kind.value !== 'task') return;
    const id = workspace.value;
    const signal = paging.signal;
    readingMore = true;
    try {
      const result = await getClientApi().listWorkspaceTasks(id, { limit: 50, before: cursor.value }, { signal });
      if (signal.aborted) return;
      tasks.value.push(...result.items);
      cursor.value = result.nextCursor;
    } catch (cause) { if (!signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause); }
    finally { if (!signal.aborted) readingMore = false; }
  }

  async function authorize(id: string, board = input.board.value) {
    await input.api.value.authorizeSlot(board.id, input.widget.value.id, id, board.revision);
    notice.value = `数据来源 ${id} 已授权。`;
  }

  async function bind() {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(slotId.value)) { error.value = '数据名称请使用英文字母开头的小写字母、数字或下划线。'; return; }
    if (!workspace.value || (kind.value === 'file' ? !selectedPath.value : !task.value)) return;
    busy.value = true;
    error.value = '';
    notice.value = '';
    try {
      const board = dashboardSchema.parse(input.board.value);
      const widget = board.widgets.find(item => item.id === input.widget.value.id);
      if (!widget) throw new Error('卡片已移除');
      const binding = kind.value === 'file'
        ? { id: slotId.value, kind: 'file' as const, workspace_id: workspace.value, path: selectedPath.value }
        : { id: slotId.value, kind: 'task' as const, workspace_id: workspace.value, task_id: task.value!.taskId, session_id: task.value!.sessionId };
      widget.config.data_slots = [...widget.config.data_slots.filter(item => item.id !== slotId.value), binding];
      const saved = await input.api.value.save(board, input.board.value.revision);
      input.saved(saved);
      await authorize(slotId.value, saved);
    } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
    finally { busy.value = false; }
  }

  async function reauthorize(id: string) {
    error.value = '';
    busy.value = true;
    try { await authorize(id); }
    catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
    finally { busy.value = false; }
  }

  async function remove(id: string) {
    busy.value = true;
    try {
      const board = dashboardSchema.parse(input.board.value);
      const widget = board.widgets.find(item => item.id === input.widget.value.id);
      if (!widget) return;
      widget.config.data_slots = widget.config.data_slots.filter(item => item.id !== id);
      input.saved(await input.api.value.save(board, input.board.value.revision));
    } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
    finally { busy.value = false; }
  }
  return { kind, workspace, slotId, query, selectedPath, matches, tasks, selectedTask, cursor, busy, error, notice, task, moreTasks, bind, reauthorize, remove };
}
