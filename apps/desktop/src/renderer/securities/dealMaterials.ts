import type { Material } from './state';

function sample(id: string, name: string, version: string, content: string): Material {
  return { id: 'case-' + id, name, version, kind: '文件', provenance: 'demo', content: '虚构演示材料 · ' + content };
}

const scope = '星河制造 · 2025 年度申报项目';
const directory = sample('required', '应交目录', '2026-12-01 v2', scope + '\n第 1 项 有效营业执照 1 份。\n第 2 项 2025 年度审计报告签章版 1 份。\n第 3 项 前十大客户合同 01 至 10 各一份签署版。\n第 4 项 股东签字文件 1 套，须全员签字。');
const received = sample('received', '收件台账', '2026-12-10 v4', scope + '。台账统计截至 2026-12-10。下列为全部已登记资料。未规定补件期限。\n第 1 行 营业执照 v1 一份，有效期至 2028 年。\n第 2 行 2025 年度财务审计报告 v2 一份，已签章。\n第 3 行 合同 01 至 08 签署版各一份，均为 v1。');
const contract = sample('contract', '合同原文', '合同 08 · 签署版 v1', scope + ' · 合同 08\n第 3 页第 4 条，人民币含税金额。2025 年第四季度应结算 1,130,000 元，至年末累计应结算 2,260,000 元。税率 13%，无其他调整。');
const ledger = sample('ledger', '结算报表', '2025 年末 v2', scope + ' · 合同 08 · 应结算金额，人民币万元。\n结算表 D8 第四季度 100.00，E8 至年末累计 198.00。');
const basis = sample('basis', '口径说明', '2025 年末 v1', scope + ' · 结算表第 2 行注释，D、E 列均不含税，与合同 08 同一期间和范围。由财务经办人核实差异。');
const invitation = sample('meeting', '路演安排', '2026-12-10 v1', '景明基金 · 先进制造主题路演，拟于 2026 年 12 月 15 日举行，仅面向景明基金研究团队。准备会前资料和议题，未安排外发。');
export const salesSamples = [
  sample('weekly', '先进制造行业周报', 'v2 · 2026-12-09', '候选稿 v2，第 2 页讨论自动化设备的订单交付周期。'),
  sample('energy', '新能源产业链跟踪', 'v1 · 2026-12-08', '候选稿 v1，第 4 页讨论储能设备的库存与产能利用率。'),
  sample('note', '重点公司内部调研笔记', '内部草稿', '仅限内部使用，未发布，禁止对外引用。不提供正文。'),
];
const clearance = sample('clearance', '发布与分发记录', '2026-12-10 v3', '分发范围为景明基金研究团队，仅适用于本次路演，授权截至 2026 年 12 月 31 日。\n记录 A 先进制造行业周报 v2，发布日 2026-12-09，允许使用。\n记录 B 新能源产业链跟踪 v1，发布日 2026-12-08，允许使用。');

export const dealCases = {
  missing: { core: [received], proof: directory, action: '带入资料检查缺件', absent: '仅整理已收材料' },
  crosscheck: { core: [contract, ledger], proof: basis, action: '带入合同与报表', absent: '仅核对原值与位置' },
  roadshow: { core: [invitation, ...salesSamples], proof: clearance, action: '带入资料准备路演', absent: '外部候选稿待确认' },
};

export type DealTask = keyof typeof dealCases;

export function dealSelection(task: DealTask, includeProof: boolean): Material[] {
  const { core, proof } = dealCases[task];
  return includeProof ? [...core, proof] : [...core];
}

export const dealSources = new Map(Object.values(dealCases).flatMap(({ core, proof }) =>
  [...core, proof].map(item => [item.name, item.id] as const)));
