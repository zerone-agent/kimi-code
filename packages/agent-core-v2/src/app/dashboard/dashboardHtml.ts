import { Script } from 'node:vm';
import { parseHTML } from 'linkedom';

interface WidgetHtmlElement {
  attributes: Iterable<{ name: string; value: string }>;
  textContent: string | null;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
}

interface WidgetHtmlDocument {
  querySelector(selector: string): WidgetHtmlElement | null;
  querySelectorAll(selector: string): Iterable<WidgetHtmlElement>;
}

export function validateDashboardHtml(html: string): void {
  if (!html.trim()) throw new Error('Custom HTML cannot be empty');
  if (Buffer.byteLength(html, 'utf8') > 250000) throw new Error('Custom HTML is too large');
  const parsed: unknown = parseHTML(`<html><body>${html}</body></html>`);
  const { document } = parsed as { document: WidgetHtmlDocument };
  if (document.querySelector('iframe, frame, object, embed, base, meta[http-equiv]')) {
    throw new Error('Embedded frames, plugins, base URLs and HTTP overrides are not supported in dashboard widgets');
  }
  for (const element of document.querySelectorAll('*')) {
    for (const attribute of element.attributes) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (['src', 'href', 'action', 'formaction', 'poster', 'srcset', 'xlink:href'].includes(name) && value && !value.startsWith('#') && !value.startsWith('data:image/')) {
        throw new Error('Use inline assets and the dashboard bridge instead of external resource URLs');
      }
      if (name.startsWith('on')) new Script(`function handler(event) { ${value}\n }`);
    }
  }
  for (const script of document.querySelectorAll('script')) {
    const type = script.getAttribute('type')?.toLowerCase();
    if (script.hasAttribute('src') || type === 'module') throw new Error('Use inline classic scripts in dashboard widgets');
    if (!type || type === 'text/javascript' || type === 'application/javascript') new Script(script.textContent ?? '');
  }
}
