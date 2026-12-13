import type { HostedConfig, HostedEnvironment } from './api';

const inspirationAgents = {
  morningBrief: ['金融简报', '金融投研建模助手'],
  announcement: ['金融投研建模助手', '金融深度研究助手'],
  industryTracking: ['金融深度研究助手', '金融调研'],
  clientCommunication: ['金融组合复盘助手', '金融投研建模助手'],
  financialReport: ['金融投研建模助手', '金融深度研究助手'],
  deepResearch: ['金融深度研究助手', '金融调研'],
} as const;

export type HostedInspirationCard = keyof typeof inspirationAgents;
export const hostedInspirationCards = Object.keys(inspirationAgents) as HostedInspirationCard[];

export function hostedInspirationAgent(config: HostedConfig, card: HostedInspirationCard): string {
  for (const name of inspirationAgents[card]) {
    const matches = config.agents.filter(agent => agent.name === name);
    const preferredScope = name === '金融深度研究助手' ? 'official' : 'project';
    const match = matches.find(agent => agent.scope === preferredScope) ?? matches[0];
    if (match) return match.id;
  }
  return (config.agents.find(agent => agent.scope === 'official' && agent.name.toLowerCase() === 'default')
    ?? config.agents.find(agent => agent.name.toLowerCase() === 'default'))?.id ?? hostedChatDefaults(config).agentId;
}

export function isReadyEnvironment(environment: HostedEnvironment): boolean {
  return !environment.archived_at && (environment.build_status === undefined || environment.build_status === 'ready');
}

export function hostedChatDefaults(config: HostedConfig, mode: 'chat' | 'research' = 'chat'): { agentId: string; environmentId: string } {
  const preferred = config.agents.filter((item) => item.name === (mode === 'research' ? '金融深度研究助手' : '金融投研建模助手'));
  const official = preferred.find((item) => item.scope === 'official');
  const agent = mode === 'research' ? official : preferred.find((item) => item.scope === 'project')
    ?? official
    ?? config.agents.find((item) => item.scope === 'official' && item.name.toLowerCase() === 'default')
    ?? (config.agents.length === 1 ? config.agents[0] : undefined);
  const environments = config.environments.filter(isReadyEnvironment);
  const officialDefaults = environments.filter((item) => item.scope === 'official' && item.config?.type === 'cloud'
    && /^(默认执行环境|default execution environment)(?:\s|$)/i.test(item.name));
  const toolsetName = agent?.tools?.find((tool) => tool.type === 'agent_toolset')?.name;
  const toolsetVersion = toolsetName?.match(/_(\d{8})$/)?.[1];
  const matchingEnvironment = toolsetVersion ? officialDefaults.find((item) => item.name.match(/\d{8}/)?.[0] === toolsetVersion) : undefined;
  const environment = matchingEnvironment
    ?? officialDefaults.find((item) => !/\d{8}/.test(item.name))
    ?? (environments.length === 1 ? environments[0] : undefined);
  return { agentId: agent?.id ?? '', environmentId: environment?.id ?? '' };
}
