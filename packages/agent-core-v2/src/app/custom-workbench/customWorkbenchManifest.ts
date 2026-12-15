import { z } from 'zod';
import { SECURITIES_WORKBENCH_ROLES } from '#/app/project/project';
import { validateDashboardHtml } from '#/app/dashboard/dashboardHtml';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,49}$/);
const title = z.string().trim().min(1).max(120);
const instructions = z.string().max(8192);
const field = z.strictObject({
  id,
  label: title,
  required: z.boolean(),
});
const fields = z.array(field).min(1).max(12);
const collection = z.strictObject({ id, title, fields });
const tool = z.strictObject({
  id,
  description: z.string().trim().min(1).max(800),
  collection: id,
  operation: z.enum(['list_records', 'add_record']),
});
const skill = z.strictObject({ id, title, instructions: instructions.trim().min(1) });

const symbols = z.array(z.string().regex(/^(?:sh|sz)\d{6}$/u)).min(1).max(8);
const binding = z.discriminatedUnion('tool', [
  z.strictObject({ id, tool: z.literal('kimi.history'), symbols, days: z.number().int().min(2).max(250) }),
  z.strictObject({ id, tool: z.literal('kimi.quote'), symbols }),
  z.strictObject({ id, tool: z.literal('chat'), name: z.string().regex(/^mcp__[a-zA-Z0-9_-]+$/u).max(64), save_as: id }),
]);

const tab = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,49}$/),
  label: z.string().trim().min(1).max(24),
  web: z.string().max(64_000).optional(),
  refresh_seconds: z.number().int().min(60).max(86400).optional().describe('Optional interval for workbench-refresh events on an enabled custom page. Only when the user asks for periodic updates.'),
  bindings: z.array(binding).max(12).optional().describe('Page-local query or chat tool bindings. Call dashboard.query(id) for read-only sources or dashboard.requestTool(id, values) to prepare a confirmed chat draft.'),
  advisor_sources: z.array(z.enum(['customers', 'followups', 'visits'])).max(3).optional()
    .describe('Advisor preset only. Opt in to read these existing project datasets via dashboard.readAdvisorSource.'),
});

export const customWorkbenchLayout = z.strictObject({
  title,
  tabs: z.array(tab.pick({ id: true, label: true })).min(1).max(12),
});

export const customWorkbenchDefinition = z.strictObject({
  title,
  web: z.string().max(64_000),
  tabs: z.array(tab).max(12).optional().describe('Ordered complete tab list. Keep the ID and omit web to retain its native view. Add web to replace a native view or create a new tab. Omit an item from this array to remove its tab.'),
  skills: z.array(skill).max(12),
  system_prompt: instructions,
  collections: z.array(collection).max(12),
  tools: z.array(tool).max(20),
});

export const customWorkbenchPresetSchema = z.enum(['default', ...SECURITIES_WORKBENCH_ROLES]);
export type CustomWorkbenchPreset = z.infer<typeof customWorkbenchPresetSchema>;

const recordForm = z.strictObject({
  id: id.max(45),
  label: tab.shape.label,
  fields: z.array(field.extend({ kind: z.enum(['text', 'textarea', 'date']).optional() })).min(1).max(12),
  chat_label: tab.shape.label.optional(),
  position: z.number().int().min(0).max(11).optional().describe('Zero-based insertion index. Defaults to the first tab.'),
});

export const updateCustomWorkbench = customWorkbenchDefinition.partial().extend({
  record_form: recordForm.optional().describe('Preferred shortcut to add one record form tab with a recent list, save and chat buttons. Choose a new ID. The host inserts the tab, collection and list_<id>/add_<id> tools. Omit tabs, collections, tools and web.'),
});
export type CustomWorkbenchDefinition = z.infer<typeof customWorkbenchDefinition>;

export function applyWorkbenchPatch(current: CustomWorkbenchDefinition, patch: z.infer<typeof updateCustomWorkbench>): CustomWorkbenchDefinition {
  const { record_form: form, ...changes } = updateCustomWorkbench.parse(patch);
  const next = { ...current, ...changes };
  if (!form) return next;
  if (changes.tabs || changes.collections || changes.tools || changes.web !== undefined) {
    throw new Error('record_form preserves existing pages and tools. Do not include tabs, collections, tools or web in the same update.');
  }
  const tabs = current.tabs?.slice() ?? [{ id: 'overview', label: current.title.slice(0, 24), web: current.web }];
  const position = form.position ?? 0;
  if (position > tabs.length) throw new Error('The form position exceeds the current tab count.');
  const listId = 'list_' + form.id;
  const addId = 'add_' + form.id;
  if (tabs.some(item => item.id === form.id) || current.collections.some(item => item.id === form.id) ||
      current.tools.some(item => item.id === listId || item.id === addId)) {
    throw new Error('Use a new record_form ID. An existing tab, collection or tool already uses this identifier.');
  }
  tabs.splice(position, 0, { id: form.id, label: form.label, web: recordsPage(listId, addId, form) });
  return {
    ...next, tabs,
    collections: [...current.collections, {
      id: form.id, title: form.label, fields: form.fields.map(({ id, label, required }) => ({ id, label, required })),
    }],
    tools: [
      ...current.tools,
      { id: listId, description: `读取「${form.label}」最近保存的记录。`, collection: form.id, operation: 'list_records' },
      { id: addId, description: `新增一条「${form.label}」记录，右侧列表会自动更新。`, collection: form.id, operation: 'add_record' },
    ],
  };
}

export function validateCustomWorkbench(definition: CustomWorkbenchDefinition, preset: CustomWorkbenchPreset): void {
  validateDashboardHtml(definition.web);
  const tabs = definition.tabs ?? [];
  if (new Set(tabs.map(item => item.id)).size !== tabs.length || tabs.some(item => item.id === 'custom-workbench')) {
    throw new Error('Tab identifiers must be unique and cannot use the reserved management ID.');
  }
  if (tabs.reduce((total, item) => total + Buffer.byteLength(item.web ?? '', 'utf8'), 0) > 240_000) {
    throw new Error('The total HTML size across all tabs exceeds 240 KB.');
  }
  const originalTabs = presetWorkbenchTabs(preset);
  for (const item of tabs) {
    if (item.web !== undefined) validateDashboardHtml(item.web);
    else if (!originalTabs.some(original => original.id === item.id)) throw new Error(`Tab "${item.id}" requires HTML.`);
    if (item.refresh_seconds && !item.web) throw new Error('Only custom pages can schedule refresh events.');
    const bindings = item.bindings ?? [];
    if (bindings.length && (!item.web || new Set(bindings.map(entry => entry.id)).size !== bindings.length)) {
      throw new Error('Bindings require a custom HTML page and unique IDs within that page.');
    }
    for (const entry of bindings) {
      if (entry.tool === 'chat') {
        if (!definition.tools.some(candidate => candidate.id === entry.save_as && candidate.operation === 'add_record')) {
          throw new Error('A chat binding requires an add_record tool for its result.');
        }
      } else if (new Set(entry.symbols).size !== entry.symbols.length) {
        throw new Error('Duplicate query symbols.');
      }
    }
    if (item.advisor_sources?.length && (preset !== 'advisor' || !item.web)) {
      throw new Error('Advisor sources are available only to custom pages derived from the advisor preset.');
    }
  }
  for (const entries of [definition.collections, definition.tools, definition.skills, ...definition.collections.map(item => item.fields)]) {
    if (new Set(entries.map(item => item.id)).size !== entries.length) throw new Error('Duplicate workbench identifiers.');
  }
  if (definition.tools.some(tool => !definition.collections.some(collection => collection.id === tool.collection))) {
    throw new Error('A tool references a collection that does not exist.');
  }
}

const presetDetails = {
  default: { title: '通用办公工作台', summary: '整理资料和工作事项', skill: '工作事项整理', instructions: '记录事项、来源和下一步。' },
  research: { title: '证券分析师工作台', summary: '记录行业和公司研究线索', skill: '投研线索整理', instructions: '为研究线索标明数据日期、口径和出处。' },
  advisor: { title: '客户服务工作台', summary: '查看项目回访跟进事项', skill: '投顾回访', instructions: '保留实际回访原文和时间。将待确认事项与已知事实分开。' },
  banking: { title: '投行项目工作台', summary: '跟踪材料缺件和核验问题', skill: '项目资料核验', instructions: '标记待补资料，保留核验依据和原始出处。' },
  sales: { title: '机构销售工作台', summary: '整理路演准备事项和客户反馈', skill: '路演事项整理', instructions: '记录路演材料、反馈来源和需要跟进的问题。' },
} satisfies Record<CustomWorkbenchPreset, { title: string; summary: string; skill: string; instructions: string }>;

export function presetWorkbenchTabs(preset: CustomWorkbenchPreset): { id: string; label: string }[] {
  const evidence = { id: 'evidence', label: '证据' };
  const artifacts = { id: 'artifacts', label: '产物' };
  switch (preset) {
    case 'advisor':
      return [{ id: 'followups', label: '回访' }, { id: 'customers', label: '客户资料' }, { id: 'advisor-todos', label: '待办' }, evidence, artifacts];
    case 'default':
    case 'research':
      return [{ id: 'industry', label: '行业情报' }, { id: 'market', label: '行情' }, { id: 'shared', label: '共享' }, evidence, artifacts];
    case 'banking':
      return [{ id: 'project', label: '项目资料' }, { id: 'shared', label: '共享' }, evidence, artifacts];
    case 'sales':
      return [{ id: 'reports', label: '研报' }, { id: 'shared', label: '共享' }, evidence, artifacts];
  }
}

export function workbenchPreset(preset: CustomWorkbenchPreset): CustomWorkbenchDefinition {
  const { title, summary, skill, instructions } = presetDetails[preset];
  const collectionId = preset === 'advisor' ? 'followups' : 'items';
  const listId = preset === 'advisor' ? 'list_followups' : 'list_items';
  const addId = preset === 'advisor' ? 'add_followup' : 'add_item';
  return {
    title,
    tabs: presetWorkbenchTabs(preset),
    web: `<main>
      <h1>${title}</h1><p>${summary}。</p>
      <button onclick="loadFollowups()">查看跟进事项</button><ul id="followups"></ul>
      <script>
        async function loadFollowups() {
          const list = document.getElementById('followups');
          try {
            const records = await dashboard.readSlot('${listId}');
            list.replaceChildren();
            for (const record of records) {
              const row = document.createElement('li');
              row.textContent = record.values.description;
              list.appendChild(row);
            }
            if (!records.length) list.textContent = '暂无跟进事项';
          } catch (error) { list.textContent = error.message; }
        }
      </script>
    </main>`,
    system_prompt: `${summary}。仅使用已核实的项目记录。`,
    skills: [{ id: preset === 'advisor' ? 'advisor_followup' : `${preset}_workflow`, title: skill, instructions }],
    collections: [{
      id: collectionId, title: preset === 'advisor' ? '回访跟进事项' : '工作事项',
      fields: [{ id: 'description', label: '事项', required: true }],
    }],
    tools: [
      { id: listId, description: 'List the workbench records in this project.', collection: collectionId, operation: 'list_records' },
      { id: addId, description: 'Add a workbench record to this project.', collection: collectionId, operation: 'add_record' },
    ],
  };
}

export function workbenchRecordsTab(definition: CustomWorkbenchDefinition) {
  for (const collection of definition.collections) {
    if (!collection.fields.some(field => field.id === 'description') ||
        collection.fields.some(field => field.required && field.id !== 'description')) continue;
    const tools = definition.tools.filter(tool => tool.collection === collection.id);
    const list = tools.find(tool => tool.operation === 'list_records');
    const add = tools.find(tool => tool.operation === 'add_record');
    if (!list || !add) continue;
    return { id: 'project-records', label: '项目清单', web: recordsPage(list.id, add.id) };
  }
  return undefined;
}

function escapeText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function recordsPage(listId: string, addId: string, form?: z.infer<typeof recordForm>): string {
  const controls = form ? form.fields.map(field => {
    const attributes = `id="field-${field.id}" name="${field.id}" maxlength="4000"${field.required ? ' required' : ''}`;
    const input = field.kind === 'textarea'
      ? `<textarea ${attributes} rows="3"></textarea>`
      : `<input type="${field.kind ?? 'text'}" ${attributes}>`;
    return `<label for="field-${field.id}"><span>${escapeText(field.label)}</span>${field.required ? '' : '（选填）'}${input}</label>`;
  }).join('') : '<input aria-label="跟进事项" placeholder="输入要跟进的事项" id="item" name="description" required maxlength="4000">';
  return `<main class="wb-page">
    <style>
      #entry label{display:block;min-width:0}
      #entry input,#entry textarea{display:block;flex:1;min-width:0;width:100%;padding:8px 10px;border:1px solid var(--wb-border);border-radius:6px;background:var(--wb-background)}
      #entry label input,#entry textarea{margin-top:5px}
      #pager[hidden]{display:none}
      #items{display:grid;gap:8px;white-space:pre-wrap;overflow-wrap:anywhere}
    </style>
    <header class="wb-header"><h2>${form ? escapeText(form.label) : '项目清单'}</h2><button id="refresh">刷新</button></header>
    ${form ? '' : '<p class="wb-muted">同一工作台的会话共用这份清单，最近添加的事项排在前面。</p>'}
    <form class="${form ? 'wb-card' : 'wb-toolbar'}" id="entry">
      ${controls}
      <div class="wb-toolbar">
        <button type="submit" class="wb-primary" id="add">${form ? '保存记录' : '添加事项'}</button>
        ${form ? `<button type="button" id="discuss">${escapeText(form.chat_label ?? '让 AI 整理')}</button>` : ''}
      </div>
    </form>
    <p role="status" id="status" class="wb-muted"></p>
    <div id="pager" class="wb-toolbar" hidden>
      <button id="previous">上一页</button>
      <span id="page-count"></span>
      <button id="next">下一页</button>
    </div>
    <div id="items"></div>
    <button id="review">${form ? '在对话中整理已保存记录' : '在对话中整理清单'}</button>
  </main>
  <script>
    const entry = document.getElementById('entry');
    const status = document.getElementById('status');
    const items = document.getElementById('items');
    const add = document.getElementById('add');
    const fields = entry.querySelectorAll('label');
    const values = () => Object.fromEntries(new FormData(entry));
    const pager = document.getElementById('pager');
    const previous = document.getElementById('previous');
    const next = document.getElementById('next');
    const pageCount = document.getElementById('page-count');
    let pages = [];
    let page = 0;
    function showPage(index) {
      page = index;
      pager.hidden = pages.length < 2;
      previous.disabled = page === 0;
      next.disabled = page + 1 >= pages.length;
      pageCount.textContent = (page + 1) + ' / ' + pages.length;
      items.replaceChildren();
      for (const record of pages[page] ?? []) {
        const row = document.createElement('div');
        row.className = 'wb-card';
        if (!fields.length) row.textContent = record.values.description;
        for (const field of fields) {
          const value = record.values[field.querySelector('input,textarea').name];
          if (!value) continue;
          const line = document.createElement('div');
          line.textContent = field.querySelector('span').textContent + ' · ' + value;
          row.appendChild(line);
        }
        items.appendChild(row);
      }
    }
    previous.addEventListener('click', () => { if (page > 0) showPage(page - 1); });
    next.addEventListener('click', () => { if (page + 1 < pages.length) showPage(page + 1); });
    let request = 0;
    async function load() {
      const current = ++request;
      status.textContent = '正在读取…';
      try {
        const records = await dashboard.readSlot('${listId}');
        if (request !== current) return;
        pages = [];
        let pageChars = 0;
        for (const record of records.toReversed()) {
          const chars = Object.values(record.values).reduce((sum, value) => sum + value.length, 0);
          if (!pages.length || pages.at(-1).length >= 10 || pageChars + chars > 64_000) {
            pages.push([]);
            pageChars = 0;
          }
          pages.at(-1).push(record);
          pageChars += chars;
        }
        showPage(0);
        status.textContent = records.length ? '最近 ' + records.length + ' 条${form ? '记录' : '事项'}' : '暂无${form ? '记录' : '事项'}';
      } catch (error) {
        if (request === current) status.textContent = error.message;
      }
    }
    document.getElementById('refresh').addEventListener('click', load);
    document.addEventListener('workbench-refresh', load);
    entry.addEventListener('submit', async event => {
      event.preventDefault();
      if (add.disabled || !entry.reportValidity()) return;
      const data = values();
      if (!fields.length) data.description = data.description.trim();
      if (!Object.values(data).some(value => value.trim())) { status.textContent = '请先填写内容'; return; }
      const before = JSON.stringify(values());
      add.disabled = true;
      try {
        await dashboard.writeSlot('${addId}', data);
        if (before === JSON.stringify(values())) entry.reset();
        await load();
      } catch (error) { status.textContent = error.message; }
      finally { add.disabled = false; }
    });
    document.getElementById('review').addEventListener('click', async () => {
      try { await dashboard.submit('${listId}'); }
      catch (error) { status.textContent = error.message; }
    });
    document.getElementById('discuss')?.addEventListener('click', async () => {
      try { await dashboard.submit('${addId}', values()); }
      catch (error) { status.textContent = error.message; }
    });
    load();
  </script>`;
}
