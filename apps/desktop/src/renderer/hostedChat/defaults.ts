import type { HostedConfig, HostedEnvironment } from './api';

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
