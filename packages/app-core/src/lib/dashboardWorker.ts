import type { DashboardWidgetConfig } from '../api/dashboard';

export function installDashboardWorker(parseHtml: (html: string) => Window & typeof globalThis, html: string, config: DashboardWidgetConfig) {
  const host = globalThis as unknown as {
    postMessage(value: unknown): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<Record<string, unknown>>) => void): void;
    addEventListener(type: 'unhandledrejection', listener: (event: { reason: unknown; preventDefault(): void }) => void): void;
  };
  const post = host.postMessage.bind(host);
  const view = parseHtml(`<!doctype html><html><head></head><body>${html}</body></html>`);
  const document = view.document;
  let sequence = 0;
  let elementSequence = 0;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  let ready = false;
  let readyState: DocumentReadyState = 'loading';
  let eventSequence = 0;
  const elements = new Map<string, Element>();
  const identities = new WeakMap<Element, string>();
  const initializedSelects = new WeakSet<HTMLSelectElement>();
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const request = (action: string, data?: unknown) => new Promise<unknown>((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    post({ kind: 'request', id, action, data });
  });
  const dashboard = Object.freeze({
    version: 1,
    config: Object.freeze(config),
    readState: () => request('read-state'),
    saveState: (state: unknown) => request('save-state', state),
    readDraft: () => request('read-draft'),
    saveDraft: (state: unknown) => request('save-draft', state),
    quotes: () => request('quotes'),
    readSlot: (id: string) => request('read-slot', { id }),
    writeSlot: (id: string, values: unknown) => request('write-slot', { id, values }),
    readAdvisorSource: (id: string) => request('read-advisor-source', { id }),
    submit: (id: string) => request('submit', { id }),
  });
  Object.defineProperty(view, 'dashboard', { value: dashboard, configurable: true });
  Object.defineProperty(document, 'readyState', { get: () => readyState });
  Object.defineProperty(view.HTMLInputElement.prototype, 'checked', {
    configurable: true,
    get(this: HTMLInputElement) { return this.hasAttribute('checked'); },
    set(this: HTMLInputElement, value: unknown) {
      if (value && this.type === 'radio' && this.name) {
        for (const peer of this.ownerDocument.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
          if (peer !== this && peer.name === this.name && peer.closest('form') === this.closest('form')) peer.removeAttribute('checked');
        }
      }
      this.toggleAttribute('checked', !!value);
    },
  });
  Object.defineProperty(view.HTMLInputElement.prototype, 'value', {
    configurable: true,
    get(this: HTMLInputElement) { return this.getAttribute('value') ?? (['checkbox', 'radio'].includes(this.type) ? 'on' : ''); },
    set(this: HTMLInputElement, value: unknown) { this.setAttribute('value', String(value)); },
  });
  Object.defineProperty(view.HTMLOptionElement.prototype, 'value', {
    configurable: true,
    get(this: HTMLOptionElement) { return this.getAttribute('value') ?? this.textContent ?? ''; },
    set(this: HTMLOptionElement, value: unknown) { this.setAttribute('value', String(value)); },
  });
  Object.defineProperty(view.HTMLOptionElement.prototype, 'selected', {
    configurable: true,
    get(this: HTMLOptionElement) { return this.hasAttribute('selected'); },
    set(this: HTMLOptionElement, value: unknown) {
      const select = this.closest('select');
      if (select) initializedSelects.add(select);
      if (value && select && !select.multiple) {
        for (const peer of Array.from(select.options)) if (peer !== this) peer.removeAttribute('selected');
      }
      this.toggleAttribute('selected', !!value);
    },
  });
  Object.defineProperties(view.HTMLSelectElement.prototype, {
    multiple: {
      configurable: true,
      get(this: HTMLSelectElement) { return this.hasAttribute('multiple'); },
      set(this: HTMLSelectElement, value: unknown) { this.toggleAttribute('multiple', !!value); },
    },
    value: {
      configurable: true,
      get(this: HTMLSelectElement) { return Array.from(this.options).find(option => option.selected)?.value ?? ''; },
      set(this: HTMLSelectElement, value: unknown) {
        initializedSelects.add(this);
        let selected = false;
        for (const option of Array.from(this.options)) {
          const match: boolean = !selected && option.value === String(value);
          option.toggleAttribute('selected', match);
          selected ||= match;
        }
      },
    },
    selectedIndex: {
      configurable: true,
      get(this: HTMLSelectElement) { return Array.from(this.options).findIndex(option => option.selected); },
      set(this: HTMLSelectElement, value: number) {
        initializedSelects.add(this);
        Array.from(this.options).forEach((option, index) => option.toggleAttribute('selected', index === value));
      },
    },
    selectedOptions: {
      configurable: true,
      get(this: HTMLSelectElement) { return Array.from(this.options).filter(option => option.selected); },
    },
  });
  const scheduleRender = () => {
    if (renderTimer === undefined) renderTimer = setTimeout(render, 16);
  };
  const observer = new view.MutationObserver(scheduleRender);
  function render() {
    if (renderTimer !== undefined) clearTimeout(renderTimer);
    renderTimer = undefined;
    observer.disconnect();
    elements.clear();
    for (const select of document.querySelectorAll('select')) {
      if (initializedSelects.has(select)) continue;
      initializedSelects.add(select);
      if (!select.multiple && !Array.from(select.options).some(option => option.selected)) select.options[0]?.setAttribute('selected', '');
    }
    for (const element of document.querySelectorAll('*')) {
      let id = identities.get(element);
      if (!id) { id = String(++elementSequence); identities.set(element, id); }
      element.setAttribute('data-dashboard-node', id);
      elements.set(id, element);
    }
    post({ kind: 'render', eventSequence, html: document.head.innerHTML + document.body.innerHTML });
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  host.addEventListener('unhandledrejection', event => {
    post({ kind: 'error', message: event.reason instanceof Error ? event.reason.message : String(event.reason) });
    event.preventDefault();
  });
  host.addEventListener('message', event => {
    const message = event.data;
    if (message['kind'] === 'ping') { post({ kind: 'pong' }); return; }
    if (message['kind'] === 'response' && typeof message['id'] === 'number') {
      const item = pending.get(message['id']);
      if (!item) return;
      pending.delete(message['id']);
      if (message['ok'] === true) item.resolve(message['result']);
      else item.reject(new Error(typeof message['error'] === 'string' ? message['error'] : 'Dashboard request failed'));
      return;
    }
    if (message['kind'] !== 'event' || typeof message['node'] !== 'string' || typeof message['type'] !== 'string') return;
    const element = elements.get(message['node']);
    if (!element) return;
    if (typeof message['eventSequence'] === 'number') eventSequence = message['eventSequence'];
    if (element instanceof view.HTMLSelectElement && Array.isArray(message['selectedIndices'])) {
      const selected = new Set(message['selectedIndices'].filter((index): index is number => typeof index === 'number' && Number.isInteger(index)));
      initializedSelects.add(element);
      Array.from(element.options).forEach((option, index) => option.toggleAttribute('selected', selected.has(index)));
    } else if (typeof message['value'] === 'string') (element as HTMLInputElement).value = message['value'];
    if (typeof message['checked'] === 'boolean') (element as HTMLInputElement).checked = message['checked'];
    const forwarded = new view.Event(message['type'], { bubbles: true, cancelable: true });
    if (typeof message['key'] === 'string') Object.defineProperty(forwarded, 'key', { value: message['key'] });
    if (typeof message['isComposing'] === 'boolean') Object.defineProperty(forwarded, 'isComposing', { value: message['isComposing'] });
    element.dispatchEvent(forwarded);
    scheduleRender();
  });
  render();
  return {
    window: view,
    document,
    dashboard,
    ready: () => {
      if (ready) return;
      ready = true;
      readyState = 'interactive';
      document.dispatchEvent(new view.Event('DOMContentLoaded', { bubbles: true }));
      readyState = 'complete';
      const loaded = new view.Event('load');
      view.dispatchEvent(loaded);
      if (typeof view.onload === 'function') view.onload.call(view, loaded);
      render();
    },
  };
}
