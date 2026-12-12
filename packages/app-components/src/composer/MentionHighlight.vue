<script setup lang="ts">
import type { MentionMatchSpan } from '@moonshot-ai/app-composer/features/mention';

defineProps<{
  spans: MentionMatchSpan[];
}>();
</script>

<template>
  <template v-for="(span, k) in spans" :key="k">
    <span v-if="span.hit" class="mention-hit">{{ span.text }}</span>
    <template v-else>{{ span.text }}</template>
  </template>
</template>