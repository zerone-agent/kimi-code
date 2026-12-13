<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { hasDesktopBridge, setCredential } from '@moonshot-ai/app-core/lib';
import { Button, Dialog, Input } from '@moonshot-ai/app-ui';

const { t } = useI18n();

const credential = ref('');
const inputRef = ref<InstanceType<typeof Input> | null>(null);
const submitting = ref(false);
const localWeb = !hasDesktopBridge() && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
  !new URLSearchParams(window.location.search).has('kimi_embedded');
const tokenFile = ref<HTMLInputElement | null>(null);
const invalidFile = ref(false);

async function connectFile(): Promise<void> {
  const input = tokenFile.value;
  const file = input?.files?.[0];
  if (!input || !file) return;
  input.value = '';
  invalidFile.value = true;
  if (file.name !== 'server.token' || file.size > 4096) return;
  const value = (await file.text().catch(() => '')).trim();
  if (!value || /\s/.test(value)) return;
  invalidFile.value = false;
  credential.value = value;
  submit();
}

onMounted(() => {
  void nextTick(() => inputRef.value?.focus());
});

function submit(): void {
  const value = credential.value;
  if (!value || submitting.value) return;
  submitting.value = true;
  setCredential(value);
  const bridge = (
    window as { kimiDesktop?: { updateServerCredential?: (token: string) => Promise<void> } }
  ).kimiDesktop;
  void bridge?.updateServerCredential?.(value);
  window.location.reload();
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault();
    submit();
  }
}
</script>

<template>
  <Dialog
    :open="true"
    :title="t('serverAuth.title')"
    :hide-close="true"
    :close-on-overlay="false"
    :close-on-esc="false"
  >
    <i18n-t keypath="serverAuth.hint" tag="p" class="server-auth-hint">
      <template #env><code>KIMI_CODE_PASSWORD</code></template>
    </i18n-t>
    <Input
      ref="inputRef"
      v-model="credential"
      type="password"
      autocomplete="current-password"
      :placeholder="t('serverAuth.tokenPlaceholder')"
      :disabled="submitting"
      @keydown="onKeydown"
    />
    <template v-if="localWeb">
      <input ref="tokenFile" hidden type="file" accept=".token" @change="connectFile" />
      <p class="server-auth-hint">{{ t('serverAuth.localHint') }}</p>
      <p v-if="invalidFile" role="alert">{{ t('serverAuth.invalidFile') }}</p>
    </template>
    <template #foot>
      <Button v-if="localWeb" :disabled="submitting" @click="tokenFile?.click()">{{ t('serverAuth.openFile') }}</Button>
      <Button
        variant="primary"
        :disabled="!credential || submitting"
        :loading="submitting"
        @click="submit"
      >
        {{ submitting ? t('serverAuth.connecting') : t('serverAuth.connect') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.server-auth-hint {
  margin: 0 0 var(--space-3);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  color: var(--color-text-muted);
}
.server-auth-hint code {
  padding: 1px 5px;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  background: var(--color-surface-sunken);
  border-radius: var(--radius-xs);
}
</style>
