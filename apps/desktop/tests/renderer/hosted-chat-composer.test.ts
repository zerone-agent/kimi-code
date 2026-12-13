// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, ref, type App } from 'vue';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { deferred } from '@moonshot-ai/testkit/fixtures';
import HostedChatView from '../../src/renderer/hostedChat/HostedChatView.vue';
import HostedChatPluginsView from '../../src/renderer/hostedChat/HostedChatPluginsView.vue';
import HostedChatInspirationView from '../../src/renderer/hostedChat/HostedChatInspirationView.vue';
import HostedChatCredentialsSettings from '../../src/renderer/hostedChat/HostedChatCredentialsSettings.vue';
import { createHostedChatSetup } from '../../src/renderer/hostedChat/setup';
import { hostedChatApi, type HostedEvent } from '../../src/renderer/hostedChat/api';

vi.mock('../../src/renderer/hostedChat/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/renderer/hostedChat/api')>(),
  hostedChatApi: {
    config: vi.fn(), create: vi.fn(), message: vi.fn(), upload: vi.fn(), session: vi.fn(),
    events: vi.fn(), files: vi.fn(), artifacts: vi.fn(), stream: vi.fn(), agentCapabilities: vi.fn(), saveAgentCapabilities: vi.fn(),
    credentials: vi.fn(), saveCredentials: vi.fn(), rename: vi.fn(),
  },
  refreshHostedSessions: vi.fn().mockResolvedValue(undefined),
}));

let app: App | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  app?.unmount();
  host?.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const session = {
  id: 'sesn_example', title: 'Summarize this file', status: 'running',
  agent_id: 'agent_example', environment_id: 'env_ready', updated_at: '2026-01-01T00:00:00Z',
} as const;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.mocked(hostedChatApi.config).mockResolvedValue({
    configured: true,
    agents: [
      { id: 'agent_project', name: 'Default', scope: 'project' },
      { id: 'agent_research', name: 'Research', scope: 'project' },
      { id: 'agent_example', name: 'Default', scope: 'official', tools: [{ type: 'agent_toolset', name: 'agent_toolset_20261101' }] },
      { id: 'agent_finance_research', name: '金融调研', scope: 'official' },
      { id: 'agent_finance_briefing', name: '金融简报', scope: 'project' },
    ],
    environments: [
      { id: 'env_old', name: '默认执行环境', scope: 'official', config: { type: 'cloud' }, build_status: 'ready' },
      { id: 'env_building', name: '默认执行环境 (20261101)', scope: 'official', config: { type: 'cloud' }, build_status: 'building' },
      { id: 'env_ready', name: '默认执行环境 (20261101)', scope: 'official', config: { type: 'cloud' }, build_status: 'ready' },
    ],
    skills: [
      { id: 'skill_example', name: 'summarize-documents', display_name: 'Summarize', description: 'Summarize documents', status: 'active', icon_url: 'https://images.example.test/skill.png' },
      { id: 'skill_research', name: 'research', display_name: 'Research', description: 'Plan research', status: 'active' },
    ],
    plugins: [
      { id: 'plg_example', display_name: 'Document search', description: 'Search documents', status: 'active', icon_url: 'https://images.example.test/plugin.png' },
      { id: 'plg_linked', display_name: 'Database', description: 'Query records', status: 'active' },
    ],
    capability_error: null,
  });
  vi.mocked(hostedChatApi.agentCapabilities).mockImplementation(async (id) => ({
    id, version: '1', editable: id !== 'agent_example', skill_ids: ['skill_example'], plugin_ids: id === 'agent_example' ? ['plg_linked'] : [],
  }));
  vi.mocked(hostedChatApi.saveAgentCapabilities).mockImplementation(async (id, _version, changes) => ({
    id, version: '2', editable: true, skill_ids: ['skill_example'], plugin_ids: [], ...changes,
  }));
  vi.mocked(hostedChatApi.create).mockResolvedValue(session);
  vi.mocked(hostedChatApi.upload).mockResolvedValue({ id: 'file_example', name: 'notes.txt' });
  vi.mocked(hostedChatApi.session).mockResolvedValue(session);
  vi.mocked(hostedChatApi.events).mockResolvedValue({ items: [{ id: 'evt_example', type: 'user.message', data: { content: [{ type: 'text', text: 'Summarize this file' }] } }] });
  vi.mocked(hostedChatApi.files).mockResolvedValue([]);
  vi.mocked(hostedChatApi.artifacts).mockResolvedValue({ items: [] });
  vi.mocked(hostedChatApi.stream).mockImplementation(() => new Promise(() => undefined));
});

function mountChat(initialId?: string) {
  const id = ref(initialId);
  const research = ref(false);
  const pluginsOpen = ref(false);
  const inspirationOpen = ref(false);
  const i18n = createKimiI18n({ locale: 'en' });
  const setup = createHostedChatSetup(i18n.global.t);
  const root = document.createElement('div');
  host = root;
  document.body.append(root);
  app = createApp({ render: () => inspirationOpen.value
    ? h(HostedChatInspirationView, { onChoose: (prompt, card) => { setup.useInspiration(prompt, card); id.value = undefined; inspirationOpen.value = false; } })
    : pluginsOpen.value
      ? h(HostedChatPluginsView, { setup })
      : h(HostedChatView, { setup, id: id.value, research: research.value, onOpen: (value) => { id.value = value; research.value = false; } }),
  }).use(i18n);
  app.mount(root);
  return { root, pluginsOpen, inspirationOpen, setup, id, research };
}

it('shows a single work fold with tool disclosures and preserves the failure message', async () => {
  vi.mocked(hostedChatApi.session).mockResolvedValueOnce({ ...session, status: 'idle' });
  vi.mocked(hostedChatApi.events).mockResolvedValueOnce({ items: [
    { id: 'user', type: 'user.message', data: { content: [{ type: 'text', text: 'Find the files' }] } },
    { id: 'first_thought', type: 'agent.thinking', data: { content: [{ type: 'thinking', thinking: 'Search the project' }] } },
    { id: 'start_1', type: 'agent.tool_use', data: { tool_use: { id: 'call_1', name: 'glob' } } },
    { id: 'result_1', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'call_1', content: [{ type: 'text', text: 'No files found' }], is_error: false } } },
    { id: 'progress', type: 'agent.message', data: { content: [{ type: 'text', text: 'I will check another folder.' }] } },
    { id: 'thought', type: 'agent.thinking', data: { content: [{ type: 'thinking', thinking: 'Check another location' }] } },
    { id: 'start_2', type: 'agent.tool_use', data: { tool_use: { id: 'call_2', name: 'glob' } } },
    { id: 'result_2', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'call_2', content: [{ type: 'text', text: 'Found notes.txt' }], is_error: false } } },
    { id: 'error', type: 'session.error', data: { error_type: 'rate_limited', message: 'The model is rate limited.' } },
  ] });
  const { root } = mountChat(session.id);
  await vi.waitFor(() => expect(root.querySelector('article.status')?.textContent).toContain('The model is rate limited.'));
  const group = root.querySelector('article.work')!;
  const toggle = group.querySelector<HTMLButtonElement>('.tf-head')!;
  expect(toggle.textContent).toContain('Work details');
  expect(root.textContent).not.toContain('No files found');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('article.assistant')?.textContent).toContain('I will check another folder.');

  toggle.click();
  await vi.waitFor(() => expect(group.querySelector('.tf-body.open')).not.toBeNull());
  expect(root.querySelectorAll('.tf-head')).toHaveLength(1);
  const steps = [...group.querySelectorAll<HTMLButtonElement>('.think-head, .tl-car')];
  expect(steps).toHaveLength(4);
  for (const step of steps) step.click();
  await vi.waitFor(() => {
    expect(group.querySelector('.tool-line.open')?.textContent).toContain('No files found');
    expect(group.querySelectorAll('.tool-line.open')[1]?.textContent).toContain('Found notes.txt');
    expect(group.querySelectorAll('.think.open .think-text')[0]?.textContent).toContain('Search the project');
    expect(group.querySelectorAll('.think.open .think-text')[1]?.textContent).toContain('Check another location');
  });
});

it('shows the saved key status inside the editable password field', async () => {
  vi.mocked(hostedChatApi.credentials).mockResolvedValue({ source: 'local' });
  vi.mocked(hostedChatApi.saveCredentials).mockResolvedValue({ source: 'local' });
  const onSaved = vi.fn();
  const root = document.createElement('div');
  host = root;
  document.body.append(root);
  app = createApp({ render: () => h(HostedChatCredentialsSettings, { onSaved }) }).use(createKimiI18n({ locale: 'en' }));
  app.mount(root);
  const form = root.querySelector('form')!;
  const input = form.querySelector<HTMLInputElement>('input[type="password"]')!;
  const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  await vi.waitFor(() => expect(input.placeholder).toBe('Saved locally'));
  expect(input.getAttribute('aria-label')).toBe('KHA API key');
  expect(input.value).toBe('');
  expect(save.disabled).toBe(true);

  input.value = 'example-replacement';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(hostedChatApi.saveCredentials).toHaveBeenCalledExactlyOnceWith('example-replacement');
  expect(input.value).toBe('');
  expect(input.placeholder).toBe('Saved locally');
});

it('fills a new Chat with a securities work template before sending', async () => {
  const { root } = mountChat();
  const templates = [...root.querySelectorAll<HTMLButtonElement>('[aria-label="Securities Q&A templates"] button')];
  expect(root.querySelector('h1')?.textContent).toBe('华泰证券 · 研序');
  expect(templates.map((button) => button.querySelector('strong')?.textContent)).toEqual([
    'Read the market', 'Compare companies', 'Track an industry', 'Prepare a morning briefing',
  ]);
  templates[0]?.click();
  await vi.waitFor(() => expect(root.querySelector('textarea')?.value).toContain('Chinese A-share market'));
  expect(hostedChatApi.create).not.toHaveBeenCalled();
});

it.each([
  ['home', 'Securities Q&A templates', 'market'],
  ['research', 'Research templates', 'industry'],
] as const)('replaces an existing %s draft on every template click', async (mode, label, firstTemplate) => {
  const { root, research } = mountChat();
  research.value = mode === 'research';
  await vi.waitFor(() => expect(root.querySelectorAll(`[aria-label="${label}"] button`)).toHaveLength(4));
  const t = createKimiI18n({ locale: 'en' }).global.t;
  const input = root.querySelector('textarea')!;
  input.value = 'Earlier draft';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const cards = [...root.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"] button`)];
  cards[0]!.click();
  await vi.waitFor(() => expect(input.value).toBe(t(`hostedChat.${mode}.cards.${firstTemplate}.prompt`)));
  cards[1]!.click();
  await vi.waitFor(() => expect(input.value).toBe(t(`hostedChat.${mode}.cards.companies.prompt`)));
  expect(hostedChatApi.create).not.toHaveBeenCalled();
});

it('starts a research template with the official research agent and keeps the regular Chat draft', async () => {
  const name = '金融深度研究助手';
  vi.mocked(hostedChatApi.config).mockResolvedValueOnce({
    configured: true,
    agents: [
      { id: 'agent_example', name: 'Default', scope: 'official', tools: [{ type: 'agent_toolset', name: 'agent_toolset_20261101' }] },
      { id: 'agent_research_copy', name, scope: 'project' },
      { id: 'agent_deep_research', name, scope: 'official', tools: [{ type: 'agent_toolset', name: 'agent_toolset_20260901' }] },
    ],
    environments: [
      { id: 'env_ready', name: 'Default execution environment (20261101)', scope: 'official', config: { type: 'cloud' } },
      { id: 'env_research', name: 'Default execution environment (20260901)', scope: 'official', config: { type: 'cloud' } },
    ],
    skills: [],
    plugins: [],
    capability_error: null,
  });
  const researchSession = { ...session, agent_id: 'agent_deep_research', environment_id: 'env_research' };
  vi.mocked(hostedChatApi.create).mockResolvedValueOnce(researchSession);
  vi.mocked(hostedChatApi.session).mockResolvedValueOnce(researchSession);
  const { root, id, research } = mountChat();
  const field = () => root.querySelector<HTMLTextAreaElement>('textarea')!;
  const attach = (file: File) => {
    const picker = root.querySelector('input[type="file"]')!;
    Object.defineProperty(picker, 'files', { value: [file], configurable: true });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  };
  field().value = 'Regular Chat draft';
  field().dispatchEvent(new Event('input', { bubbles: true }));
  attach(new File(['Regular notes'], 'chat.txt'));
  research.value = true;
  await vi.waitFor(() => expect(root.textContent).toContain('Securities deep research · From questions to evidence and findings'));
  expect(root.querySelector('h1')?.textContent).toBe('华泰证券 · 研序');
  expect(field().value).toBe('');
  expect(root.textContent).not.toContain('chat.txt');
  expect(root.querySelector('button[aria-label="Switch agent"]')).toBeNull();
  const templates = [...root.querySelectorAll<HTMLButtonElement>('[aria-label="Research templates"] button')];
  expect(templates.map((button) => button.querySelector('strong')?.textContent)).toEqual([
    'Industry research', 'Company comparison', 'Financial quality', 'Policy impact',
  ]);
  const companyComparison = templates.find((button) => button.textContent?.includes('Company comparison'))!;
  companyComparison.click();
  const researchAttachment = new File(['Research notes'], 'research.txt');
  attach(researchAttachment);
  const send = root.querySelector<HTMLButtonElement>('button[aria-label="Start research"]')!;
  await vi.waitFor(() => expect(send.disabled).toBe(false));
  const question = field().value.replace('[companies or tickers]', 'Company A and Company B');
  field().value = question;
  field().dispatchEvent(new Event('input', { bubbles: true }));
  expect(question).toContain('Compare Company A and Company B');
  expect(hostedChatApi.create).not.toHaveBeenCalled();
  send.click();

  await vi.waitFor(() => expect(root.querySelector('article.user')).not.toBeNull());
  expect(hostedChatApi.create).toHaveBeenCalledExactlyOnceWith('agent_deep_research', 'env_research', question.slice(0, 80));
  expect(hostedChatApi.upload).toHaveBeenCalledExactlyOnceWith(session.id, researchAttachment);
  expect(hostedChatApi.upload).toHaveBeenCalledBefore(vi.mocked(hostedChatApi.message));
  expect(hostedChatApi.message).toHaveBeenCalledExactlyOnceWith(session.id, question, expect.any(String));
  id.value = undefined;
  await vi.waitFor(() => expect(field().value).toBe('Regular Chat draft'));
  expect(root.textContent).toContain('chat.txt');
});

it('keeps research as a draft when the official research agent is unavailable', async () => {
  const { root, research } = mountChat();
  research.value = true;
  await vi.waitFor(() => expect(root.textContent).toContain('The Financial Deep Research Agent is unavailable in this catalog.'));
  const input = root.querySelector('textarea')!;
  input.value = 'Compare two companies';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('button[aria-label="Start research"]')?.disabled).toBe(true));
  expect(hostedChatApi.create).not.toHaveBeenCalled();
});

it('brings an inspiration prompt into a new chat with its briefing agent', async () => {
  const { root, inspirationOpen, setup } = mountChat();
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Switch agent"]')?.textContent).toContain('Default'));
  setup.agentId.value = 'agent_research';
  inspirationOpen.value = true;
  await vi.waitFor(() => expect(root.textContent).toContain('Morning briefing'));
  const card = Array.from(root.querySelectorAll<HTMLButtonElement>('.hosted-inspiration-card'))
    .find((button) => button.textContent?.includes('Morning briefing'))!;
  card.click();

  await vi.waitFor(() => expect(root.querySelector('textarea')?.value).toContain('investment research morning briefing'));
  expect(root.querySelector('[aria-label="Switch agent"]')?.textContent).toContain('金融简报');
  expect(hostedChatApi.create).not.toHaveBeenCalled();
  root.querySelector<HTMLButtonElement>('button[aria-label="Send"]')?.click();
  await vi.waitFor(() => expect(hostedChatApi.create).toHaveBeenCalled());
  expect(hostedChatApi.create).toHaveBeenCalledWith('agent_finance_briefing', 'env_ready', expect.stringContaining('investment research morning briefing'));
});

it.each([
  ['announcement', 'agent_modeling'],
  ['industryTracking', 'agent_deep_research'],
  ['clientCommunication', 'agent_portfolio'],
  ['financialReport', 'agent_modeling'],
  ['deepResearch', 'agent_deep_research'],
] as const)('selects a suitable agent for %s when the catalog loads after selection', async (card, expected) => {
  vi.mocked(hostedChatApi.config).mockResolvedValueOnce({
    configured: true,
    agents: [
      { id: 'agent_default', name: 'Default', scope: 'official' },
      { id: 'agent_modeling', name: '金融投研建模助手', scope: 'project' },
      { id: 'agent_research_project', name: '金融深度研究助手', scope: 'project' },
      { id: 'agent_deep_research', name: '金融深度研究助手', scope: 'official' },
      { id: 'agent_portfolio', name: '金融组合复盘助手', scope: 'official' },
    ],
    environments: [],
    skills: [],
    plugins: [],
    capability_error: null,
  });
  const setup = createHostedChatSetup(key => key);
  setup.useInspiration('Research prompt', card);
  await setup.loadConfig();
  expect(setup.agentId.value).toBe(expected);
  expect(setup.draft.value).toBe('Research prompt');
});

it('uses the available Default agent when a template has no matching agent', async () => {
  const setup = createHostedChatSetup(key => key);
  await setup.loadConfig();
  setup.useInspiration('Research prompt', 'financialReport');
  expect(setup.agentId.value).toBe('agent_example');
});

it('shows and copies Chat messages with timestamps and folds the recorded thinking when the reply completes', async () => {
  const receivedClipboardText = vi.fn().mockResolvedValue(true);
  vi.stubGlobal('kimiDesktop', { writeClipboardText: receivedClipboardText });
  const started = '2026-01-01T00:00:01Z';
  const ended = '2026-01-01T00:00:04Z';
  vi.mocked(hostedChatApi.events).mockResolvedValueOnce({ items: [{
    id: 'user_message', type: 'user.message', processed_at: started,
    data: { content: [{ type: 'text', text: 'Summarize this file' }] },
  }] });
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  vi.mocked(hostedChatApi.stream).mockImplementation(async (_id, _cursor, signal) => new Response(new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      signal.addEventListener('abort', () => streamController.close(), { once: true });
    },
  })));
  const push = (event: HostedEvent) => controller?.enqueue(new TextEncoder().encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
  const { root } = mountChat(session.id);
  await vi.waitFor(() => expect(controller).toBeDefined());
  expect(root.querySelector('article.user .msg-time')?.textContent).toBeTruthy();
  expect(root.querySelector('.working-indicator:not(.idle)')).not.toBeNull();
  root.querySelector<HTMLButtonElement>('article.user button[aria-label="Copy"]')?.click();
  await vi.waitFor(() => expect(receivedClipboardText).toHaveBeenCalledExactlyOnceWith('Summarize this file'));

  push({ id: 'start', type: 'agent.thinking_started', processed_at: started });
  push({ id: 'thought_delta', type: 'agent.delta', data: { kind: 'thinking', delta: 'Checking the document' } });
  await vi.waitFor(() => expect(root.querySelector('.think.streaming .think-head')?.getAttribute('aria-expanded')).toBe('false'));
  root.querySelector<HTMLButtonElement>('.think.streaming .think-head')?.click();
  await vi.waitFor(() => expect(root.querySelector('.think.streaming .think-text')?.textContent).toBe('Checking the document'));
  push({ id: 'thought', type: 'agent.thinking', processed_at: ended, data: { content: [{ type: 'thinking', thinking: 'Checked the document' }] } });
  push({ id: 'call', type: 'agent.tool_use', data: { tool_use: { id: 'call_example', name: 'read' } } });
  push({ id: 'result', type: 'agent.tool_result', data: { tool_result: { tool_use_id: 'call_example', content: [{ type: 'text', text: 'Read notes.txt' }] } } });
  await vi.waitFor(() => expect(root.querySelector('.turn-fold.streaming .tool-line .tl-car')).not.toBeNull());
  push({ id: 'progress', type: 'agent.message', processed_at: ended, data: { content: 'Checked the source. Preparing the summary.' } });
  push({ id: 'reply', type: 'agent.message', processed_at: ended, data: { content: [{ type: 'text', text: 'Here is the summary.' }] } });
  push({ id: 'idle', type: 'session.status', data: { status: 'idle' } });

  await vi.waitFor(() => expect(root.querySelector('.working-indicator.idle')).not.toBeNull());
  const disclosure = root.querySelector<HTMLButtonElement>('.turn-fold .tf-head');
  expect(disclosure?.getAttribute('aria-expanded')).toBe('false');
  expect(disclosure?.textContent).toContain('3s');
  expect(root.querySelector('.tf-body:not([inert])')).toBeNull();
  expect(root.querySelectorAll('article.assistant')).toHaveLength(1);
  disclosure?.click();
  await vi.waitFor(() => expect(root.querySelector('.turn-fold .tf-body.open')?.textContent).toContain('Preparing the summary'));
  root.querySelector<HTMLButtonElement>('.turn-fold .think-head')?.click();
  root.querySelector<HTMLButtonElement>('.turn-fold .tl-car')?.click();
  await vi.waitFor(() => {
    expect(root.querySelector('.turn-fold .think.open .think-text')?.textContent).toBe('Checked the document');
    expect(root.querySelector('.turn-fold .tool-line.open')?.textContent).toContain('Read notes.txt');
  });
  expect(root.querySelector('article.assistant .msg-time')?.textContent).toBeTruthy();
  root.querySelector<HTMLButtonElement>('article.assistant button[aria-label="Copy"]')?.click();
  await vi.waitFor(() => expect(receivedClipboardText).toHaveBeenLastCalledWith('Here is the summary.'));
});

it('renames a Chat in the shared session header without submitting during composition', async () => {
  const { root } = mountChat(session.id);
  const rename = vi.mocked(hostedChatApi.rename);
  rename.mockResolvedValue({ ...session, title: 'Updated title' });
  await vi.waitFor(() => expect(root.querySelector('.hosted-chat-head button[aria-label="Rename"]')).not.toBeNull());
  root.querySelector<HTMLButtonElement>('.hosted-chat-head button[aria-label="Rename"]')!.click();
  const input = await vi.waitFor(() => {
    const titleInput = root.querySelector<HTMLInputElement>('.ch-rename');
    expect(titleInput?.value).toBe(session.title);
    return titleInput!;
  });
  input.value = ' Updated title ';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
  expect(rename).not.toHaveBeenCalled();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await vi.waitFor(() => expect(root.querySelector('.hosted-chat-head h1')?.textContent).toBe('Updated title'));
  expect(rename).toHaveBeenCalledExactlyOnceWith(session.id, 'Updated title');
});

it('opens the created Chat while its attachment is uploading and submits the first message once', async () => {
  const upload = deferred<{ id: string; name: string }>();
  vi.mocked(hostedChatApi.upload).mockReturnValueOnce(upload.promise);
  const { root: host } = mountChat();
  const input = host.querySelector('textarea')!;
  input.value = 'Summarize this file';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const attachment = new File(['Example notes'], 'notes.txt', { type: 'text/plain' });
  const picker = host.querySelector('input[type="file"]')!;
  Object.defineProperty(picker, 'files', { value: [attachment] });
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  const button = host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(hostedChatApi.create).not.toHaveBeenCalled();
  button.click();

  await vi.waitFor(() => expect(host?.querySelector('article.user')?.textContent).toContain('Summarize this file'));
  expect(host.querySelector('.hosted-chat-head h1')?.textContent).toBe(session.title);
  expect(hostedChatApi.create).toHaveBeenCalledExactlyOnceWith('agent_example', 'env_ready', 'Summarize this file');
  expect(hostedChatApi.upload).toHaveBeenCalledExactlyOnceWith(session.id, attachment);
  expect(hostedChatApi.message).not.toHaveBeenCalled();
  upload.resolve({ id: 'file_example', name: 'notes.txt' });
  await vi.waitFor(() => expect(hostedChatApi.stream).toHaveBeenCalledOnce());
  expect(hostedChatApi.upload).toHaveBeenCalledBefore(vi.mocked(hostedChatApi.message));
  expect(hostedChatApi.message).toHaveBeenCalledExactlyOnceWith(session.id, 'Summarize this file', expect.any(String));
  expect(host.querySelector('textarea')?.value).toBe('');
});

it('keeps the first draft and its idempotency key when submission fails after opening the session', async () => {
  vi.mocked(hostedChatApi.session).mockResolvedValue({ ...session, status: 'idle' });
  vi.mocked(hostedChatApi.events).mockResolvedValue({ items: [] });
  vi.mocked(hostedChatApi.message).mockRejectedValueOnce(new Error('Connection interrupted'));
  const { root } = mountChat();
  const input = () => root.querySelector<HTMLTextAreaElement>('textarea')!;
  const send = () => root.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
  input().value = 'Summarize this file';
  input().dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(send().disabled).toBe(false));
  send().click();

  await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('Connection interrupted'));
  expect(input().value).toBe('Summarize this file');
  await vi.waitFor(() => expect(send().disabled).toBe(false));
  send().click();
  await vi.waitFor(() => expect(hostedChatApi.message).toHaveBeenCalledTimes(2));
  expect(vi.mocked(hostedChatApi.message).mock.calls[1]).toEqual(vi.mocked(hostedChatApi.message).mock.calls[0]);
  expect(hostedChatApi.create).toHaveBeenCalledOnce();
});

it('opens a completed history without starting a stream or loading files and allows an explicit sync', async () => {
  const completed = { ...session, status: 'idle' } as const;
  vi.mocked(hostedChatApi.events).mockResolvedValueOnce({ session: completed, items: [
    { id: 'cached_message', type: 'user.message', data: { content: 'Summarize this file' } },
  ] });
  const { root, id } = mountChat(session.id);
  await vi.waitFor(() => expect(root.querySelector('article.user')?.textContent).toContain('Summarize this file'));
  expect(hostedChatApi.session).not.toHaveBeenCalled();
  expect(hostedChatApi.stream).not.toHaveBeenCalled();
  expect(hostedChatApi.files).not.toHaveBeenCalled();

  id.value = undefined;
  await vi.waitFor(() => expect(root.querySelector('.hosted-chat-head')).toBeNull());
  id.value = session.id;
  vi.mocked(hostedChatApi.events).mockResolvedValueOnce({ session: completed, items: [
    { id: 'cached_message', type: 'user.message', data: { content: 'Summarize this file' } },
  ] });
  await vi.waitFor(() => expect(root.querySelector('article.user')?.textContent).toContain('Summarize this file'));
  expect(hostedChatApi.events).toHaveBeenLastCalledWith(session.id, false);

  vi.mocked(hostedChatApi.events).mockResolvedValueOnce({ session: completed, items: [
    { id: 'new_message', type: 'user.message', data: { content: 'An updated message' } },
  ] });
  root.querySelector<HTMLButtonElement>('button[aria-label="Sync conversation messages"]')?.click();
  await vi.waitFor(() => expect(root.querySelector('article.user')?.textContent).toContain('An updated message'));
  expect(hostedChatApi.events).toHaveBeenLastCalledWith(session.id, true);
  expect(hostedChatApi.stream).not.toHaveBeenCalled();
  expect(hostedChatApi.files).not.toHaveBeenCalled();
});

it.each([
  { preferredScope: 'project', scopes: ['official', 'project'] },
  { preferredScope: 'official', scopes: ['official'] },
])('defaults to the $preferredScope financial modeling agent when available', async ({ preferredScope, scopes }) => {
  const name = '金融投研建模助手';
  vi.mocked(hostedChatApi.config).mockResolvedValueOnce({
    configured: true,
    agents: [{ id: 'agent_example', name: 'Default', scope: 'official' }, ...scopes.map((scope) => ({ id: `agent_modeling_${scope}`, name, scope }))],
    environments: [{ id: 'env_ready', name: 'Cloud' }],
    skills: [],
    plugins: [],
    capability_error: null,
  });
  const { root, pluginsOpen } = mountChat();
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Switch agent"]')?.textContent).toContain(name));
  pluginsOpen.value = true;
  await vi.waitFor(() => expect(hostedChatApi.agentCapabilities).toHaveBeenCalledExactlyOnceWith(`agent_modeling_${preferredScope}`));
});

it('shows the full skill and plugin catalog for a read-only agent and checks its linked items', async () => {
  const { root, pluginsOpen } = mountChat();
  pluginsOpen.value = true;

  await vi.waitFor(() => expect(root.querySelector('input[aria-label="Summarize"]:checked:disabled')).not.toBeNull());
  expect(root.querySelector('input[aria-label="Research"]:not(:checked):disabled')).not.toBeNull();

  const pluginTab = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((tab) => tab.textContent?.includes('Linked plugins'));
  pluginTab?.click();
  await vi.waitFor(() => expect(root.querySelector('input[aria-label="Database"]:checked:disabled')).not.toBeNull());
  expect(root.querySelector('input[aria-label="Document search"]:not(:checked):disabled')).not.toBeNull();
});

it('loads, saves and switches agent configurations while preserving the chat draft', async () => {
  const { root: host, pluginsOpen } = mountChat();
  const composerAgent = () => host.querySelector<HTMLButtonElement>('button[aria-label="Switch agent"]');
  await vi.waitFor(() => expect(composerAgent()?.textContent).toContain('Default'));

  const draft = host.querySelector('textarea')!;
  draft.value = 'Summarize this file';
  draft.dispatchEvent(new Event('input', { bubbles: true }));
  const attachment = new File(['Example notes'], 'notes.txt', { type: 'text/plain' });
  const picker = host.querySelector('input[type="file"]')!;
  Object.defineProperty(picker, 'files', { value: [attachment] });
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  pluginsOpen.value = true;

  const agent = () => host.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Agent"]');
  const skill = () => host.querySelector<HTMLInputElement>('input[aria-label="Summarize"]');
  await vi.waitFor(() => expect(skill()?.checked).toBe(true));
  expect(skill()?.disabled).toBe(true);
  agent()?.click();
  await vi.waitFor(() => expect(document.querySelector('[role="listbox"]')).not.toBeNull());
  const options = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]'));
  expect(options.slice(0, 2).map((option) => option.textContent)).toEqual(['金融简报', '金融调研']);
  expect(options[0]?.classList.contains('is-active')).toBe(true);
  const research = options.find((option) => option.textContent === 'Research');
  research?.click();
  await vi.waitFor(() => expect(agent()?.textContent).toContain('Research'));

  await vi.waitFor(() => expect(skill()?.checked).toBe(true));
  expect(skill()?.closest('label')?.querySelector('img')?.getAttribute('src')).toBe('https://images.example.test/skill.png');
  skill()?.click();
  const pluginTab = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((tab) => tab.textContent?.trim() === 'Linked plugins');
  pluginTab?.click();
  const plugin = () => host.querySelector<HTMLInputElement>('input[aria-label="Document search"]');
  await vi.waitFor(() => expect(plugin()).not.toBeNull());
  expect(plugin()?.closest('label')?.querySelector('img')?.getAttribute('src')).toBe('https://images.example.test/plugin.png');
  plugin()?.click();
  expect(hostedChatApi.saveAgentCapabilities).not.toHaveBeenCalled();
  const save = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === 'Save configuration');
  await vi.waitFor(() => expect(save?.disabled).toBe(false));
  save?.click();
  await vi.waitFor(() => expect(host.textContent).toContain('Configuration saved'));
  expect(hostedChatApi.saveAgentCapabilities).toHaveBeenCalledExactlyOnceWith('agent_research', '1', { skill_ids: [], plugin_ids: ['plg_example'] });
  expect(host.textContent).not.toContain('Back to new session');
  pluginsOpen.value = false;

  await vi.waitFor(() => expect(host.querySelector('textarea')?.value).toBe('Summarize this file'));
  expect(composerAgent()?.textContent).toContain('Default');
  composerAgent()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await vi.waitFor(() => expect(document.querySelector('[role="listbox"]')).not.toBeNull());
  expect(document.querySelector('[role="option"].is-active')?.textContent).toBe('金融简报');
  Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((option) => option.textContent === 'Research')?.click();
  await vi.waitFor(() => expect(composerAgent()?.textContent).toContain('Research'));
  expect(host.textContent).toContain('notes.txt');
  expect(hostedChatApi.create).not.toHaveBeenCalled();
  host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')?.click();

  await vi.waitFor(() => expect(host?.querySelector('article.user')?.textContent).toContain('Summarize this file'));
  expect(hostedChatApi.create).toHaveBeenCalledExactlyOnceWith('agent_research', 'env_ready', 'Summarize this file');
  expect(hostedChatApi.upload).toHaveBeenCalledExactlyOnceWith(session.id, attachment);
});
