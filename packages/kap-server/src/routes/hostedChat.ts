import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { IFlagService } from '@moonshot-ai/agent-core-v2/app/flag/flag';
import { registerFlagDefinition } from '@moonshot-ai/agent-core-v2/app/flag/flagRegistry';
import { IBootstrapService, type Scope } from '@moonshot-ai/agent-core-v2';
import { z } from 'zod';

import { okEnvelope } from '../envelope';
import { readPrivateFile, writePrivateFile } from '../services/auth/privateFiles';
import { KhaClient, KhaRequestError } from '../services/hostedChat/khaClient';

export const HOSTED_CHAT_FLAG_ID = 'hosted_chat';

registerFlagDefinition({
  id: HOSTED_CHAT_FLAG_ID,
  title: 'Hosted Chat',
  description: 'Use Kimi Hosted Agents in a separate Chat page.',
  env: 'KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT',
  stages: { desktop: 'experimental', web: 'experimental' },
  effectTiming: 'immediate',
});

const sessionParams = z.object({ id: z.string().regex(/^sesn_[a-zA-Z0-9_-]+$/) });
const agentId = z.string().regex(/^agent_[a-zA-Z0-9_-]+$/);
const agentParams = z.object({ id: agentId });
const updateCapabilitiesBody = z.strictObject({
  version: z.string().min(1),
  skill_ids: z.array(z.string().min(1)).optional(),
  plugin_ids: z.array(z.string().min(1)).optional(),
}).refine((body) => body.skill_ids !== undefined || body.plugin_ids !== undefined);
const messageBody = z.object({ text: z.string().trim().min(1).max(100_000), idempotency_key: z.uuid() });
const createBody = z.object({
  agent_id: agentId,
  environment_id: z.string().regex(/^env_[a-zA-Z0-9_-]+$/),
  title: z.string().trim().min(1).max(256),
  skill_ids: z.array(z.string().min(1)).max(64).default([]),
  plugin_ids: z.array(z.string().regex(/^plg_[a-zA-Z0-9_-]+$/)).max(64).default([]),
});
const renameBody = z.object({ title: z.string().trim().min(1).max(256) });
const artifactParams = sessionParams.extend({ artifactId: z.string().regex(/^arti_[a-zA-Z0-9_-]+$/) });
const credentialsBody = z.strictObject({ api_key: z.string().trim().min(1).max(512).regex(/^[!-~]+$/) });
const firstPartyRoute = { schema: { hide: true } };

interface KhaSession {
  id: string;
  title: string;
  status: string;
  agent_id: string;
  environment_id: string;
  metadata?: Record<string, string>;
  updated_at: string;
  resources?: Array<{ type: string; file_id?: string }>;
}

interface KhaList<T> {
  items: T[];
  next_page_token?: string;
  stream_cursor?: string;
}

interface KhaArtifact {
  id: string;
  session_id: string;
  name: string;
  path: string;
  mime_type: string;
  size_bytes: number;
  version: string;
  delivered_at: string;
}

interface KhaAgent {
  id: string;
  name: string;
  scope: string;
  version: string;
  archived_at?: string;
  skills?: Array<{ skill_id: string; version?: string }>;
  plugins?: Array<{ plugin_id: string; version?: string }>;
}

interface KhaSkill { id: string; name: string; description: string; status: string }
interface KhaPlugin { id: string; display_name: string; description: string; status: string; scope: string }

function agentCapabilities(agent: KhaAgent) {
  return {
    id: agent.id,
    version: agent.version,
    editable: agent.scope === 'project' && !agent.archived_at,
    skill_ids: (agent.skills ?? []).map((skill) => skill.skill_id),
    plugin_ids: (agent.plugins ?? []).map((plugin) => plugin.plugin_id),
  };
}

function errorReply(reply: FastifyReply, error: unknown): void {
  const status = error instanceof KhaRequestError ? error.status : 502;
  const message = error instanceof Error ? error.message : 'KHA request failed';
  reply.code(status).send({ code: status, msg: message, data: null });
}

async function ownedSession(client: KhaClient, id: string): Promise<KhaSession> {
  const session = await client.json<KhaSession>(`/v1/sessions/${encodeURIComponent(id)}`);
  if (session.metadata?.['kimi_code_chat'] !== '1') throw new KhaRequestError(404, 'Chat not found');
  return session;
}

function sessionId(request: FastifyRequest): string {
  return sessionParams.parse(request.params).id;
}

async function listAll<T>(client: KhaClient, path: string, query?: Record<string, string>): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ ...query, page_size: '100' });
    if (pageToken) params.set('page_token', pageToken);
    const page = await client.json<KhaList<T>>(`${path}?${params.toString()}`);
    items.push(...page.items);
    pageToken = page.next_page_token;
  } while (pageToken);
  return items;
}

export function registerHostedChatRoutes(app: FastifyInstance, core: Scope): void {
  const bootstrap = core.accessor.get(IBootstrapService);
  const credentialsPath = join(bootstrap.homeDir, bootstrap.scope('credentials'), 'kha-api-key');

  async function readCredentials() {
    try {
      const key = (await readPrivateFile(credentialsPath)).toString('utf8').trim();
      if (key) return { key, source: 'local' } as const;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new KhaRequestError(503, 'Could not read the saved KHA API key');
      }
    }
    const key = process.env['KIMI_HOSTED_AGENTS_API_KEY']?.trim();
    return { key, source: key ? 'environment' : null } as const;
  }

  async function createClient(): Promise<KhaClient> {
    return new KhaClient((await readCredentials()).key);
  }

  app.addHook('preHandler', async (request, reply) => {
    if (!/^\/(?:api\/v1\/)?hosted-chat(?:\/|$)/.test(new URL(request.url, 'http://localhost').pathname)) return;
    if (!core.accessor.get(IFlagService).enabled(HOSTED_CHAT_FLAG_ID)) {
      reply.code(404).send({ code: 404, msg: 'Hosted Chat is disabled', data: null });
    }
  });

  app.get('/hosted-chat/credentials', firstPartyRoute, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const { source } = await readCredentials();
      return await reply.send(okEnvelope({ source }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.put('/hosted-chat/credentials', firstPartyRoute, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const parsed = credentialsBody.safeParse(request.body);
    if (!parsed.success) return errorReply(reply, new KhaRequestError(400, 'Invalid KHA API key format'));
    const key = parsed.data.api_key;
    try {
      await new KhaClient(key).json('/v1/agents?page_size=1', { signal: AbortSignal.timeout(10_000) });
    } catch (error) {
      const status = error instanceof KhaRequestError && (error.status === 401 || error.status === 403) ? error.status : 502;
      return errorReply(reply, new KhaRequestError(status, 'Could not validate the KHA API key'));
    }
    try {
      await writePrivateFile(credentialsPath, key);
      return await reply.send(okEnvelope({ source: 'local' }, request.id));
    } catch {
      return errorReply(reply, new KhaRequestError(500, 'Could not save the KHA API key'));
    }
  });

  app.get('/hosted-chat/config', firstPartyRoute, async (request, reply) => {
    try {
      const { key } = await readCredentials();
      if (!key) {
        return await reply.send(okEnvelope({ configured: false, agents: [], environments: [], skills: [], plugins: [], capability_error: null }, request.id));
      }
      const client = new KhaClient(key);
      const [agents, environments, skillsResult, pluginsResult] = await Promise.all([
        listAll<{ id: string; name: string }>(client, '/v1/agents'),
        listAll<{ id: string; name: string; status?: string }>(client, '/v1/environments'),
        listAll<KhaSkill>(client, '/v1/skills').then((items) => ({ items }), (error: unknown) => ({ items: [] as KhaSkill[], error })),
        listAll<KhaPlugin>(client, '/v1/plugins').then((items) => ({ items }), (error: unknown) => ({ items: [] as KhaPlugin[], error })),
      ]);
      const capabilityError = [skillsResult, pluginsResult].flatMap((result) => 'error' in result ? [result.error] : []).map((error) => error instanceof Error ? error.message : String(error)).join('; ');
      return await reply.send(okEnvelope({ configured: true, agents, environments, skills: skillsResult.items.filter((item) => item.status === 'active'), plugins: pluginsResult.items.filter((item) => item.status === 'active'), capability_error: capabilityError || null }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/agents/:id/capabilities', firstPartyRoute, async (request, reply) => {
    const parsed = agentParams.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ code: 400, msg: 'Invalid agent ID', data: null });
    try {
      const agent = await (await createClient()).json<KhaAgent>(`/v1/agents/${parsed.data.id}`);
      return await reply.send(okEnvelope(agentCapabilities(agent), request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.patch('/hosted-chat/agents/:id/capabilities', firstPartyRoute, async (request, reply) => {
    const params = agentParams.safeParse(request.params);
    const body = updateCapabilitiesBody.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ code: 400, msg: 'Invalid agent capabilities', data: null });
    try {
      const client = await createClient();
      const path = `/v1/agents/${params.data.id}`;
      const agent = await client.json<KhaAgent>(path);
      const current = agentCapabilities(agent);
      if (!current.editable) throw new KhaRequestError(403, 'This agent is read-only');
      const { version, skill_ids, plugin_ids } = body.data;
      if (current.version !== version) throw new KhaRequestError(409, 'The agent configuration has changed');
      const update: Pick<KhaAgent, 'version' | 'skills' | 'plugins'> = { version };
      if (skill_ids) {
        const skillRefs = new Map((agent.skills ?? []).map((ref) => [ref.skill_id, ref]));
        update.skills = Array.from(new Set(skill_ids), (skill_id) => skillRefs.get(skill_id) ?? { skill_id });
      }
      if (plugin_ids) {
        const pluginRefs = new Map((agent.plugins ?? []).map((ref) => [ref.plugin_id, ref]));
        const plugins = Array.from(new Set(plugin_ids), (plugin_id) => pluginRefs.get(plugin_id) ?? { plugin_id });
        const officialPlugins = new Set(plugins.some((ref) => ref.version)
          ? (await listAll<KhaPlugin>(client, '/v1/plugins', { scope: 'official' })).map((plugin) => plugin.id)
          : []);
        update.plugins = plugins.map((ref) => officialPlugins.has(ref.plugin_id) ? { plugin_id: ref.plugin_id } : ref);
      }
      const saved = await client.send<KhaAgent>(path, 'PATCH', update);
      return await reply.send(okEnvelope(agentCapabilities(saved), request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const items: KhaSession[] = [];
      let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({ page_size: '100', order: 'updated_at_desc' });
        if (pageToken) query.set('page_token', pageToken);
        const page = await client.json<KhaList<KhaSession>>(`/v1/sessions?${query.toString()}`);
        items.push(...page.items.filter((session) => session.metadata?.['kimi_code_chat'] === '1'));
        pageToken = page.next_page_token;
      } while (pageToken);
      return await reply.send(okEnvelope({ items }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.post('/hosted-chat/sessions', firstPartyRoute, async (request, reply) => {
    const parsed = createBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ code: 400, msg: 'Invalid Chat configuration', data: null });
    try {
      const client = await createClient();
      const { skill_ids, plugin_ids, ...configuration } = parsed.data;
      let agentOverrides: { skills?: Array<{ skill_id: string; version?: string }>; plugins?: Array<{ plugin_id: string; version?: string }> } | undefined;
      if (skill_ids.length || plugin_ids.length) {
        const [agent, skills, plugins] = await Promise.all([
          client.json<KhaAgent>(`/v1/agents/${configuration.agent_id}`),
          skill_ids.length ? listAll<KhaSkill>(client, '/v1/skills') : Promise.resolve([]),
          plugin_ids.length ? listAll<KhaPlugin>(client, '/v1/plugins') : Promise.resolve([]),
        ]);
        if (skill_ids.some((id) => !skills.some((skill) => skill.id === id && skill.status === 'active')) || plugin_ids.some((id) => !plugins.some((plugin) => plugin.id === id && plugin.status === 'active'))) {
          throw new KhaRequestError(400, 'Selected skill or plugin is unavailable');
        }
        const selectedSkills = [...(agent.skills ?? [])];
        const selectedPlugins = [...(agent.plugins ?? [])];
        for (const id of skill_ids) if (!selectedSkills.some((item) => item.skill_id === id)) selectedSkills.push({ skill_id: id });
        for (const id of plugin_ids) if (!selectedPlugins.some((item) => item.plugin_id === id)) selectedPlugins.push({ plugin_id: id });
        if (selectedSkills.length > 64 || selectedPlugins.length > 64) throw new KhaRequestError(400, 'Too many skills or plugins');
        agentOverrides = { ...(skill_ids.length ? { skills: selectedSkills } : {}), ...(plugin_ids.length ? { plugins: selectedPlugins } : {}) };
      }
      const session = await client.send<KhaSession>('/v1/sessions', 'POST', {
        ...configuration,
        ...(agentOverrides ? { agent_overrides: agentOverrides } : {}),
        metadata: { kimi_code_chat: '1' },
      });
      return await reply.send(okEnvelope(session, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id', firstPartyRoute, async (request, reply) => {
    try {
      return await reply.send(okEnvelope(await ownedSession(await createClient(), sessionId(request)), request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.patch('/hosted-chat/sessions/:id', firstPartyRoute, async (request, reply) => {
    const parsed = renameBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ code: 400, msg: 'Invalid Chat title', data: null });
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      return await reply.send(okEnvelope(await client.send<KhaSession>(`/v1/sessions/${id}`, 'PATCH', parsed.data), request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/events', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const items: unknown[] = [];
      let pageToken: string | undefined;
      let streamCursor: string | undefined;
      do {
        const query = new URLSearchParams({ page_size: '100' });
        if (pageToken) query.set('page_token', pageToken);
        const page = await client.json<KhaList<unknown>>(`/v1/sessions/${id}/events?${query.toString()}`);
        items.push(...page.items);
        streamCursor = page.stream_cursor ?? streamCursor;
        pageToken = page.next_page_token;
      } while (pageToken);
      return await reply.send(okEnvelope({ items, stream_cursor: streamCursor }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/stream', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const cursor = z.object({ cursor: z.string().optional() }).parse(request.query).cursor ?? 'now';
      const query = new URLSearchParams({ cursor, include_deltas: 'true' });
      const response = await client.request(`/v1/sessions/${id}/events/stream?${query.toString()}`, {
        headers: { Accept: 'text/event-stream' },
      });
      if (!response.body) throw new Error('KHA stream has no body');
      return await reply.type('text/event-stream').header('Cache-Control', 'no-cache').send(Readable.from(response.body as AsyncIterable<Uint8Array>));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.post('/hosted-chat/sessions/:id/messages', firstPartyRoute, async (request, reply) => {
    const parsed = messageBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ code: 400, msg: 'Message is empty or too long', data: null });
    try {
      const client = await createClient();
      const id = sessionId(request);
      const session = await ownedSession(client, id);
      if (session.status !== 'idle') return await reply.code(409).send({ code: 409, msg: `Chat is ${session.status}`, data: null });
      const result = await client.send<unknown>(`/v1/sessions/${id}/events`, 'POST', {
        events: [{ type: 'user.message', data: { content: [{ type: 'text', text: parsed.data.text }] } }],
      }, parsed.data.idempotency_key);
      return await reply.send(okEnvelope(result, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.post('/hosted-chat/sessions/:id/interrupt', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const result = await client.send<unknown>(`/v1/sessions/${id}/events`, 'POST', { events: [{ type: 'user.interrupt' }] });
      return await reply.send(okEnvelope(result, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.post('/hosted-chat/sessions/:id/files', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const part = await (request as FastifyRequest & { file(opts?: unknown): Promise<{ filename: string; mimetype: string; file: Readable & { truncated?: boolean } } | undefined> }).file({
        limits: { fileSize: 20 * 1024 * 1024 },
        throwFileSizeLimit: false,
      });
      if (!part) throw new KhaRequestError(400, 'Missing file');
      const bytes = await buffer(part.file);
      if (part.file.truncated || bytes.length > 20 * 1024 * 1024) throw new KhaRequestError(413, 'File exceeds 20 MiB');
      const form = new FormData();
      form.set('file', new Blob([new Uint8Array(bytes)], { type: part.mimetype }), part.filename);
      form.set('purpose', part.mimetype.startsWith('image/') ? 'image' : part.mimetype.startsWith('video/') ? 'video' : 'file-extract');
      const uploaded = await client.json<{ id: string }>('/v1/files', { method: 'POST', body: form });
      if (!uploaded.id.startsWith('file_')) throw new KhaRequestError(502, 'KHA returned an unbindable file ID');
      await client.send(`/v1/sessions/${id}/resources`, 'POST', { type: 'file', file_id: uploaded.id });
      return await reply.send(okEnvelope({ id: uploaded.id, name: part.filename }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/files', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const prefix = z.object({ prefix: z.string().optional() }).parse(request.query).prefix ?? 'output';
      if ((prefix !== 'output' && !prefix.startsWith('output/')) || /(^|[\\/])\.\.([\\/]|$)/.test(prefix)) throw new KhaRequestError(400, 'Invalid output path');
      const result = await client.json<unknown>(`/v1/sessions/${id}/filesystem?${new URLSearchParams({ prefix }).toString()}`);
      return await reply.send(okEnvelope(result, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/artifacts', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const items: KhaArtifact[] = [];
      let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({ session_id: id, page_size: '100' });
        if (pageToken) query.set('page_token', pageToken);
        const page = await client.json<KhaList<KhaArtifact>>(`/v1/artifacts?${query.toString()}`);
        items.push(...page.items.filter((artifact) => artifact.session_id === id));
        pageToken = page.next_page_token;
      } while (pageToken);
      return await reply.send(okEnvelope({ items }, request.id));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/artifacts/:artifactId/content', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const { id, artifactId } = artifactParams.parse(request.params);
      await ownedSession(client, id);
      const artifact = await client.json<KhaArtifact>(`/v1/artifacts/${artifactId}`);
      if (artifact.session_id !== id) throw new KhaRequestError(404, 'Artifact not found');
      const version = z.object({ version: z.string().optional() }).parse(request.query).version ?? artifact.version;
      if (!/^\d+$/.test(version)) throw new KhaRequestError(400, 'Invalid artifact version');
      const response = await client.request(`/v1/artifacts/${artifactId}/content?${new URLSearchParams({ version }).toString()}`);
      if (!response.body) throw new Error('KHA artifact has no body');
      return await reply.type(response.headers.get('content-type') ?? artifact.mime_type).send(Readable.from(response.body as AsyncIterable<Uint8Array>));
    } catch (error) {
      return errorReply(reply, error);
    }
  });

  app.get('/hosted-chat/sessions/:id/files/raw', firstPartyRoute, async (request, reply) => {
    try {
      const client = await createClient();
      const id = sessionId(request);
      await ownedSession(client, id);
      const path = z.object({ path: z.string().startsWith('output/') }).parse(request.query).path;
      if (/(^|[\\/])\.\.([\\/]|$)/.test(path)) throw new KhaRequestError(400, 'Invalid output path');
      const response = await client.request(`/v1/sessions/${id}/filesystem/raw?${new URLSearchParams({ path }).toString()}`);
      if (!response.body) throw new Error('KHA file has no body');
      return await reply.type(response.headers.get('content-type') ?? 'application/octet-stream').send(Readable.from(response.body as AsyncIterable<Uint8Array>));
    } catch (error) {
      return errorReply(reply, error);
    }
  });
}
