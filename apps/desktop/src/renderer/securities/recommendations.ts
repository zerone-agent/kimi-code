import type { Role } from './state';

export interface WorkbenchRecommendation {
  title: string;
  detail: string;
  prompt: string;
}

export const workbenchRecommendations: Record<Role, { group: string; placeholder: string; items: WorkbenchRecommendation[] }> = {
  research: {
    group: '晨会 · 行业 · 公司',
    placeholder: '整理行业情报，或检查报告中的数字与引用…',
    items: [
      { title: '准备晨会简报', detail: '汇总行情与公司公告，整理带出处的晨会要点', prompt: '请根据所选行情和公告准备晨会简报。' },
      { title: '每日行业情报', detail: '梳理重点公司变化与待查事项', prompt: '请梳理关注公司的重要变化，并列明出处。' },
      { title: '研究报告检查', detail: '核对报告中的数字、日期和依据', prompt: '请检查研究报告中的数字、日期和出处。' },
    ],
  },
  advisor: {
    group: '客户回访 · 账户服务',
    placeholder: '整理客户回访，或解释账户中的资金与持仓变化…',
    items: [
      { title: '智能客户回访', detail: '整理上次沟通、今日待办和回访提纲', prompt: '请结合客户沟通记录，整理逾期和今日应回访的客户，逾期优先，列明回访原因、上次沟通和今日待办，并准备回访提纲。' },
      { title: '客户账户解释', detail: '查看账户变化，准备客户可读的说明', prompt: '请解释本期账户变化并列出待核实项。' },
    ],
  },
  banking: {
    group: '资料检查 · 数据核对',
    placeholder: '检查项目资料，或核对合同与报表中的数字…',
    items: [
      { title: '项目资料自动检查', detail: '对照资料清单检查项目缺件', prompt: '帮我检查这个项目文件夹，按照资料清单，看看客户还有哪些文件没有提供。' },
      { title: '多份文件数据核对', detail: '核对合同与报表中的数字和文件位置', prompt: '帮我检查不同合同和报表中的数字是否一致，并给出对应的文件位置。' },
    ],
  },
  sales: {
    group: '研报核对 · 机构路演',
    placeholder: '告诉我路演主题，或让我整理客户资料包…',
    items: [
      { title: '准备机构客户路演资料清单', detail: '核对发布版本与客户分发范围', prompt: '准备机构客户路演资料清单。' },
    ],
  },
};
