<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Button, Input } from '@moonshot-ai/app-ui';
import { HostedChatRequestError, hostedChatApi, type HostedChatCredentials } from './api';

const props = defineProps<{ onSaved: () => void; focusOnOpen?: boolean }>();
const { t } = useI18n();
const input = ref<InstanceType<typeof Input>>();
const apiKey = ref('');
const credentials = ref<HostedChatCredentials>();
const saving = ref(false);
const loading = ref(true);
const error = ref('');
const status = computed(() => {
  if (loading.value) return t('hostedChat.connecting');
  const source = credentials.value?.source;
  return source ? t(`hostedChat.credentials.${source}`) : '';
});

onMounted(async () => {
  if (props.focusOnOpen) input.value?.focus();
  try {
    credentials.value = await hostedChatApi.credentials();
  } catch {
    error.value = t('hostedChat.credentials.readFailed');
  } finally {
    loading.value = false;
  }
});

async function save(): Promise<void> {
  const key = apiKey.value.trim();
  if (!key || saving.value || loading.value) return;
  saving.value = true;
  error.value = '';
  try {
    credentials.value = await hostedChatApi.saveCredentials(key);
    apiKey.value = '';
    props.onSaved();
  } catch (cause) {
    const status = cause instanceof HostedChatRequestError ? cause.status : 0;
    error.value = t(status === 400 || status === 401 || status === 403
      ? 'hostedChat.credentials.invalid'
      : 'hostedChat.credentials.saveFailed');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <h4 class="credentials-heading">Kimi Hosted Agents</h4>
  <form class="credentials-form" @submit.prevent="save">
    <span role="status" class="credentials-status">{{ status }}</span>
    <div class="credentials-controls">
      <Input
        ref="input"
        v-model="apiKey"
        type="password"
        size="sm"
        autocomplete="new-password"
        :spellcheck="false"
        :aria-label="t('hostedChat.credentials.apiKey')"
        :placeholder="status || t('hostedChat.credentials.placeholder')"
        :disabled="saving"
        @update:model-value="error = ''"
      />
      <Button
        type="submit"
        size="sm"
        variant="primary"
        :disabled="!apiKey.trim() || loading || saving"
      >
        {{ t(saving ? 'hostedChat.credentials.saving' : 'hostedChat.credentials.save') }}
      </Button>
    </div>
    <p v-if="error" class="credentials-error" role="alert">{{ error }}</p>
  </form>
</template>

<style scoped>
.credentials-heading {
  margin: var(--space-4) 2px var(--space-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}
.credentials-form {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-4);
  border-radius: var(--radius-xl);
  background: var(--color-surface);
}
.credentials-controls {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.credentials-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.credentials-controls .ui-input { flex: 1; min-width: 0; }
.credentials-error { margin: 0; color: var(--color-danger); font-size: var(--text-xs); }
</style>
