import { prompts } from './roleTasks';
import { securitiesSkills } from '../components/securities/catalog';
import type { Role } from './state';

export interface WorkbenchRecommendation {
  skillId: string;
  title: string;
  detail: string;
  prompt: string;
}

export const workbenchBuilderRecommendations = {
  group: '页面 · 页签 · 工具',
  placeholder: '描述你想怎么改这个工作台…',
  items: [
    {
      title: '调整页面布局',
      detail: '重新安排卡片、列表和常用操作',
      prompt: '请先读取当前工作台草稿，把首页最常用的操作放在顶部，调整卡片和列表的层级与间距。保留现有数据来源和功能，把新版保存为草稿供我预览。',
    },
    {
      title: '增删和整理页签',
      detail: '新增、合并或重排页签，理顺工作流程',
      prompt: '请先读取当前工作台草稿和页签清单，按实际使用顺序提出增删、合并或重排页签的方案。说明每个变动影响哪些功能，等我确认后再修改草稿。',
    },
    {
      title: '配置专用工具',
      detail: '梳理工具输入、输出及关联的 Skills 和 Prompts',
      prompt: '请先读取当前工作台草稿，找出一个适合交给专用工具的重复任务。提出工具的输入、结构化输出、读取和写入范围，以及需要配套修改的 Skills 或 Prompts，等我确认后再修改草稿。',
    },
  ],
};
export const workbenchRecommendations: Record<Role, { group: string; placeholder: string; items: WorkbenchRecommendation[] }> = {
  research: {
    group: '晨会 · 行业 · 公司',
    placeholder: '整理行业情报，或检查报告中的数字与引用…',
    items: [
      { skillId: 'morning', title: '准备晨会简报', detail: '汇总行情与公司公告，整理带出处的晨会要点', prompt: prompts.morning },
      { skillId: 'industry', title: '每日行业情报', detail: '梳理重点公司变化与待查事项', prompt: '请梳理关注公司的重要变化，并列明出处。' },
      { skillId: 'review', title: '研究报告检查', detail: '核对报告中的数字、日期和依据', prompt: prompts.review },
    ],
  },
  advisor: {
    group: '客户回访 · 账户服务',
    placeholder: '整理客户回访，或解释账户中的资金与持仓变化…',
    items: [
      { skillId: 'followup', title: '智能客户回访', detail: '整理上次沟通、今日待办和回访提纲', prompt: prompts.followup },
      { skillId: 'account', title: '客户账户解释', detail: '查看账户变化，准备客户可读的说明', prompt: prompts.account },
    ],
  },
  banking: {
    group: '资料检查 · 数据核对',
    placeholder: '检查项目资料，或核对合同与报表中的数字…',
    items: [
      { skillId: 'missing', title: '项目资料自动检查', detail: '对照资料清单检查项目缺件', prompt: prompts.missing },
      { skillId: 'crosscheck', title: '多份文件数据核对', detail: '核对合同与报表中的数字和文件位置', prompt: prompts.crosscheck },
    ],
  },
  sales: {
    group: '研报核对 · 机构路演',
    placeholder: '告诉我路演主题，或让我整理客户资料包…',
    items: [
      { skillId: 'roadshow', title: '准备机构客户路演资料清单', detail: '核对发布版本与客户分发范围', prompt: prompts.roadshow },
    ],
  },
};

export function recommendationSkill(item: WorkbenchRecommendation) {
  const skill = securitiesSkills.find(entry => entry.id === item.skillId && entry.source === 'org');
  if (!skill) throw new Error('缺少证券工作预设技能：' + item.skillId);
  return skill;
}

export const marketBriefPrompt = '请对比所选股票，以“晨会简报”为标题撰写内部发言稿。先讲相对强弱，再用表格列期初、期末收盘价和区间涨跌幅，写明股票名称并以[六位证券代码]标注出处。仅依据本次选材，缺公告时不推测原因，文末列待核实问题。直接在对话中给出完整简报，无需另存文件。';
