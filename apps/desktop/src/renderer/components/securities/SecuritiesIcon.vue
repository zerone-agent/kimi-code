<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@moonshot-ai/app-ui';

const paths: Record<string, string> = {
  'chart-line': 'M4 19l16 0 M4 15l4 -6l4 2l4 -5l4 4',
  'sparkles': 'M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6',
  'layout-dashboard': 'M5 4h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1 M5 16h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1 M15 12h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1 M15 4h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1',
  'kimi-browser-extension': 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Z M3 8h18M6 5.5h.1M9 5.5h.1M10 11l7 3-3 1-1 3Z',
  'kimi-cu-win': 'M5 3h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Z M12 17v4M8 21h8M8 7h2v2H8zM14 7h2v2h-2zM8 12h2M14 12h2',
  'kimi-cu': 'M4 5h16v12H4zM2 20h20M10 9l-2 2 2 2M14 9l2 2-2 2',
  'kimix-website-publish': 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  'mobile-app-building': 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Z M10 5h4M11 19h2M9 12h6M12 9v6',
  'kimi-word': 'M5 3h10l4 4v14H5zM14 3v5h5M8 11l2 6 2-4 2 4 2-6',
  'kimi-excel': 'M4 3h16v18H4zM4 8h16M13 8v13M13 12h7M13 16h7M7 12l3 5M10 12l-3 5',
  'kimi-pdf': 'M5 3h10l4 4v14H5zM14 3v5h5M8 17c4-3 6-10 4-9s1 9 4 8-4-3-8 1Z',
  'chrome-devtools-mcp': 'M7 8l-5 4 5 4M17 8l5 4-5 4M14 4l-4 16',
  cloudbase: 'M6 18a4 4 0 0 1-1-7.9A7 7 0 0 1 19 10a4 4 0 0 1-1 8M12 21V11m-4 4 4-4 4 4',
  cloudflare: 'M2 17h20M5 20h14M4 14a4 4 0 0 1 4-4 6 6 0 0 1 11 2h2M5 4v2M2 8h1M8 5l1-1',
  'modern-web-guidance': 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M16 8l-2.5 5.5L8 16l2.5-5.5Z',
  supabase: 'M13 2L3 14h8v8l10-12h-8Z',
  superpowers: 'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6M16 5h6M19 17v4M17 19h4',
  vercel: 'M12 4l10 16H2Z',
  'open-market-data': 'M3 4v16h18M6 15l5-6 4 3 6-7M16 5h5v5',
  'sec-edgar-filings': 'M2 8l10-5 10 5H2ZM5 11v6M10 11v6M14 11v6M19 11v6M3 20h18',
  'coingecko-market-data': 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M15 8h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9M12 6v2M12 16v2',
  'Wind 万得': 'M3 8h11a3 3 0 1 0-3-3M2 12h17a2 2 0 1 0-2-2M4 16h9a3 3 0 1 1-3 3',
  '同花顺 iFinD': 'M5 4v4m0 8v4M3 8h4v8H3zM12 2v3m0 7v5M10 5h4v7h-4zM19 7v4m0 7v4M17 11h4v7h-4z',
  '恒生聚源金融数据': 'M3 21h18M5 17v-5h3v5M11 17V4h3v13M17 17V8h3v9',
  '东方财富妙想金融数据': 'M3 18h18M6 21h12M6 15a6 6 0 0 1 12 0M12 3v3M4 7l2 2M20 7l-2 2M2 14h1M21 14h1',
  '新华财经资讯': 'M4 4h14v14a2 2 0 0 0 4 0V8h-4M4 4v14a2 2 0 0 0 2 2h14M7 8h4v4H7zM14 8h1M14 12h1M7 16h8',
  '天眼查': 'M2 12q10-15 20 0-10 15-20 0ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',

  'announcements': 'M14 3v4a1 1 0 0 0 1 1h4 M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2 M9 9l1 0 M9 13l6 0 M9 17l6 0',
  'search': 'M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M21 21l-6 -6',
  'checklist': 'M9.615 20h-2.615a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8 M14 19l2 2l4 -4 M9 8h4 M9 12h2',
  'arrow-right': 'M5 12l14 0 M13 18l6 -6 M13 6l6 6',
  'market': 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0 M4 6v6a8 3 0 0 0 16 0v-6 M4 12v6a8 3 0 0 0 16 0v-6',
  'knowledge': 'M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12 M19 16h-12a2 2 0 0 0 -2 2 M9 8h6',
  'accounts': 'M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2 M16 3.13a4 4 0 0 1 0 7.75 M21 21v-2a4 4 0 0 0 -3 -3.85',
  'meetings': 'M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12 M16 3l0 4 M8 3l0 4 M4 11l16 0 M8 15h2v2h-2l0 -2',
  'briefcase-2': 'M3 9a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9 M8 7v-2a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2',
  'chevron-down': 'M6 9l6 6l6 -6',
  'documents': 'M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2',
  'upload': 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2 M7 9l5 -5l5 5 M12 4l0 12',
  'clock': 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0 M12 7v5l3 3',
  'message-circle': 'M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1',
};

const props = defineProps<{ name: string }>();
const path = computed(() => {
  if (Object.hasOwn(paths, props.name)) return paths[props.name];
  let hash = 2166136261;
  for (const char of props.name) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return Array.from({ length: 25 }, (_, i) =>
    (hash >>> i) & 1 ? `M${3 + (i % 5) * 4} ${3 + Math.floor(i / 5) * 4}h2v2h-2Z` : '',
  ).join('');
});
</script>

<template>
  <Icon v-if="name === 'apps'" name="apps-add" size="lg" aria-hidden="true" />
  <svg v-else aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path :d="path" />
  </svg>
</template>
