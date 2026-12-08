// @vitest-environment jsdom
import { createApp, h, nextTick, reactive, type App } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKimiI18n } from '@moonshot-ai/app-i18n';
import { OpenWithDefaultAppKey } from '@moonshot-ai/app-client/contracts';
import type { FileData } from '@moonshot-ai/app-core/client/types';
import FilePreview from '../src/FilePreview.vue';
import { textOf, within } from './helpers/dom';

const runtime = vi.hoisted(() => ({
  deferredLoads: false,
  localWorkspace: true,
  pushWarning: vi.fn(),
  mounts: [] as Array<{
    fileName?: string;
    file?: unknown;
    toolbar?: { search?: boolean; print?: boolean };
    destroy: ReturnType<typeof vi.fn>;
    load: () => void;
    fail: (error: Error) => void;
  }>,
}));

vi.mock('@open-file-viewer/core', () => ({
  officePlugin: () => ({ name: 'office', match: () => true, render: () => ({ destroy() {} }) }),
  pdfPlugin: () => ({ name: 'pdf', match: () => true, render: () => ({ destroy() {} }) }),
  createViewer: (options: {
    container: HTMLElement;
    fileName?: string;
    file?: unknown;
    plugins: Array<{ render: (ctx: { viewport: HTMLElement }) => unknown }>;
    toolbar?: { search?: boolean; print?: boolean };
    onLoad?: () => void;
    onError?: (error: Error) => void;
  }) => {
    const controls = document.createElement('div');
    controls.textContent = 'VIEWER_CONTROLS';
    const viewport = document.createElement('div');
    viewport.textContent = `Rendered ${options.fileName}`;
    options.container.append(controls, viewport);
    options.plugins[0]!.render({ viewport });
    const destroy = vi.fn(() => options.container.replaceChildren());
    runtime.mounts.push({
      fileName: options.fileName,
      file: options.file,
      toolbar: options.toolbar,
      destroy,
      load: () => options.onLoad?.(),
      fail: (error) => options.onError?.(error),
    });
    if (!runtime.deferredLoads) options.onLoad?.();
    return { destroy, resize() {} };
  },
}));

vi.mock('@moonshot-ai/app-markdown', () => ({ Markdown: { props: ['text'], setup: (props: { text: string }) => () => h('div', props.text) } }));
vi.mock('@moonshot-ai/app-client/stores', () => ({
  workspacesStore: () => ({ isLocalWorkspace: runtime.localWorkspace }),
  useWarningsStore: () => ({ pushWarning: runtime.pushWarning }),
}));

let app: App | null = null;
let host: HTMLDivElement;

beforeEach(() => {
  runtime.mounts.length = 0;
  runtime.deferredLoads = false;
  runtime.localWorkspace = true;
  runtime.pushWarning.mockClear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  app?.unmount();
  app = null;
  host.remove();
  vi.restoreAllMocks();
});

function mount(options: {
  file: FileData;
  documentBlob?: Blob;
  documentPreviewEnabled?: boolean;
  line?: number;
  refreshError?: string;
  openNative?: (path: string) => Promise<boolean>;
  downloadFile?: () => Promise<Blob | null>;
}) {
  const props = reactive({ ...options, loading: false });
  app = createApp({ render: () => h(FilePreview, props) });
  app.use(createKimiI18n({ locale: 'en' }));
  app.provide(OpenWithDefaultAppKey, options.openNative);
  app.mount(host);
  return props;
}

function documentFile(path: string): FileData {
  return { path, content: '', encoding: 'base64', isBinary: true, size: 3, mime: 'application/octet-stream' };
}

const csvContent = 'name,note\r\nexample,"first\r\nsecond"\r\nlast,value';

function csvFile(): FileData {
  return {
    path: 'records.csv',
    content: csvContent,
    encoding: 'utf-8',
    isBinary: false,
    mime: 'text/csv',
    size: csvContent.length,
  };
}

describe('unified document preview', () => {
  it('keeps an inline Markdown preview even when its label has a document extension', () => {
    mount({
      file: { path: 'plan.docx', content: '# Proposed plan', encoding: 'utf-8', mime: 'text/markdown', isBinary: false, size: 15 },
      documentPreviewEnabled: true,
    });

    expect(host.textContent).toContain('# Proposed plan');
    expect(host.textContent).not.toContain('Unable to preview');
    expect(runtime.mounts).toHaveLength(0);
  });

  it('does not send a remote workspace path to the local default application', async () => {
    runtime.localWorkspace = false;
    const openNative = vi.fn(async () => true);
    const downloadFile = vi.fn(async () => new Blob(['remote document']));
    mount({ file: documentFile('/remote/report.pdf'), documentBlob: new Blob(['pdf']), documentPreviewEnabled: true, openNative, downloadFile });
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered report.pdf'));

    expect(host.textContent).not.toContain('Open in default app');
    expect(host.querySelector('button[aria-label="Download"]')).not.toBeNull();
    expect(openNative).not.toHaveBeenCalled();
  });

  it('renders an Office document inside the file panel and keeps the native open action', async () => {
    const openNative = vi.fn(async () => true);
    const blob = new Blob(['doc']);
    mount({ file: documentFile('report.docx'), documentBlob: blob, documentPreviewEnabled: true, openNative });

    await vi.waitFor(() => expect(host.textContent).toContain('Rendered report.docx'));
    expect(runtime.mounts[0]!.file).toBe(blob);
    expect(runtime.mounts[0]!.toolbar).toMatchObject({ search: false, print: false });
    const button = [...host.querySelectorAll('button')].find((el) => el.textContent?.includes('Open in default app'));
    expect(button).toBeDefined();
    button!.click();
    await vi.waitFor(() => expect(openNative).toHaveBeenCalledWith('report.docx'));
  });

  it('preserves the existing PDF path while the experimental flag is off', () => {
    mount({ file: { ...documentFile('report.pdf'), mime: 'application/pdf', content: 'JVBERg==' } });
    expect(host.querySelector('iframe')?.src).toContain('data:application/pdf;base64,JVBERg==');
    expect(runtime.mounts).toHaveLength(0);
  });

  it('switches renderers and destroys the document instance when the flag changes', async () => {
    const props = mount({ file: documentFile('report.xlsx'), documentBlob: new Blob(['sheet']), documentPreviewEnabled: true });
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered report.xlsx'));
    const instance = runtime.mounts[0]!;

    props.documentPreviewEnabled = false;
    await nextTick();

    expect(instance.destroy).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Can't preview this file");
  });

  it('cleans up each preview and ignores callbacks from the previous file', async () => {
    runtime.deferredLoads = true;
    const props = mount({ file: documentFile('old.docx'), documentBlob: new Blob(['old']), documentPreviewEnabled: true });
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered old.docx'));
    const previous = runtime.mounts[0]!;

    props.file = documentFile('current.pdf');
    props.documentBlob = new Blob(['current']);
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered current.pdf'));
    const current = runtime.mounts[1]!;
    expect(previous.destroy).toHaveBeenCalledOnce();

    previous.load();
    previous.fail(new Error('The previous file did not load'));
    await nextTick();

    expect(within(host).getByRole('status', { name: 'Loading…' })).toBeTruthy();
    expect(within(host).queryByRole('alert')).toBeNull();
    expect(host.textContent).not.toContain('Rendered old.docx');

    current.load();
    await nextTick();
    expect(within(host).queryByRole('status', { name: 'Loading…' })).toBeNull();
    expect(host.textContent).toContain('Rendered current.pdf');

    app?.unmount();
    app = null;
    expect(current.destroy).toHaveBeenCalledOnce();
  });

  it('downloads the complete original with its original name after switching files', async () => {
    const original = new Blob(['the complete contents of the first document']);
    const download = Promise.withResolvers<Blob>();
    const downloadFile = vi.fn(() => download.promise);
    const blobUrl = 'blob:https://example.test/original';
    const createObjectURL = vi.fn(() => blobUrl);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    });
    const saved: Array<{ filename: string; url: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ filename: this.download, url: this.href });
    });
    const props = mount({
      file: documentFile('reports/first.docx'),
      documentBlob: new Blob(['preview']),
      documentPreviewEnabled: true,
      downloadFile,
    });
    const button = within(host).getByRole('button', { name: 'Download' }) as HTMLButtonElement;

    button.click();
    await nextTick();
    expect(downloadFile).toHaveBeenCalledOnce();
    expect(button.disabled).toBe(true);

    props.file = documentFile('reports/second.docx');
    props.documentBlob = new Blob(['another preview']);
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered second.docx'));
    download.resolve(original);

    await vi.waitFor(() => expect(saved).toEqual([{ filename: 'first.docx', url: blobUrl }]));
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(original);
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith(blobUrl));
    expect(button.disabled).toBe(false);
  });

  it('reports a failed download and makes the action available again', async () => {
    const download = Promise.withResolvers<Blob>();
    mount({
      file: documentFile('report.docx'),
      documentBlob: new Blob(['preview']),
      documentPreviewEnabled: true,
      downloadFile: () => download.promise,
    });
    const button = within(host).getByRole('button', { name: 'Download' }) as HTMLButtonElement;

    button.click();
    download.reject(new Error('The file is unavailable'));
    await vi.waitFor(() => expect(runtime.pushWarning).toHaveBeenCalledWith({
      severity: 'error',
      title: 'Unable to download this file',
    }));
    expect(button.disabled).toBe(false);
    expect(host.textContent).toContain('report.docx');
  });

  it('keeps viewer controls outside the file selection and quote boundary', async () => {
    mount({ file: documentFile('slides.pptx'), documentBlob: new Blob(['slides']), documentPreviewEnabled: true });
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered slides.pptx'));

    const body = host.querySelector('.fp-body[data-panel-content]');
    expect(body?.textContent).toBe('Rendered slides.pptx');
    expect(body?.hasAttribute('data-quote-display-lines')).toBe(true);
    expect(body?.textContent).not.toContain('VIEWER_CONTROLS');
  });

  it('opens a complete CSV in the table preview and can switch to the physical source lines', async () => {
    mount({ file: csvFile(), documentBlob: new Blob([csvContent]), documentPreviewEnabled: true });
    const panel = within(host);
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered records.csv'));
    expect(panel.getByRole('tab', { name: 'Preview' }).getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[data-line]')).toBeNull();

    panel.getByRole('tab', { name: 'Source' }).click();
    await nextTick();

    expect(panel.getByRole('tab', { name: 'Source' }).getAttribute('aria-selected')).toBe('true');
    expect(textOf(host.querySelector('[data-line="3"]'))).toContain('second"');
    expect(host.textContent).not.toContain('Rendered records.csv');
  });

  it.each([
    { total: 'known', size: 12 * 1024 * 1024, notice: 'showing only the first 10.0 MB of 12.0 MB' },
    { total: 'unknown', size: 10 * 1024 * 1024, notice: 'showing a partial preview of up to 10.0 MB' },
  ])('shows truncated CSV source and a download action with a $total total size', async ({ size, notice }) => {
    mount({
      file: { ...csvFile(), truncated: true, size },
      documentPreviewEnabled: true,
      downloadFile: async () => new Blob([csvContent]),
    });
    await nextTick();

    const panel = within(host);
    expect(host.textContent).toContain(notice);
    expect(textOf(host.querySelector('[data-line="3"]'))).toContain('second"');
    expect(panel.queryByRole('tab', { name: 'Preview' })).toBeNull();
    expect(panel.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('keeps a CSV source-line link on the original physical line', async () => {
    mount({
      file: csvFile(),
      documentBlob: new Blob([csvContent]),
      documentPreviewEnabled: true,
      line: 3,
    });
    await nextTick();

    expect(host.querySelector('[data-line="3"]')?.textContent).toContain('second"');
    expect(host.querySelector('[data-line="3"]')?.classList.contains('target')).toBe(true);
    expect(host.querySelector('[data-line="3"]')?.closest('[data-quote-display-lines]')).toBeNull();
    expect(runtime.mounts).toHaveLength(0);
  });

  it('shows a refresh failure without replacing the previous preview', async () => {
    const props = mount({ file: documentFile('report.docx'), documentBlob: new Blob(['doc']), documentPreviewEnabled: true });
    await vi.waitFor(() => expect(host.textContent).toContain('Rendered report.docx'));
    props.refreshError = 'The remote file is unavailable';
    await nextTick();

    expect(host.textContent).toContain('The remote file is unavailable');
    expect(host.textContent).toContain('Rendered report.docx');
  });

  it('surfaces a parser failure without requiring a native bridge', async () => {
    mount({ file: documentFile('report.docx'), documentBlob: new Blob(['invalid']), documentPreviewEnabled: true });
    await vi.waitFor(() => expect(runtime.mounts).toHaveLength(1));
    runtime.mounts[0]!.fail(new Error('Invalid document'));
    await nextTick();

    expect(host.textContent).toContain('Unable to preview this document');
    expect(host.textContent).not.toContain('Open in default app');
  });
});
