import { kimiFinanceSkills, securitiesTaskPrompt, workbenchPluginId, workbenchSkillName, type SecuritiesSkill } from '../components/securities/catalog';
import { roleInstructions } from './roleTasks';
import { openFinanceSkills } from '../components/securities/openFinanceCatalog';
import type { ZeroneSkill } from '../components/securities/zeroneSkills';
import { marketBriefPrompt, recommendationSkill, workbenchRecommendations } from './recommendations';
import type { Role } from './state';

const preferred: Record<Role, string[]> = {
  research: ['晨会简报', '行业研究', '公司研究', '公告研报'],
  advisor: ['客户服务', '固定收益', '财务分析'],
  banking: ['投行与路演', '财务分析', '公告研报'],
  sales: ['投行与路演', '会议整理', '客户服务'],
};

export function workbenchSkillCatalog(
  role: Role,
  local: readonly SecuritiesSkill[],
  registered: readonly { name: string }[] = [],
  marketplace: readonly ZeroneSkill[] = [],
) {
  const catalog = new Map<string, { title: string; category: string; common: boolean }>();
  function register(name: string, title: string, category: string): void {
    catalog.set(name, { title, category, common: preferred[role].includes(category) });
  }
  for (const skill of [...local, ...kimiFinanceSkills, ...openFinanceSkills]) {
    if (!skill.nativeSkill) register(`${workbenchPluginId(skill)}:${workbenchSkillName(skill)}`, skill.title, skill.category);
    if (skill.source === 'mine') continue;
    for (const name of [skill.title, skill.id, skill.nativeSkill, skill.id.replace(/^kimi:/, ''), skill.nativeSkill?.split(':').at(-1)]) {
      if (name) register(name, skill.title, skill.category);
    }
  }
  const categories = new Map(marketplace.map((entry) => [entry.name, entry.category]));
  for (const { name } of registered) {
    const match = /^zerone-([a-z0-9_-]+):(.+)$/i.exec(name);
    if (match?.[1] && match[2]) register(name, match[2], categories.get(match[1]) || 'Zerone');
  }
  register('准备晨会简报', '准备晨会简报', '晨会简报');
  for (const name of ['准备客户回访', '解释账户变化', '整理今日待办']) register(name, name, '客户服务');
  for (const name of ['docx', 'pdf', 'xlsx', 'pptx']) register(name, name.toUpperCase(), '文档资料');
  register('kimi-pdf:kimi-pdf', 'Kimi PDF', '文档资料');
  register('kimi-excel:kimi-excel', 'Kimi Excel', '文档资料');
  register('kimi-datasource:kimi-datasource', 'Kimi 数据源', '数据与工具');
  return catalog;
}

export function installedWorkbenchMethods(role: Role, local: readonly SecuritiesSkill[], installed: readonly string[]) {
  const ids = new Set(installed);
  return [...local, ...kimiFinanceSkills]
    .filter((skill) => ids.has(skill.id) && !skill.nativeSkill && !skill.zeroneName)
    .map((skill) => ({
      id: skill.id,
      name: skill.title,
      description: skill.description,
      category: skill.category,
      origin: skill.source === 'mine' ? '上传的 SKILL.md' : skill.kimiOfficial ? 'Kimi 工作方法' : '机构工作方法',
      common: preferred[role].includes(skill.category),
      prompt: securitiesTaskPrompt(skill, { company: '', period: '', materials: '' }),
    }));
}

export function workbenchComposerMethods(role: Role, local: readonly SecuritiesSkill[], installed: readonly string[]) {
  const items = workbenchRecommendations[role].items;
  const presets = items.map(recommendationSkill);
  const ids = new Set(presets.map(skill => skill.id));
  const available = [...presets, ...local.filter(skill => !ids.has(skill.id))];
  return installedWorkbenchMethods(role, available, [...installed, ...ids]).map(method => {
    const preset = presets.find(skill => skill.id === method.id);
    const instructions = preset && roleInstructions(method.id, preset.prompt);
    const previous = preset && roleInstructions(method.id, preset.prompt, true);
    const legacyPrompts = previous && previous !== instructions ? [method.prompt, previous] : [method.prompt];
    return {
      ...method,
      ...(instructions ? { legacyPrompts, prompt: instructions } : {}),
      recommendationPrompt: items.find(item => item.skillId === method.id)?.prompt,
      ...(role === 'research' && method.id === 'morning' ? { alternatePrompt: marketBriefPrompt } : {}),
      presetOnly: !installed.includes(method.id),
    };
  });
}
