import { z } from 'zod';
import { SECURITIES_WORKBENCH_ROLES } from '#/app/project/project';
import { validateDashboardHtml } from '#/app/dashboard/dashboardHtml';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,49}$/);
const title = z.string().trim().min(1).max(120);
const instructions = z.string().max(8192);
const fields = z.array(z.strictObject({
  id,
  label: title,
  required: z.boolean(),
})).min(1).max(12);
const collection = z.strictObject({ id, title, fields });
const tool = z.strictObject({
  id,
  description: z.string().trim().min(1).max(800),
  collection: id,
  operation: z.enum(['list_records', 'add_record']),
});
const skill = z.strictObject({ id, title, instructions: instructions.trim().min(1) });

const tab = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,49}$/),
  label: z.string().trim().min(1).max(24),
  web: z.string().max(64_000).optional(),
  advisor_sources: z.array(z.enum(['customers', 'followups', 'visits'])).max(3).optional()
    .describe('Advisor preset only. Opt in to read these existing project datasets via dashboard.readAdvisorSource.'),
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

export const updateCustomWorkbench = customWorkbenchDefinition.partial().strict();
export type CustomWorkbenchDefinition = z.infer<typeof customWorkbenchDefinition>;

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
