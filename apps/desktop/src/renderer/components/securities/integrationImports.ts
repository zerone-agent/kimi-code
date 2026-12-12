import { z } from 'zod';
import { getDeviceApi } from '@moonshot-ai/app-client/client';
const adapterSources = import.meta.glob<string>('./businessApiMcp.mjs', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const fields = z.object({
  enabled: z.boolean().optional(),
  deferred: z.boolean().optional(),
  startupTimeoutMs: z.number().int().positive().max(2_147_483_647).optional(),
  toolTimeoutMs: z.number().int().positive().max(2_147_483_647).optional(),
  enabledTools: z.array(z.string()).optional(),
  disabledTools: z.array(z.string()).optional(),
});
const httpUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
});
const httpFields = fields.extend({
  url: httpUrl,
  headers: z.record(z.string(), z.string()).optional(),
  auth: z.literal('oauth').optional(),
  bearerTokenEnvVar: z.string().min(1).optional(),
});
const serverConfig = z.discriminatedUnion('transport', [
  fields.extend({
    transport: z.literal('stdio'),
    command: z.string().trim().min(1).regex(/^[^/\\]+$/),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
  }).strict(),
  httpFields.extend({ transport: z.literal('http') }).strict(),
  httpFields.extend({ transport: z.literal('sse') }).strict(),
]);
const sourceConfig = z.record(z.string(), z.unknown());

export const integrationId = /^[a-z][a-z0-9_-]{0,49}$/;

export async function stageIntegration(manifest: {
  name: string;
  description: string;
  interface: { displayName: string };
  mcpServers?: Record<string, z.infer<typeof serverConfig>>;
  verifyMcp?: true;
  skill?: { name: string; markdown: string; license: string };
}): Promise<string> {
  const file = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
  if (file.size > 256 * 1024) throw new Error('生成的插件配置超过 256 KiB。');
  const uploaded = await getDeviceApi(undefined).uploadFile({
    file,
    name: 'kimi.plugin.json',
    expiresInSec: 600,
  });
  return `upload:${uploaded.id}`;
}

export function mcpServers(raw: string): Record<string, z.infer<typeof serverConfig>> {
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('无法读取 MCP 配置，请填写有效的 JSON。');
  }
  const parsed = sourceConfig.safeParse(data);
  if (!parsed.success) throw new Error('MCP 配置必须是 JSON 对象。');
  const entries = sourceConfig.safeParse(parsed.data['mcpServers'] ?? parsed.data);
  if (!entries.success || !Object.keys(entries.data).length) throw new Error('配置中至少需要一个 MCP 服务。');
  return Object.fromEntries(Object.entries(entries.data).map(([name, input]) => {
    const config = sourceConfig.safeParse(input);
    if (!config.success || !name.trim()) throw new Error('MCP 配置包含无效的服务名称或配置。');
    const { type, ...rest } = config.data;
    const transport = rest['transport'] ?? type ?? (typeof rest['command'] === 'string' ? 'stdio' : 'http');
    const normalized = serverConfig.safeParse({
      ...rest,
      transport: transport === 'streamable-http' ? 'http' : transport,
    });
    if (!normalized.success) {
      const issue = normalized.error.issues[0];
      throw new Error(`MCP 服务「${name}」的配置无效（${issue?.path.join('.') || '字段'}）。`);
    }
    return [name, normalized.data];
  }));
}

export function businessApiServer(endpoint: string, tokenVariable: string): z.infer<typeof serverConfig> {
  const parsed = httpUrl.safeParse(endpoint);
  if (!parsed.success) throw new Error('请输入完整的 HTTP 或 HTTPS 接口地址。');
  const url = new URL(parsed.data);
  if (url.hash) throw new Error('接口地址不能包含片段。');
  if (tokenVariable && (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenVariable) || url.protocol !== 'https:')) {
    throw new Error('令牌需要使用有效的环境变量名称，且接口地址必须使用 HTTPS。');
  }
  const adapter = adapterSources['./businessApiMcp.mjs'];
  if (!adapter) throw new Error('业务 API 适配器未包含在当前版本中。');
  return {
    transport: 'stdio',
    command: 'node',
    args: ['--input-type=module', '--eval', adapter, '--', url.href, tokenVariable],
  };
}
