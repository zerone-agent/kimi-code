// @vitest-environment jsdom
import { createApp, h, nextTick, ref, type App, type Ref } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import type { AppProvider } from '@moonshot-ai/app-core/api';
import { DaemonKimiWebApi } from '@moonshot-ai/app-core/api';
import { ZERONE_ROUTER_BASE_URL, ZERONE_ROUTER_DASHBOARD_URL } from '@moonshot-ai/app-core/lib';

const fakes = vi.hoisted(() => ({
  client: null as unknown as {
    providers: Ref<AppProvider[]>;
    config: Ref<{ models: Record<string, unknown> }>;
    managedProviderStatus: Ref<string>;
    loadProviders: ReturnType<typeof vi.fn<() => Promise<void>>>;
    loadModels: ReturnType<typeof vi.fn>;
    loadConfig: ReturnType<typeof vi.fn>;
    connectZeroneRouter: ReturnType<typeof vi.fn>;
    refreshProvider: ReturnType<typeof vi.fn>;
    deleteProvider: ReturnType<typeof vi.fn>;
    notify: ReturnType<typeof vi.fn>;
  },
}));

vi.mock('@moonshot-ai/app-client/client', () => ({ useKimiWebClient: () => fakes.client, useWorkbenchClient: () => fakes.client }));
vi.mock('../src/settings/AddProviderPage.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/settings/ProviderBrandIcon.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/settings/ProviderForm.vue', () => ({
  default: {
    props: ['provider'],
    render(this: { provider: AppProvider }) {
      return h('div', { role: 'region', 'aria-label': 'Advanced provider settings' }, this.provider.id);
    },
  },
}));

import ProvidersPanel from '../src/settings/ProvidersPanel.vue';

let app: App | null = null;
let host: HTMLDivElement;
const login = vi.fn();
const routerProvider: AppProvider = {
  id: 'zerone-router',
  displayName: 'Zerone Router',
  type: 'openai',
  baseUrl: ZERONE_ROUTER_BASE_URL,
  hasApiKey: true,
  isZeroneRouter: true,
  status: 'connected',
  models: ['zerone-router/auto', 'zerone-router/kimi-example'],
};

beforeEach(() => {
  login.mockReset();
  fakes.client = {
    providers: ref([]),
    config: ref({ models: {
      'zerone-router/auto': { provider: 'zerone-router', model: 'auto', maxContextSize: 512000 },
      'zerone-router/kimi-example': { provider: 'zerone-router', model: 'kimi-example', maxContextSize: 512000 },
    } }),
    managedProviderStatus: ref('unauthenticated'),
    loadProviders: vi.fn().mockResolvedValue(undefined),
    loadModels: vi.fn().mockResolvedValue(true),
    loadConfig: vi.fn().mockResolvedValue('committed'),
    connectZeroneRouter: vi.fn().mockResolvedValue(null),
    refreshProvider: vi.fn().mockResolvedValue(true),
    deleteProvider: vi.fn().mockResolvedValue({ deleted: 'zerone-router' }),
    notify: vi.fn(),
  };
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  app?.unmount();
  app = null;
  host.remove();
});

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index++) {
    await Promise.resolve();
    await nextTick();
  }
}

async function mount(): Promise<void> {
  app = createApp({ render: () => h(ProvidersPanel, { onLogin: login }) });
  app.use(createKimiI18n({ locale: 'en' }));
  app.mount(host);
  await settle();
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(host.querySelectorAll('button')).find((entry) => entry.textContent?.includes(label));
  expect(found, `button ${label}`).toBeDefined();
  return found!;
}

async function openRouter(): Promise<void> {
  button('Zerone Router').click();
  await settle();
}

async function enterKey(): Promise<void> {
  const input = host.querySelector<HTMLInputElement>('input[type="password"]');
  expect(input).not.toBeNull();
  expect(input!.value).toBe('');
  input!.value = 'YOUR_API_KEY';
  input!.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

it('connects independently of Kimi and waits for verification before reporting success', async () => {
  const connection = Promise.withResolvers<string | null>();
  fakes.client.connectZeroneRouter.mockReturnValue(connection.promise);
  await mount();
  await openRouter();
  await enterKey();
  button('Connect').click();
  await nextTick();

  expect(fakes.client.connectZeroneRouter).toHaveBeenCalledExactlyOnceWith('YOUR_API_KEY');
  expect(login).not.toHaveBeenCalled();
  expect(fakes.client.notify).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>('input[type="password"]')!.disabled).toBe(true);

  fakes.client.providers.value = [routerProvider];
  connection.resolve(null);
  await settle();

  expect(fakes.client.notify).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
  expect(host.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('');
  expect(host.textContent).toContain('auto');
  expect(host.textContent).toContain('kimi-example');
  expect(host.textContent).toContain('500K');
  expect(Array.from(host.querySelectorAll('.zrp-model-list .zrp-context'), (entry) => entry.textContent)).toEqual(['500k', '500k']);
  expect(host.querySelector('a')?.getAttribute('href')).toBe(ZERONE_ROUTER_DASHBOARD_URL);
});

it('shows a rejected connection without reporting success or navigating away', async () => {
  fakes.client.connectZeroneRouter.mockResolvedValue('Unable to verify this key');
  await mount();
  await openRouter();
  await enterKey();
  button('Connect').click();
  await settle();

  expect(host.textContent).toContain('Unable to verify this key');
  expect(fakes.client.notify).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>('input[type="password"]')!.disabled).toBe(false);
});

it('refreshes stored credentials without a key and reports a failed refresh honestly', async () => {
  fakes.client.providers.value = [routerProvider];
  fakes.client.refreshProvider.mockResolvedValue(false);
  await mount();
  await openRouter();
  button('Refresh models').click();
  await settle();

  expect(fakes.client.refreshProvider).toHaveBeenCalledExactlyOnceWith('zerone-router');
  expect(fakes.client.connectZeroneRouter).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Failed to refresh models');
  expect(fakes.client.notify).not.toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
});

it('updates a stored key and refreshes models using the existing provider', async () => {
  fakes.client.providers.value = [routerProvider];
  await mount();
  await openRouter();
  await enterKey();
  button('Update key').click();
  await settle();
  expect(fakes.client.connectZeroneRouter).toHaveBeenCalledExactlyOnceWith('YOUR_API_KEY');
  expect(host.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('');
  fakes.client.notify.mockClear();

  button('Refresh models').click();
  await settle();
  expect(fakes.client.refreshProvider).toHaveBeenCalledExactlyOnceWith('zerone-router');
  expect(fakes.client.notify).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
});

it('opens advanced model settings and requires confirmation before disconnecting', async () => {
  fakes.client.providers.value = [routerProvider];
  await mount();
  await openRouter();
  button('Disconnect').click();
  await nextTick();
  expect(fakes.client.deleteProvider).not.toHaveBeenCalled();
  button('Cancel').click();
  await nextTick();
  button('Advanced model settings').click();
  await nextTick();
  expect(host.querySelector('[aria-label="Advanced provider settings"]')?.textContent).toBe('zerone-router');
});

it('disconnects only Router after confirmation and returns to the provider list', async () => {
  const kimi: AppProvider = { id: 'managed:kimi-code', type: 'kimi', hasApiKey: true, status: 'connected' };
  const deletion = Promise.withResolvers<{ deleted: string }>();
  fakes.client.providers.value = [kimi, routerProvider];
  fakes.client.deleteProvider.mockReturnValue(deletion.promise);
  await mount();
  await openRouter();
  button('Disconnect').click();
  await nextTick();
  button('Confirm disconnect').click();
  await nextTick();
  expect(host.querySelector('input[type="password"]')).not.toBeNull();
  fakes.client.providers.value = [kimi];
  deletion.resolve({ deleted: 'zerone-router' });
  await settle();

  expect(fakes.client.deleteProvider).toHaveBeenCalledExactlyOnceWith('zerone-router');
  expect(fakes.client.providers.value).toEqual([kimi]);
  expect(host.querySelector('input[type="password"]')).toBeNull();
  expect(host.textContent).toContain('Kimi Subscription');
});

it('keeps configured Router in built-in subscriptions without experimental settings', async () => {
  fakes.client.providers.value = [routerProvider];
  await mount();
  const routerRows = Array.from(host.querySelectorAll('button')).filter((entry) => entry.textContent?.includes('Zerone Router'));
  expect(routerRows).toHaveLength(1);
  expect(routerRows[0]?.closest('.settings-group')?.previousElementSibling?.textContent).toBe('Built-in subscriptions');
  await openRouter();
  expect(host.querySelector('input[type="password"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Advanced provider settings"]')).toBeNull();
});

it('requires editing the existing provider when its id conflicts with the built-in connection', async () => {
  fakes.client.providers.value = [{ ...routerProvider, displayName: 'Private models', baseUrl: 'https://example.test/v1', isZeroneRouter: false }];
  await mount();
  await openRouter();
  expect(host.querySelector('input[type="password"]')).toBeNull();
  button('Edit existing provider').click();
  await nextTick();
  expect(host.querySelector('[aria-label="Advanced provider settings"]')?.textContent).toBe('zerone-router');
});

it('keeps a custom provider with the same id and another endpoint out of the built-in connection', async () => {
  fakes.client.providers.value = [{ ...routerProvider, displayName: 'Private models', baseUrl: 'https://example.test/v1', isZeroneRouter: false }];
  await mount();
  button('Private models').click();
  await nextTick();
  expect(host.querySelector('[aria-label="Advanced provider settings"]')?.textContent).toBe('zerone-router');
  expect(fakes.client.connectZeroneRouter).not.toHaveBeenCalled();
});

it.each([
  { name: 'Built-in Router', identity: true },
  { name: 'Registry models', identity: false },
  { name: 'OAuth models', identity: false },
  { name: 'Existing custom models', identity: undefined },
])('preserves $name ownership after loading the provider response through the real client', async ({ name, identity }) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    code: 0,
    msg: '',
    request_id: 'provider-example',
    data: { items: [{
      id: 'zerone-router',
      display_name: name,
      type: 'openai',
      base_url: ZERONE_ROUTER_BASE_URL,
      has_api_key: true,
      status: 'connected',
      is_zerone_router: identity,
    }] },
  })));
  const api = new DaemonKimiWebApi({
    origin: 'https://example.test',
    identity: { clientId: 'test-client', clientName: 'Test', clientVersion: '0', clientUiMode: 'web' },
  });
  fakes.client.loadProviders.mockImplementation(async () => {
    fakes.client.providers.value = await api.listProviders();
  });

  await mount();
  expect(host.textContent?.includes(name)).toBe(identity !== true);
  await openRouter();
  expect(host.querySelector('input[type="password"]') !== null).toBe(identity === true);
  expect(Array.from(host.querySelectorAll('button')).some((entry) => entry.textContent?.includes('Update key'))).toBe(identity === true);
  if (identity !== true) {
    button('Edit existing provider').click();
    await nextTick();
  }
  expect(host.querySelector('[aria-label="Advanced provider settings"]')?.textContent).toBe(identity === true ? undefined : 'zerone-router');
  expect(fakes.client.connectZeroneRouter).not.toHaveBeenCalled();
});
