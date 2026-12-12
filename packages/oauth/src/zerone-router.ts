import type { ManagedKimiConfigShape } from './managed-kimi-code';
import { isRecord } from './utils';

export const ZERONE_ROUTER_PROVIDER_ID = 'zerone-router';
export const ZERONE_ROUTER_NAME = 'Zerone Router';
export const ZERONE_ROUTER_BASE_URL = 'https://router.zerone.life/v1';
export const ZERONE_ROUTER_DASHBOARD_URL = 'https://router.zerone.life/dashboard/';
export const ZERONE_ROUTER_CONTEXT_SIZE = 512000;

export interface ZeroneRouterModel {
  readonly id: string;
}

export function isZeroneRouterProvider(
  id: string,
  provider: { type?: string; baseUrl?: string; oauth?: unknown; source?: unknown },
): boolean {
  if (id !== ZERONE_ROUTER_PROVIDER_ID || provider.type !== 'openai' || provider.oauth !== undefined || provider.source !== undefined) {
    return false;
  }
  if (provider.baseUrl === undefined) return false;
  try {
    const url = new URL(provider.baseUrl);
    return url.href.replace(/\/$/, '') === ZERONE_ROUTER_BASE_URL;
  } catch {
    return false;
  }
}

function normalizedModels(value: unknown): ZeroneRouterModel[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Invalid Zerone Router model catalog.');
  }
  const ids = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry['id'] !== 'string' || entry['id'].length === 0 || /[\p{Cc}\s]/u.test(entry['id'])) {
      throw new Error('Invalid Zerone Router model catalog.');
    }
    if (/^kimi-3-/i.test(entry['id'])) continue;
    if (entry['id'] === 'auto' || /^(?:kimi(?:[-_/].+)?|k\d+(?:\.\d+)*(?:-.+)?)$/i.test(entry['id'])) {
      ids.add(entry['id']);
    }
  }
  if (ids.size === 0) throw new Error('No supported Zerone Router models are available.');
  return [...ids]
    .toSorted((left, right) => left === 'auto' ? -1 : right === 'auto' ? 1 : left.localeCompare(right))
    .map((id) => ({ id }));
}

function normalizedApiKey(apiKey: string): string {
  const key = apiKey.trim();
  if (key.length === 0 || /\s/.test(key)) {
    throw new Error('A valid Zerone Router API key is required.');
  }
  return key;
}

export async function fetchZeroneRouterModels(apiKey: string): Promise<readonly ZeroneRouterModel[]> {
  const key = normalizedApiKey(apiKey);
  let response: Response;
  try {
    response = await fetch(`${ZERONE_ROUTER_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
  } catch {
    throw new Error('Unable to reach Zerone Router. Please try again.');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('Zerone Router rejected the API key.');
  }
  if (!response.ok) {
    throw new Error('Unable to fetch the Zerone Router model catalog.');
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Invalid Zerone Router model catalog.');
  }
  if (!isRecord(payload)) throw new Error('Invalid Zerone Router model catalog.');
  return normalizedModels(payload['data']);
}

export function applyZeroneRouterConfig(
  config: ManagedKimiConfigShape,
  input: { apiKey: string; models: readonly ZeroneRouterModel[] },
): void {
  const apiKey = normalizedApiKey(input.apiKey);
  const models = normalizedModels(input.models);
  const existing = config.providers[ZERONE_ROUTER_PROVIDER_ID];
  if (existing !== undefined && (
    !isZeroneRouterProvider(ZERONE_ROUTER_PROVIDER_ID, {
      type: typeof existing['type'] === 'string' ? existing['type'] : undefined,
      baseUrl: typeof existing['baseUrl'] === 'string' ? existing['baseUrl'] : undefined,
      oauth: existing['oauth'],
      source: existing['source'],
    })
  )) {
    throw new Error('The Zerone Router provider ID is already used by another provider.');
  }
  const nextModels = { ...config.models };
  const available = new Set(models.map((model) => model.id));
  const retained = new Set<string>();
  const removedAliases = new Set<string>();
  for (const [alias, model] of Object.entries(nextModels)) {
    if (model.provider !== ZERONE_ROUTER_PROVIDER_ID) continue;
    if (typeof model.model === 'string' && available.has(model.model)) {
      retained.add(model.model);
    } else {
      delete nextModels[alias];
      removedAliases.add(alias);
    }
  }
  for (const model of models) {
    if (retained.has(model.id)) continue;
    const alias = `${ZERONE_ROUTER_PROVIDER_ID}/${model.id}`;
    if (nextModels[alias] !== undefined) {
      throw new Error('A Zerone Router model alias is already used by another model.');
    }
    nextModels[alias] = {
      provider: ZERONE_ROUTER_PROVIDER_ID,
      model: model.id,
      maxContextSize: ZERONE_ROUTER_CONTEXT_SIZE,
      capabilities: ['tool_use'],
    };
  }
  const provider: Record<string, unknown> = {
    ...existing,
    type: 'openai',
    baseUrl: ZERONE_ROUTER_BASE_URL,
    displayName: existing?.['displayName'] ?? ZERONE_ROUTER_NAME,
    modelSource: 'discover',
    apiKey,
  };
  delete provider['apiKeyEnv'];
  config.providers[ZERONE_ROUTER_PROVIDER_ID] = provider;
  config.models = nextModels;
  if (config.defaultModel !== undefined && removedAliases.has(config.defaultModel)) {
    config.defaultModel = undefined;
    config.thinking = undefined;
  } else if (config.defaultModel === undefined && existing === undefined) {
    const firstModel = models[0];
    config.defaultModel = Object.entries(nextModels).find(([, model]) =>
      model.provider === ZERONE_ROUTER_PROVIDER_ID && model.model === firstModel?.id,
    )?.[0];
    config.thinking = { ...config.thinking, enabled: false };
  }
}
