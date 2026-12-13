<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { Tooltip, useImeComposition } from '@moonshot-ai/app-ui';

const props = defineProps<{ title: string; renameLabel: string; sessionId?: string; heading?: boolean }>();
const emit = defineEmits<{ rename: [title: string] }>();
const renaming = ref(false);
const renameValue = ref('');
const renameInput = ref<HTMLInputElement | null>(null);
const { handleCompositionStart, handleCompositionEnd, isComposingKeyEvent } = useImeComposition();

async function startRename(): Promise<void> {
  if (!props.sessionId) return;
  renameValue.value = props.title;
  renaming.value = true;
  await nextTick();
  renameInput.value?.focus();
  renameInput.value?.select();
}

function commitRename(): void {
  if (!renaming.value) return;
  renaming.value = false;
  const title = renameValue.value.trim();
  if (title && title !== props.title.trim()) emit('rename', title);
}

function onRenameEnter(event: KeyboardEvent): void {
  if (!isComposingKeyEvent(event)) commitRename();
}

watch(() => props.sessionId, () => { renaming.value = false; });
defineExpose({ startRename });
</script>

<template>
  <input
    v-if="renaming"
    ref="renameInput"
    v-model="renameValue"
    class="ch-rename"
    type="text"
    :aria-label="renameLabel"
    @keydown.enter.stop="onRenameEnter"
    @keydown.esc.stop="renaming = false"
    @compositionstart="handleCompositionStart"
    @compositionend="handleCompositionEnd"
    @blur="commitRename"
    @click.stop
  />
  <Tooltip v-else-if="title" :text="title">
    <component :is="heading ? 'h1' : 'span'" class="ch-ses">{{ title }}</component>
  </Tooltip>
</template>

<style scoped>
.ch-ses, .ch-rename {
  margin: 0;
  min-width: 0;
  color: var(--color-text);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}
.ch-ses {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ch-rename {
  flex: 1;
  background: var(--color-bg);
  border: var(--p-hairline) solid var(--color-accent);
  border-radius: var(--radius-xs);
  padding: 2px 5px;
  outline: none;
  user-select: text;
}
</style>
