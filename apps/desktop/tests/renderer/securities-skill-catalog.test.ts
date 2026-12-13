import { expect, it } from 'vitest';
import { securitiesSkills } from '../../src/renderer/components/securities/catalog';
import { installedWorkbenchMethods, workbenchComposerMethods, workbenchSkillCatalog } from '../../src/renderer/securities/skillCatalog';

it('matches the plugin catalog by native key, namespace and role', () => {
  const research = workbenchSkillCatalog('research', securitiesSkills);
  expect(research.get('work-account:account')?.title).toBe('客户账户解释');
  expect(research.get('finance-sector-overview:sector-overview')).toMatchObject({ title: '行业深度概览', common: true });
  expect(research.get('stock-technical-analysis')?.category).toBe('公司研究');
  expect(research.get('研究报告检查')?.common).toBe(true);
  expect(research.get('准备客户回访')?.common).toBe(false);
  expect(research.has('git-release')).toBe(false);
  expect(workbenchSkillCatalog('advisor', securitiesSkills).get('准备客户回访')?.common).toBe(true);
  expect(workbenchSkillCatalog('banking', securitiesSkills).get('项目资料自动检查')?.common).toBe(true);
  expect(workbenchSkillCatalog('sales', securitiesSkills).get('机构客户路演准备')?.common).toBe(true);
});

it('classifies installed Zerone members and keeps their full activation names offline', () => {
  const registered = [{ name: 'zerone-reports:read' }, { name: 'zerone-reports:compare' }];
  const catalog = workbenchSkillCatalog('research', [], registered, [{ name: 'reports', category: '公告研报', description: '' }]);
  expect(catalog.get('zerone-reports:read')).toEqual({ title: 'read', category: '公告研报', common: true });
  expect(catalog.has('read')).toBe(false);
  expect(workbenchSkillCatalog('research', [], registered).get('zerone-reports:compare')?.category).toBe('Zerone');
});

it('uses installed institution, Kimi and uploaded instructions without activating unrelated catalog entries', () => {
  const upload = { ...securitiesSkills[0]!, source: 'mine' as const, title: '我的上传', id: 'upload-1', prompt: '我的说明' };
  const methods = installedWorkbenchMethods('research', [...securitiesSkills, upload], ['morning', 'kimi:value-investing', 'upload-1']);
  expect(methods.map(item => item.name)).toEqual(['晨会简报', '我的上传', '价值投资评分']);
  expect(methods[1]?.prompt).toContain('我的说明');
  expect(methods[0]?.common).toBe(true);
  expect(installedWorkbenchMethods('research', securitiesSkills, [])).toEqual([]);
});

it('binds all eight recommendations to bundled methods without changing installed skills', () => {
  const installed = ['industry'];
  for (const [role, expected] of [
    ['research', ['morning', 'industry', 'review']],
    ['advisor', ['followup', 'account']],
    ['banking', ['missing', 'crosscheck']],
    ['sales', ['roadshow']],
  ] as const) {
    const methods = workbenchComposerMethods(role, securitiesSkills, installed);
    const recommended = methods.filter(method => method.recommendationPrompt);
    expect(recommended.map(method => method.id)).toEqual(expected);
    expect(methods.filter(method => !method.presetOnly).map(method => method.id)).toEqual(installed);
    for (const method of recommended) {
      expect(method.prompt).toContain(securitiesSkills.find(skill => skill.id === method.id)?.prompt);
    }
  }
  expect(installed).toEqual(['industry']);
});

it('路演任务要求核对发布依据，旧技能仍可识别，其他岗位没有路演推荐', () => {
  const sales = workbenchComposerMethods('sales', [], []);
  const task = sales.find(method => method.id === 'roadshow')!;
  expect(task.prompt).toContain('引用复核');
  expect(task.prompt).toContain('不可用');
  expect(task.recommendationPrompt).toContain('分发依据');
  expect(task.legacyPrompts?.some(text => text.includes('路演资料清单') && !text.includes('引用复核'))).toBe(true);
  expect(workbenchComposerMethods('banking', [], []).map(method => method.id)).not.toContain('roadshow');
});
