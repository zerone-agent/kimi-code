import { describe, expect, it, vi } from 'vitest';

import type { ManagedKimiConfigShape } from '../src/managed-kimi-code';
import {
  applyZeroneRouterConfig,
  fetchZeroneRouterModels,
  isZeroneRouterProvider,
  ZERONE_ROUTER_BASE_URL,
  ZERONE_ROUTER_PROVIDER_ID,
} from '../src/zerone-router';

describe('Zerone Router connection', () => {
  it('fetches the fixed catalog without following redirects and prefers auto', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      data: [{ id: 'kimi-example' }, { id: 'auto' }, { id: 'k2-example' }, { id: 'auto' }],
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchZeroneRouterModels('YOUR_API_KEY')).resolves.toEqual([
      { id: 'auto' }, { id: 'k2-example' }, { id: 'kimi-example' },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(`${ZERONE_ROUTER_BASE_URL}/models`, {
      headers: { Authorization: 'Bearer YOUR_API_KEY', Accept: 'application/json' },
      signal: expect.any(AbortSignal),
      redirect: 'error',
    });
  });

  it.each([
    ['kimi', true],
    ['kimi-example', true],
    ['kimi_example', true],
    ['kimi/example', true],
    ['k2', true],
    ['k2-example', true],
    ['k3.1-pro', true],
    ['k3.1-pro-highspeed', true],
    ['k3.1.2-example', true],
    ['kimi-30-example', true],
    ['kimi-3.1-example', true],
    ['kimi-3-k3.1-pro', false],
    ['kimi-3-k3.1-pro-highspeed', false],
    ['kimi-3-example', false],
    ['KIMI-3-example', false],
    ['kimismatch', false],
    ['kitchen', false],
    ['k2example', false],
    ['k2.', false],
    ['k2..1', false],
    ['kimi-', false],
    ['k2-', false],
    ['claude-example', false],
    ['gpt-example', false],
    ['other/kimi-example', false],
    ['auto-example', false],
  ] as const)('offers %s only when it belongs to a supported Kimi provider family', async (id, supported) => {
    const models = [{ id: 'auto' }, { id }];
    const expected = supported ? models : [{ id: 'auto' }];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: models })));
    await expect(fetchZeroneRouterModels('YOUR_API_KEY')).resolves.toEqual(expected);

    const config: ManagedKimiConfigShape = { providers: {} };
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models });
    expect(Object.values(config.models ?? {}).map((model) => model.model)).toEqual(expected.map((model) => model.id));
  });

  it.each(['gpt-example', 'kimi-3-example'])('rejects an unsupported-only catalog containing %s without changing a working connection', async (id) => {
    const models = [{ id }];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: models })));
    await expect(fetchZeroneRouterModels('YOUR_API_KEY')).rejects.toThrow('No supported Zerone Router models are available.');
    const config: ManagedKimiConfigShape = { providers: {} };
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'auto' }] });
    const before = structuredClone(config);
    expect(() => applyZeroneRouterConfig(config, { apiKey: 'YOUR_NEW_API_KEY', models })).toThrow('No supported Zerone Router models are available.');
    expect(config).toEqual(before);
  });

  it.each([
    {},
    { data: [] },
    { data: [{ id: 'auto' }, { id: '' }] },
    { data: [{ id: 'auto' }, {}] },
    { data: [{ id: ' auto ' }] },
    { data: [{ id: String.fromCharCode(0) }] },
  ])('rejects incomplete catalogs without applying a partial list: %j', async (payload) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)));
    await expect(fetchZeroneRouterModels('YOUR_API_KEY')).rejects.toThrow('Invalid Zerone Router model catalog.');
  });

  it.each([
    () => Promise.resolve(new Response('YOUR_API_KEY private upstream response', { status: 401 })),
    () => Promise.resolve(new Response('YOUR_API_KEY private upstream response', { status: 503 })),
    () => Promise.resolve(new Response('YOUR_API_KEY invalid JSON')),
    () => Promise.reject(new Error('YOUR_API_KEY private network detail')),
  ])('does not expose upstream content or credentials in failures', async (response) => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(response));
    const failure = await fetchZeroneRouterModels('YOUR_API_KEY').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).not.toContain('YOUR_API_KEY');
    expect(String(failure)).not.toContain('private');
  });

  it('adds a usable default without changing other providers, tools or models', () => {
    const config: ManagedKimiConfigShape = {
      providers: { example: { type: 'openai', baseUrl: 'https://example.test/v1' } },
      models: { example: { provider: 'example', model: 'example', maxContextSize: 16000 } },
      services: { moonshotSearch: { baseUrl: 'https://example.test/search' } },
    };
    const before = structuredClone(config);
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'kimi-example' }, { id: 'auto' }] });

    expect(config.providers['example']).toEqual(before.providers['example']);
    expect(config.models?.['example']).toEqual(before.models?.['example']);
    expect(config.services).toEqual(before.services);
    expect(config.defaultModel).toBe('zerone-router/auto');
    expect(config.models?.['zerone-router/auto']).toEqual({
      provider: ZERONE_ROUTER_PROVIDER_ID,
      model: 'auto',
      maxContextSize: 512000,
      capabilities: ['tool_use'],
    });
    expect(config.models?.['zerone-router/kimi-example']?.maxContextSize).toBe(512000);
    expect(config.providers[ZERONE_ROUTER_PROVIDER_ID]).toMatchObject({
      type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL, apiKey: 'YOUR_API_KEY', modelSource: 'discover',
    });
  });

  it('preserves aliases, advanced settings and the selected model when updating the key', () => {
    const config: ManagedKimiConfigShape = {
      providers: { [ZERONE_ROUTER_PROVIDER_ID]: {
        type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL, apiKeyEnv: 'EXAMPLE_API_KEY', displayName: 'My Router',
      } },
      models: {
        'my-model': {
          provider: ZERONE_ROUTER_PROVIDER_ID, model: 'kimi-example', maxContextSize: 64000,
          capabilities: ['image_in', 'tool_use'], overrides: { maxOutputSize: 4096 },
        },
      },
      defaultModel: 'my-model',
      thinking: { enabled: false },
    };
    const oldModel = structuredClone(config.models?.['my-model']);
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'kimi-example' }, { id: 'auto' }] });

    expect(config.models?.['my-model']).toEqual(oldModel);
    expect(config.models?.['zerone-router/auto']?.maxContextSize).toBe(512000);
    expect(config.models?.['zerone-router/kimi-example']).toBeUndefined();
    expect(config.defaultModel).toBe('my-model');
    expect(config.thinking).toEqual({ enabled: false });
    expect(config.providers[ZERONE_ROUTER_PROVIDER_ID]).toMatchObject({ apiKey: 'YOUR_API_KEY', displayName: 'My Router' });
    expect(config.providers[ZERONE_ROUTER_PROVIDER_ID]).not.toHaveProperty('apiKeyEnv');
  });

  it('preserves another provider default and clears a retired Router default', () => {
    const config: ManagedKimiConfigShape = {
      providers: {},
      models: { example: { provider: 'example', model: 'model', maxContextSize: 1000 } },
      defaultModel: 'example',
    };
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'kimi-retired' }] });
    expect(config.defaultModel).toBe('example');
    config.defaultModel = 'zerone-router/kimi-retired';
    config.thinking = { enabled: true };
    applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'auto' }] });
    expect(config.models?.['zerone-router/kimi-retired']).toBeUndefined();
    expect(config.defaultModel).toBeUndefined();
    expect(config.thinking).toBeUndefined();
  });

  it.each<ManagedKimiConfigShape>([
    { providers: { [ZERONE_ROUTER_PROVIDER_ID]: { type: 'openai', baseUrl: 'https://example.test/v1' } } },
    { providers: { [ZERONE_ROUTER_PROVIDER_ID]: { type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL, source: { kind: 'apiJson' } } } },
    { providers: {}, models: { 'zerone-router/auto': { provider: 'example', model: 'example' } } },
  ])('rejects ownership conflicts without modifying configuration', (initial) => {
    const config: ManagedKimiConfigShape = structuredClone(initial);
    const before = structuredClone(config);
    expect(() => applyZeroneRouterConfig(config, { apiKey: 'YOUR_API_KEY', models: [{ id: 'auto' }] })).toThrow();
    expect(config).toEqual(before);
  });

  it.each([
    ['zerone-router', { type: 'openai', baseUrl: `${ZERONE_ROUTER_BASE_URL}/` }, true],
    ['custom', { type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL }, false],
    ['zerone-router', { type: 'anthropic', baseUrl: ZERONE_ROUTER_BASE_URL }, false],
    ['zerone-router', { type: 'openai', baseUrl: `${ZERONE_ROUTER_BASE_URL}?key=value` }, false],
    ['zerone-router', { type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL, oauth: {} }, false],
    ['zerone-router', { type: 'openai', baseUrl: ZERONE_ROUTER_BASE_URL, source: { kind: 'apiJson' } }, false],
  ] as const)('recognizes only the built-in provider %s %j', (id, provider, expected) => {
    expect(isZeroneRouterProvider(id, provider)).toBe(expected);
  });
});
