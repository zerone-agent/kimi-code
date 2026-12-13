import { securitiesSkills } from '../components/securities/catalog';
import type { Role } from './state';

export interface WorkbenchRecommendation {
  skillId: string;
  title: string;
  detail: string;
  prompt: string;
}

export const workbenchRecommendations: Record<Role, { group: string; placeholder: string; items: WorkbenchRecommendation[] }> = {
  research: {
    group: '晨会 · 行业 · 公司',
    placeholder: '整理行业情报，或检查报告中的数字与引用…',
    items: [
      { skillId: 'morning', title: '准备晨会简报', detail: '汇总行情与公司公告，整理带出处的晨会要点', prompt: '请根据所选行情和公告准备晨会简报。' },
      { skillId: 'industry', title: '每日行业情报', detail: '梳理重点公司变化与待查事项', prompt: '请梳理关注公司的重要变化，并列明出处。' },
      { skillId: 'review', title: '研究报告检查', detail: '核对报告中的数字、日期和依据', prompt: '请检查研究报告中的数字、日期和出处。' },
    ],
  },
  advisor: {
    group: '客户回访 · 账户服务',
    placeholder: '整理客户回访，或解释账户中的资金与持仓变化…',
    items: [
      { skillId: 'followup', title: '智能客户回访', detail: '整理上次沟通、今日待办和回访提纲', prompt: '请结合客户沟通记录，整理逾期和今日应回访的客户，逾期优先，列明回访原因、上次沟通和今日待办，并准备回访提纲。' },
      { skillId: 'account', title: '客户账户解释', detail: '查看账户变化，准备客户可读的说明', prompt: '请解释本期账户变化并列出待核实项。' },
    ],
  },
  banking: {
    group: '资料检查 · 数据核对',
    placeholder: '检查项目资料，或核对合同与报表中的数字…',
    items: [
      { skillId: 'missing', title: '项目资料自动检查', detail: '对照资料清单检查项目缺件', prompt: '帮我检查这个项目文件夹，按照资料清单，看看客户还有哪些文件没有提供。' },
      { skillId: 'crosscheck', title: '多份文件数据核对', detail: '核对合同与报表中的数字和文件位置', prompt: '帮我检查不同合同和报表中的数字是否一致，并给出对应的文件位置。' },
    ],
  },
  sales: {
    group: '研报核对 · 机构路演',
    placeholder: '告诉我路演主题，或让我整理客户资料包…',
    items: [
      { skillId: 'roadshow', title: '准备机构客户路演资料清单', detail: '核对发布版本与客户分发范围', prompt: '准备机构客户路演资料清单。' },
    ],
  },
};

export function recommendationSkill(item: WorkbenchRecommendation) {
  const skill = securitiesSkills.find(entry => entry.id === item.skillId && entry.source === 'org');
  if (!skill) throw new Error('缺少证券工作预设技能：' + item.skillId);
  return skill;
}

export const marketBriefPrompt = '请对比所选股票，以“晨会简报”为标题撰写内部发言稿。先讲相对强弱，再用表格列期初、期末收盘价和区间涨跌幅，写明股票名称并以[六位证券代码]标注出处。仅依据本次选材，缺公告时不推测原因，文末列待核实问题。直接在对话中给出完整简报，无需另存文件。';
