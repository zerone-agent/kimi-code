import * as workerDomModule from 'linkedom/worker?raw';
import type { DashboardWidgetConfig } from '../api/dashboard';
import { installDashboardWorker } from './dashboardWorker';

export const DASHBOARD_SANDBOX_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; object-src 'none'; form-action 'none'; base-uri 'none'";

export function sanitizeDashboardMarkup(document: Document, html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  const tags = new Set('a abbr article aside b blockquote br button caption circle clipPath code col colgroup dd defs details div dl dt ellipse em fieldset figcaption figure footer form g h1 h2 h3 h4 h5 h6 header hr i image img input label legend li line linearGradient main mark nav ol optgroup option output p path pattern polygon polyline pre progress radialGradient rect s section select small span stop strong style sub summary sup svg table tbody td text textarea th thead time title tr tspan u ul use'.toLowerCase().split(' '));
  const attributes = new Set('id class style title role type value checked selected disabled readonly multiple required maxlength hidden min max step placeholder name for tabindex rows cols open width height viewbox d x y x1 x2 y1 y2 cx cy r rx ry points fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray opacity transform preserveaspectratio offset stop-color stop-opacity gradientunits gradienttransform patternunits patterntransform clip-path text-anchor dominant-baseline font-size font-family'.split(' '));
  for (const element of template.content.querySelectorAll('*')) {
    if (!tags.has(element.tagName.toLowerCase())) { element.remove(); continue; }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const safeUrl = (name === 'href' || name === 'xlink:href') && /^#[\w.-]+$/.test(attribute.value);
      const safeImage = name === 'src' && element.tagName.toLowerCase() === 'img' && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=\s]+$/i.test(attribute.value);
      if (!attributes.has(name) && !/^aria-[a-z-]+$/.test(name) && !/^data-[a-z\d-]+$/.test(name) && !safeUrl && !safeImage) element.removeAttribute(attribute.name);
    }
  }
  return template.content;
}

function installFrame(channel: string, config: DashboardWidgetConfig, html: string, domSource: string, workerBootstrap: string, formTools: readonly string[], sanitize: typeof sanitizeDashboardMarkup) {
  let selecting = false;
  let stopped = false;
  let composing = false;
  let eventSequence = 0;
  let lastPong = Date.now();
  const content = document.getElementById('dashboard-content')!;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const scripts: string[] = [];
  for (const script of parsed.querySelectorAll('script')) {
    if (!['', 'text/javascript', 'application/javascript', 'module'].includes(script.type.toLowerCase())) continue;
    scripts.push(script.textContent ?? '');
    script.remove();
  }
  const handlers: string[] = [];
  let handlerSequence = 0;
  for (const element of parsed.querySelectorAll('*')) {
    const id = String(++handlerSequence);
    for (const attribute of Array.from(element.attributes)) {
      if (!/^on[a-z]+$/i.test(attribute.name)) continue;
      element.setAttribute('data-dashboard-handler', id);
      handlers.push(`document.querySelector('[data-dashboard-handler="${id}"]').addEventListener(${JSON.stringify(attribute.name.slice(2).toLowerCase())},function(event){${attribute.value}\n});`);
      element.removeAttribute(attribute.name);
    }
  }
  const markup = parsed.head.innerHTML + parsed.body.innerHTML;
  content.replaceChildren(sanitize(document, markup));
  const program = `${domSource}\nconst _dashboardRuntime = (${workerBootstrap})(parseHTML,${JSON.stringify(markup)},${JSON.stringify(config)},${JSON.stringify(formTools)});\n(function(window,document,dashboard){${handlers.join('\n')}\n${scripts.join('\n;\n')}\n}).call(_dashboardRuntime.window,_dashboardRuntime.window,_dashboardRuntime.document,_dashboardRuntime.dashboard);\n_dashboardRuntime.ready();`;
  const url = URL.createObjectURL(new Blob([program], { type: 'text/javascript' }));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  const reportError = (message: string) => parent.postMessage({ version: 1, channel, action: 'runtime-error', message }, '*');
  worker.addEventListener('error', event => reportError(event.message));
  worker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (!event.data || typeof event.data !== 'object' || stopped) return;
    const message = event.data as Record<string, unknown>;
    if (message['kind'] === 'pong') { lastPong = Date.now(); return; }
    if (message['kind'] === 'error' && typeof message['message'] === 'string') { reportError(message['message']); return; }
    if (message['kind'] === 'request' && typeof message['id'] === 'number' && typeof message['action'] === 'string') {
      parent.postMessage({ version: 1, channel, id: message['id'], action: message['action'], data: message['data'] }, '*');
      return;
    }
    if (message['kind'] !== 'render' || typeof message['html'] !== 'string') return;
    if (composing || (typeof message['eventSequence'] === 'number' && message['eventSequence'] < eventSequence)) return;
    if (message['html'].length > 1000000) { worker.terminate(); stopped = true; reportError('卡片内容超过渲染限制'); return; }
    const active = document.activeElement;
    const requestedFocus = typeof message['focus'] === 'string' && document.hasFocus() ? message['focus'] : undefined;
    const id = requestedFocus ?? active?.getAttribute('data-dashboard-node');
    const start = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null;
    const end = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionEnd : null;
    content.replaceChildren(sanitize(document, message['html']));
    if (id) {
      const replacement = Array.from(content.querySelectorAll<HTMLElement>('[data-dashboard-node]')).find(element => element.getAttribute('data-dashboard-node') === id);
      replacement?.focus();
      if (!requestedFocus && (replacement instanceof HTMLInputElement || replacement instanceof HTMLTextAreaElement) && start !== null && end !== null && ['text', 'search', 'tel', 'url', 'password', 'textarea'].includes(replacement.type)) replacement.setSelectionRange(start, end);
    }
  });
  const heartbeat = setInterval(() => {
    if (Date.now() - lastPong > 10000) { worker.terminate(); stopped = true; clearInterval(heartbeat); reportError('卡片脚本停止响应，请编辑或重新加载'); }
    else worker.postMessage({ kind: 'ping' });
  }, 2000);
  addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== parent || !event.data || typeof event.data !== 'object') return;
    const message = event.data as Record<string, unknown>;
    if (message['channel'] !== channel || message['version'] !== 1) return;
    if (message['action'] === 'selecting') { selecting = message['value'] === true; return; }
    if (message['action'] === 'workbench-refresh') {
      if (!stopped && message['id'] === undefined) worker.postMessage({ kind: 'workbench-refresh' });
      return;
    }
    if (typeof message['id'] === 'number') worker.postMessage({ ...message, kind: 'response' });
  });
  for (const type of ['click', 'input', 'change', 'submit', 'keydown', 'compositionstart', 'compositionend']) {
    document.addEventListener(type, event => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !content.contains(target)) return;
      if (type === 'compositionstart') composing = true;
      if (type === 'compositionend') composing = false;
      if (type === 'submit' || (type === 'click' && target.closest('a'))) event.preventDefault();
      if (selecting) {
        if (type !== 'click') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const parts: string[] = [];
        let element: Element | null = target;
        while (element && element !== content && parts.length < 8) {
          const siblings: Element[] = Array.from(element.parentElement?.children ?? []).filter(item => item.tagName === element?.tagName);
          parts.unshift(`${element.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(element) + 1})`);
          element = element.parentElement;
        }
        parent.postMessage({ version: 1, channel, action: 'select', selector: parts.join(' > ') }, '*');
        return;
      }
      const node = target.getAttribute('data-dashboard-node');
      if (!node) return;
      const input = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
      const submitter = type === 'click' ? target.closest('button, input') : null;
      const submitClick = (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) &&
        submitter.type === 'submit' && !submitter.disabled;
      const submitKey = type === 'keydown' && event instanceof KeyboardEvent && event.key === 'Enter' &&
        !composing && !event.isComposing && target instanceof HTMLInputElement &&
        ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(target.type);
      const form = submitClick || submitKey ? target.closest('form') : null;
      if (form) event.preventDefault();
      const submitForm = !!form && form.reportValidity() &&
        (!submitKey || !form.querySelector('button:not([type]), button[type=submit], input[type=submit]')?.matches(':disabled'));
      worker.postMessage({
        kind: 'event', node, type, submitForm, eventSequence: ++eventSequence,
        value: input ? target.value : undefined,
        selectedIndices: target instanceof HTMLSelectElement ? Array.from(target.options).flatMap((option, index) => option.selected ? [index] : []) : undefined,
        checked: target instanceof HTMLInputElement ? target.checked : undefined,
        key: event instanceof KeyboardEvent ? event.key : undefined,
        isComposing: event instanceof KeyboardEvent || event instanceof InputEvent ? event.isComposing : composing,
      });
    }, true);
  }
  parent.postMessage({ version: 1, channel, action: 'ready' }, '*');
}

export function dashboardSandboxDocument(html: string, channel: string, config: DashboardWidgetConfig, cspNonce?: string, formTools: readonly string[] = []): string {
  const sources = Object.values(workerDomModule);
  const workerDom = sources.length === 1 && typeof sources[0] === 'string' ? sources[0] : '';
  const exports = [...workerDom.matchAll(/^export\s*\{[^{}]*\};?\s*$/gm)];
  if (exports.length !== 1 || exports[0]!.index + exports[0]![0].length !== workerDom.length) throw new Error('看板 DOM 运行时格式不兼容');
  const classicDom = workerDom.slice(0, exports[0]!.index);
  const executable = classicDom.replaceAll(/\/\*[\s\S]*?\*\//g, '').replaceAll(/^\s*\/\/.*$/gm, '');
  if (/^\s*(?:export\b|import\b)/m.test(executable)) throw new Error('看板 DOM 运行时包含不支持的模块声明');
  const nonce = cspNonce && /^[A-Za-z0-9+/]+={0,2}$/.test(cspNonce) ? cspNonce : btoa(channel).replaceAll('=', '');
  const policy = `${DASHBOARD_SANDBOX_POLICY}; script-src 'nonce-${nonce}' blob:`;
  const serialized = JSON.stringify([channel, config, html, classicDom, installDashboardWorker.toString(), formTools]).replaceAll('<', '\\u003c');
  const script = `(${installFrame.toString()})(...${serialized},${sanitizeDashboardMarkup.toString()});`.replaceAll('</script', '<\\/script');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>html,body{margin:0;min-height:100%;font:14px system-ui,sans-serif;color:#20242a}*{box-sizing:border-box}button,input,textarea,select{font:inherit}</style></head><body><div id="dashboard-content"></div><script nonce="${nonce}">${script}</script></body></html>`;
}

export function isDashboardBridgeMessage(value: unknown, channel: string): value is { version: 1; channel: string; action: string; id?: number; data?: unknown; message?: string; selector?: string } {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return record['version'] === 1 && record['channel'] === channel && typeof record['action'] === 'string' && record['action'].length < 40
    && (record['id'] === undefined || (typeof record['id'] === 'number' && Number.isSafeInteger(record['id']) && record['id'] > 0));
}
