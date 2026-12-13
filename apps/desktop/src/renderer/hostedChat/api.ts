import { ref } from 'vue';
import { getCredential } from '@moonshot-ai/app-core/lib';
import { resolveServerOrigin } from '../api/config';

export interface HostedSession {
  id: string;
  title: string;
  status: 'idle' | 'running' | 'stopping' | 'terminated';
  agent_id: string;
  environment_id: string;
  updated_at: string;
  resources?: Array<{ type: string; file_id?: string }>;
  agent_overrides?: { skills?: Array<{ skill_id: string }>; plugins?: Array<{ plugin_id: string }> };
}

export interface HostedEvent {
  id: string;
  type: string;
  data?: Record<string, unknown>;
  processed_at?: string;
  session_thread_id?: string;
}

export interface HostedFile {
  name: string;
  path: string;
  is_dir: boolean;
  size_bytes: number;
  artifact_id?: string;
  version?: string;
  mime_type?: string;
}

export interface HostedArtifact {
  id: string;
  session_id: string;
  name: string;
  path: string;
  mime_type: string;
  size_bytes: number;
  version: string;
  delivered_at: string;
}

interface HostedAgent {
  id: string;
  name: string;
  scope?: string;
  tools?: Array<{ type: string; name?: string }>;
}

export interface HostedEnvironment {
  id: string;
  name: string;
  scope?: string;
  build_status?: string;
  archived_at?: string;
  config?: { type: string };
}

export interface HostedConfig {
  configured: boolean;
  agents: HostedAgent[];
  environments: HostedEnvironment[];
  skills: Array<{ id: string; name: string; display_name?: string; description: string; status: string; icon_url?: string }>;
  plugins: Array<{ id: string; display_name: string; description: string; status: string; icon_url?: string }>;
  capability_error: string | null;
}

export interface HostedCapabilitySelection {
  skill_ids?: string[];
  plugin_ids?: string[];
}

export interface HostedAgentCapabilities extends Required<HostedCapabilitySelection> {
  id: string;
  version: string;
  editable: boolean;
}

interface Envelope<T> {
  code: number;
  msg: string;
  data: T;
}

export class HostedChatRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function endpoint(path: string): string {
  return `${resolveServerOrigin()}/api/v1/hosted-chat${path}`;
}

function headers(extra?: HeadersInit): Headers {
  const value = new Headers(extra);
  const token = getCredential();
  if (token) value.set('Authorization', `Bearer ${token}`);
  return value;
}

async function response<T>(res: Response): Promise<T> {
  const body = await res.json() as Envelope<T>;
  if (!res.ok || body.code !== 0) throw new HostedChatRequestError(res.status, body.msg || `Request failed (${res.status})`);
  return body.data;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return response<T>(await fetch(endpoint(path), { ...init, headers: headers(init?.headers) }));
}

function json<T>(path: string, method: 'POST' | 'PATCH' | 'PUT', body: unknown): Promise<T> {
  return request<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export interface HostedChatCredentials {
  source: 'local' | 'environment' | null;
}

export const hostedSessions = ref<HostedSession[]>([]);

let sessionsRequest = 0;

export async function refreshHostedSessions(refresh = false): Promise<void> {
  const requestId = ++sessionsRequest;
  const result = await request<{ items: HostedSession[] }>(refresh ? '/sessions?refresh=1' : '/sessions');
  if (requestId === sessionsRequest) hostedSessions.value = result.items;
}

export const hostedChatApi = {
  credentials: () => request<HostedChatCredentials>('/credentials'),
  saveCredentials: (key: string) => json<HostedChatCredentials>('/credentials', 'PUT', { api_key: key }),
  config: () => request<HostedConfig>('/config'),
  agentCapabilities: (id: string) => request<HostedAgentCapabilities>(`/agents/${encodeURIComponent(id)}/capabilities`),
  saveAgentCapabilities: (id: string, version: string, changes: HostedCapabilitySelection) =>
    json<HostedAgentCapabilities>(`/agents/${encodeURIComponent(id)}/capabilities`, 'PATCH', { ...changes, version }),
  session: (id: string) => request<HostedSession>(`/sessions/${encodeURIComponent(id)}`),
  create: (agentId: string, environmentId: string, title: string) => json<HostedSession>('/sessions', 'POST', {
    agent_id: agentId,
    environment_id: environmentId,
    title,
  }),
  rename: (id: string, title: string) => json<HostedSession>(`/sessions/${encodeURIComponent(id)}`, 'PATCH', { title }),
  events: (id: string, refresh = false) => request<{ session?: HostedSession; items: HostedEvent[]; stream_cursor?: string }>(`/sessions/${encodeURIComponent(id)}/events${refresh ? '?refresh=1' : ''}`),
  message: (id: string, text: string, idempotencyKey: string) => json<unknown>(`/sessions/${encodeURIComponent(id)}/messages`, 'POST', { text, idempotency_key: idempotencyKey }),
  interrupt: (id: string) => json<unknown>(`/sessions/${encodeURIComponent(id)}/interrupt`, 'POST', {}),
  files: (id: string, prefix = 'output') => request<{ items: HostedFile[] } | HostedFile[]>(`/sessions/${encodeURIComponent(id)}/files?${new URLSearchParams({ prefix })}`),
  artifacts: (id: string) => request<{ items: HostedArtifact[] }>(`/sessions/${encodeURIComponent(id)}/artifacts`),
  async upload(id: string, file: File): Promise<{ id: string; name: string }> {
    const form = new FormData();
    form.set('file', file);
    return request<{ id: string; name: string }>(`/sessions/${encodeURIComponent(id)}/files`, { method: 'POST', body: form });
  },
  async rawFile(id: string, path: string): Promise<Blob> {
    const res = await fetch(endpoint(`/sessions/${encodeURIComponent(id)}/files/raw?${new URLSearchParams({ path })}`), { headers: headers() });
    if (!res.ok) {
      const content = await res.json().catch(() => undefined) as { msg?: string } | undefined;
      throw new Error(content?.msg ?? `File download failed (${res.status})`);
    }
    return res.blob();
  },
  async artifactContent(id: string, artifactId: string, version: string): Promise<Blob> {
    const res = await fetch(endpoint(`/sessions/${encodeURIComponent(id)}/artifacts/${encodeURIComponent(artifactId)}/content?${new URLSearchParams({ version })}`), { headers: headers() });
    if (!res.ok) {
      const content = await res.json().catch(() => undefined) as { msg?: string } | undefined;
      throw new Error(content?.msg ?? `Artifact download failed (${res.status})`);
    }
    return res.blob();
  },
  stream(id: string, cursor: string | undefined, signal: AbortSignal): Promise<Response> {
    const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
    return fetch(endpoint(`/sessions/${encodeURIComponent(id)}/stream${query}`), {
      headers: headers({ Accept: 'text/event-stream' }),
      signal,
    });
  },
};
