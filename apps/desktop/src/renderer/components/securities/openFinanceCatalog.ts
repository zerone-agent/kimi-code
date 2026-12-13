import type { SecuritiesSkill } from './catalog';

const financeRepo = 'anthropics/financial-services';
const financeRevision = '18162e3e891fc005e5e44523e392e73a1a202da8';
const rawFinance = `https://raw.githubusercontent.com/${financeRepo}/${financeRevision}`;
export const financeSkillLicense = `${rawFinance}/LICENSE`;

export interface OpenFinanceSkill extends SecuritiesSkill {
  nativeSkill: string;
  repository: string;
  markdown: string;
}

export const openFinanceSkills: readonly OpenFinanceSkill[] = ([
  ['catalyst-calendar', '财报与事件日历', '公告研报', '按时间整理财报、监管节点和其他公司催化事件。', '证券代码和起止日期', '附来源的事件日历', '请整理这组证券未来一个月的事件日历。'],
  ['earnings-preview', '财报前瞻', '公告研报', '汇总业绩预期、近期变动、关键披露指标与待核实事项。', '公司、报告期和已掌握的预期数据', '财报前瞻', '请制作财报前瞻，列出需要补充的数据和来源。'],
  ['sector-overview', '行业深度概览', '行业研究', '梳理行业结构、竞争者、关键指标与发展趋势。', '行业、市场和覆盖范围', '行业研究概览', '请按这个技能整理目标行业的研究概览。'],
  ['thesis-tracker', '投研假设追踪', '公司研究', '记录核心假设、支持和反驳证据及后续跟踪事项。', '研究标的、原始假设和新增材料', '可继续更新的研究记录', '请根据已有材料更新研究假设并注明证据。'],
] as const).map(([name, title, category, description, input, output, prompt]) => {
  const id = `finance-${name}`;
  const path = `plugins/vertical-plugins/equity-research/skills/${name}/SKILL.md`;
  return {
    id,
    nativeSkill: `${id}:${name}`,
    title,
    category,
    description,
    input,
    output,
    prompt,
    symbol: title.slice(0, 1),
    publisher: 'Anthropic · Apache-2.0',
    source: 'public',
    date: '12-12',
    repository: `https://github.com/${financeRepo}/blob/${financeRevision}/${path}`,
    markdown: `${rawFinance}/${path}`,
  };
});

export const openFinancePlugins = [
  {
    id: 'open-market-data',
    title: 'Open Market Data',
    category: '行情数据',
    symbol: '市',
    description: '查询股票行情、财务数据、SEC 披露和世界银行宏观指标。',
    repository: 'https://github.com/anotb/open-market-data',
    requirements: 'MIT · 服务端需有 Node.js 和 npx，无需 API 密钥',
    server: { transport: 'stdio', command: 'npx', args: ['-y', 'open-market-data@0.2.0'], startupTimeoutMs: 120_000 },
  },
  {
    id: 'sec-edgar-filings',
    title: 'SEC EDGAR 公告',
    category: '公告资讯',
    symbol: '告',
    description: '按证券代码查询美国 SEC 披露记录和官方原文链接。',
    repository: 'https://github.com/SudiptoHaldar/mcp_server_edgar',
    requirements: 'MIT · 服务端需有 uvx，无需 API 密钥',
    server: { transport: 'stdio', command: 'uvx', args: ['mcp-server-edgar==0.1.2'], startupTimeoutMs: 120_000 },
  },
  {
    id: 'coingecko-market-data',
    title: 'CoinGecko 数字资产行情',
    category: '行情数据',
    symbol: '币',
    description: '查询数字资产价格、历史行情、成交量和市场排名。',
    repository: 'https://github.com/coingecko/coingecko-typescript/tree/main/packages/mcp-server',
    requirements: 'Apache-2.0 · 官方公开服务，无需 API 密钥',
    server: { transport: 'http', url: 'https://mcp.api.coingecko.com/mcp' },
  },
] as const;

export type OpenFinancePlugin = (typeof openFinancePlugins)[number];

export async function readOpenFinanceFile(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!response.ok) throw new Error(`无法读取开源技能文件（HTTP ${response.status}）。`);
  const text = await response.text();
  if (!text.trim() || text.length > 100_000) throw new Error('开源技能文件为空或超出大小限制。');
  return text;
}
