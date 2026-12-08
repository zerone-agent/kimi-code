<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useIsDark } from '@moonshot-ai/app-core/composables';
import { basename, logWarn } from '@moonshot-ai/app-core/lib';
import { getDocumentPreviewKind } from '@moonshot-ai/app-core/preview';
import { Spinner } from '@moonshot-ai/app-ui';
import type { FileViewer, PdfPluginOptions, PreviewPlugin } from '@open-file-viewer/core';
import { resolveDocumentPreviewAssetRoot } from './lib/documentPreviewAssets';

const props = defineProps<{ blob: Blob; path: string; mime?: string }>();
const { locale, t } = useI18n();
const isDark = useIsDark();
const container = ref<HTMLElement | null>(null);
const loading = ref(true);
const failed = ref(false);

watch(
  () => [container.value, props.blob, props.path, props.mime, locale.value, isDark.value] as const,
  async ([host, blob, path, mime, language, dark], _, onCleanup) => {
    if (host === null) return;
    let active = true;
    let viewer: FileViewer | null = null;
    const surface = document.createElement('div');
    surface.className = 'document-preview-surface';
    host.replaceChildren(surface);
    loading.value = true;
    failed.value = false;
    onCleanup(() => {
      active = false;
      viewer?.destroy();
      surface.remove();
    });
    try {
      const [{ createViewer, officePlugin, pdfPlugin }] = await Promise.all([
        import('./lib/documentViewer'),
        import('@open-file-viewer/core/style.css'),
      ]);
      if (!active) return;
      const assetRoot = resolveDocumentPreviewAssetRoot(
        import.meta.url,
        new URL(import.meta.env.BASE_URL, document.baseURI),
        import.meta.env.PROD,
      );
      const pdf: PdfPluginOptions = {
        workerSrc: new URL('build/pdf.worker.min.mjs', assetRoot).href,
        legacyWorkerSrc: new URL('legacy/build/pdf.worker.min.mjs', assetRoot).href,
        cMapUrl: new URL('cmaps/', assetRoot).href,
        standardFontDataUrl: new URL('standard_fonts/', assetRoot).href,
        wasmUrl: new URL('wasm/', assetRoot).href,
        webFallbackScripts: 'never',
      };
      const plugins: PreviewPlugin[] = [officePlugin({ pdf, docx: { renderAltChunks: false } }), pdfPlugin(pdf)].map((plugin) => ({
        ...plugin,
        render(context) {
          context.viewport.classList.add('fp-body');
          context.viewport.setAttribute('data-panel-content', '');
          context.viewport.setAttribute('data-quote-display-lines', '');
          return plugin.render(context);
        },
      }));
      viewer = createViewer({
        container: surface,
        file: blob,
        fileName: basename(path),
        mimeType: mime,
        width: '100%',
        height: '100%',
        theme: dark ? 'dark' : 'light',
        locale: language.startsWith('zh') ? 'zh-CN' : 'en-US',
        plugins,
        toolbar: {
          zoom: true,
          rotate: getDocumentPreviewKind(path, mime) === 'pdf',
          fullscreen: true,
          download: false,
          search: false,
          print: false,
        },
        onLoad() {
          if (active) loading.value = false;
        },
        onError() {
          if (!active) return;
          loading.value = false;
          failed.value = true;
        },
        onUnsupported() {
          if (!active) return;
          loading.value = false;
          failed.value = true;
        },
      });
    } catch (error) {
      if (!active) return;
      logWarn('Document preview initialization failed', error);
      loading.value = false;
      failed.value = true;
    }
  },
  { flush: 'post' },
);
</script>

<template>
  <div class="document-preview">
    <div v-if="loading" class="document-preview-status" role="status">
      <Spinner size="sm" aria-hidden="true" />
      <span>{{ t('filePreview.loading') }}</span>
    </div>
    <div v-if="failed" class="document-preview-status" role="alert">
      {{ t('filePreview.documentFailed') }}
    </div>
    <div ref="container" class="document-preview-container" :class="{ 'document-preview-hidden': failed }" />
  </div>
</template>

<style scoped>
.document-preview {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}
.document-preview-container,
.document-preview-container :deep(.document-preview-surface) {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
.document-preview-container :deep(.fp-body) {
  min-width: 0;
  min-height: 0;
}
.document-preview-container :deep(.fp-body :is(button, input, select, nav, [role='toolbar'])),
.document-preview-container :deep(.fp-body :is(div, nav):has(> :is(button, input, select)):not(:has(table, canvas, article))) {
  user-select: none;
}
.document-preview-status {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  padding: 16px;
  color: var(--text-secondary);
}
.document-preview-hidden {
  display: none;
}
</style>
