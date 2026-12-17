<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AppProvider } from '@moonshot-ai/app-core/api';
import { formatTokens, providerModelRows, ZERONE_ROUTER_DASHBOARD_URL, ZERONE_ROUTER_NAME } from '@moonshot-ai/app-core/lib';
import { useKimiWebClient, useWorkbenchClient } from '@moonshot-ai/app-client/client';
import { Badge, Button, Icon, IconButton, Input, Link } from '@moonshot-ai/app-ui';

const props = defineProps<{
  provider?: AppProvider;
  conflictingProvider?: AppProvider;
}>();

const emit = defineEmits<{
  cancel: [];
  disconnected: [];
  edit: [provider: AppProvider];
}>();

const { t } = useI18n();
const client = useKimiWebClient();
const workbenchClient = useWorkbenchClient();
const apiKey = ref('');
const pending = ref<'connect' | 'refresh' | 'disconnect' | null>(null);
const error = ref('');
const confirmingDisconnect = ref(false);
const connected = computed(() => props.provider?.hasApiKey === true);
const models = computed(() => props.provider === undefined ? [] : providerModelRows(props.provider, client.config.value?.models));

async function connect(): Promise<void> {
  if (pending.value !== null || props.conflictingProvider !== undefined) return;
  const key = apiKey.value.trim();
  if (key === '') {
    error.value = t('providers.apiKeyRequired');
    return;
  }
  pending.value = 'connect';
  error.value = '';
  try {
    const failure = await workbenchClient.connectZeroneRouter(key);
    if (failure !== null) {
      error.value = failure;
      return;
    }
    apiKey.value = '';
    client.notify({ severity: 'success', title: t('providers.router.connected') });
  } catch {
    error.value = t('providers.router.connectFailed');
  } finally {
    pending.value = null;
  }
}

async function refreshModels(): Promise<void> {
  if (pending.value !== null || props.provider === undefined) return;
  pending.value = 'refresh';
  error.value = '';
  try {
    if (await workbenchClient.refreshProvider(props.provider.id)) {
      client.notify({ severity: 'success', title: t('providers.refreshModelsDone') });
    } else {
      error.value = t('providers.refreshModelsFailed');
    }
  } catch {
    error.value = t('providers.refreshModelsFailed');
  } finally {
    pending.value = null;
  }
}

async function disconnect(): Promise<void> {
  if (pending.value !== null || props.provider === undefined) return;
  pending.value = 'disconnect';
  error.value = '';
  try {
    const result = await client.deleteProvider(props.provider.id);
    if (result === null) {
      error.value = t('providers.router.disconnectFailed');
      return;
    }
    emit('disconnected');
  } catch {
    error.value = t('providers.router.disconnectFailed');
  } finally {
    pending.value = null;
  }
}
</script>

<template>
  <div class="zrp">
    <div class="zrp-head">
      <IconButton size="sm" :label="t('settings.plugins.back')" :disabled="pending !== null" @click="emit('cancel')">
        <Icon name="arrow-left" size="sm" />
      </IconButton>
      <h3 class="sec-title">{{ ZERONE_ROUTER_NAME }}</h3>
      <Badge variant="neutral" size="sm">{{ t('providers.managedBuiltin') }}</Badge>
      <Badge v-if="connected" variant="info" size="sm">{{ t('providers.status.connected') }}</Badge>
    </div>

    <p class="zrp-hint">{{ t('providers.router.description') }}</p>
    <Link :href="ZERONE_ROUTER_DASHBOARD_URL" external>
      {{ t('providers.router.dashboard') }}
      <Icon name="external-link" size="sm" />
    </Link>

    <section class="settings-group zrp-routing" aria-labelledby="zerone-router-routing-title">
      <h4 id="zerone-router-routing-title" class="zrp-label">{{ t('providers.router.routingTitle') }}</h4>
      <p class="zrp-hint">{{ t('providers.router.routingDescription') }}</p>
      <p class="zrp-hint">{{ t('providers.router.routingStatus') }}</p>
      <div class="zrp-route-branches">
        <div class="zrp-route-branch">
          <p class="zrp-route-condition">{{ t('providers.router.sensitiveRequest') }}</p>
          <div class="zrp-route-target">
            <Icon name="arrow-right" size="sm" class="zrp-route-arrow" />
            <Icon name="server" size="sm" />
            <span>{{ t('providers.router.internalModel') }}</span>
          </div>
          <p class="zrp-hint">{{ t('providers.router.internalRouteHint') }}</p>
        </div>
        <div class="zrp-route-branch">
          <p class="zrp-route-condition">{{ t('providers.router.nonSensitiveRequest') }}</p>
          <div class="zrp-route-target">
            <Icon name="arrow-right" size="sm" class="zrp-route-arrow" />
            <Icon name="globe" size="sm" />
            <span>{{ t('providers.router.publicModel') }}</span>
          </div>
          <p class="zrp-hint">{{ t('providers.router.publicRouteHint') }}</p>
        </div>
      </div>
      <p class="zrp-hint">{{ t('providers.router.explicitModelHint') }}</p>
    </section>

    <div v-if="conflictingProvider" class="zrp-conflict" role="alert">
      <p>{{ t('providers.router.idConflict') }}</p>
      <Button variant="secondary" size="sm" @click="emit('edit', conflictingProvider)">{{ t('providers.router.editExisting') }}</Button>
    </div>
    <form v-else class="settings-group zrp-form" @submit.prevent="connect">
      <label for="zerone-router-key" class="zrp-label">{{ t('providers.router.inferenceKey') }}</label>
      <Input
        id="zerone-router-key"
        v-model="apiKey"
        type="password"
        autocomplete="new-password"
        :placeholder="t(connected ? 'providers.apiKeySet' : 'providers.enterApiKey')"
        :disabled="pending !== null"
      />
      <p class="zrp-hint">{{ t('providers.router.keyHint') }}</p>
      <Button type="submit" variant="primary" size="sm" :disabled="pending !== null || apiKey.trim() === ''">
        {{ pending === 'connect' ? t('providers.router.connecting') : t(connected ? 'providers.router.updateKey' : 'providers.router.connect') }}
      </Button>
    </form>

    <p v-if="error" class="zrp-error" role="alert">{{ error }}</p>

    <template v-if="provider">
      <div class="settings-group zrp-models">
        <h4 class="zrp-label">{{ t('providers.availableModels', { count: models.length }) }}</h4>
        <ul v-if="models.length" class="zrp-model-list">
          <li v-for="model in models" :key="model.model">
            <span>{{ model.displayName || model.model }}</span>
            <span v-if="model.maxContextSize" class="zrp-context">{{ formatTokens(Number(model.maxContextSize)) }}</span>
          </li>
        </ul>
        <p v-else class="zrp-hint">{{ t('providers.noModels') }}</p>
        <p class="zrp-hint">{{ t('providers.router.modelHint') }}</p>
        <p class="zrp-hint">{{ t('providers.router.toolHint') }}</p>
        <div class="zrp-actions">
          <Button variant="secondary" size="sm" :disabled="pending !== null" @click="refreshModels">
            <Icon name="refresh" size="sm" />
            {{ t('providers.refreshModels') }}
          </Button>
          <Button variant="ghost" size="sm" :disabled="pending !== null" @click="emit('edit', provider)">{{ t('providers.router.advanced') }}</Button>
        </div>
      </div>
      <div v-if="confirmingDisconnect" class="zrp-actions">
        <p>{{ t('providers.router.disconnectConfirm') }}</p>
        <Button variant="secondary" size="sm" :disabled="pending !== null" @click="confirmingDisconnect = false">{{ t('common.cancel') }}</Button>
        <Button variant="danger" size="sm" :disabled="pending !== null" @click="disconnect">{{ t('providers.router.confirmDisconnect') }}</Button>
      </div>
      <Button v-else variant="danger" size="sm" :disabled="pending !== null" @click="confirmingDisconnect = true">{{ t('providers.router.disconnect') }}</Button>
    </template>
  </div>
</template>

<style scoped src="./settings-common.css"></style>

<style scoped>
.zrp { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-4); }
.zrp-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.zrp-head .sec-title { margin: 0; }
.zrp-form, .zrp-models, .zrp-routing { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-3); width: 100%; padding: var(--space-4); box-sizing: border-box; }
.zrp-label { margin: 0; font-size: var(--text-sm); font-weight: var(--weight-medium); }
.zrp-hint { margin: 0; color: var(--color-text-muted); font-size: var(--text-xs); line-height: var(--leading-normal); }
.zrp-route-branches { display: flex; flex-wrap: wrap; gap: var(--space-3); width: 100%; }
.zrp-route-branch { display: flex; flex: 1 1 14rem; flex-direction: column; gap: var(--space-2); min-width: 0; padding: var(--space-3); border: var(--p-hairline) solid var(--color-line); border-radius: var(--radius-md); box-sizing: border-box; }
.zrp-route-condition { margin: 0; color: var(--color-text-muted); font-size: var(--text-xs); line-height: var(--leading-normal); }
.zrp-route-target { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); color: var(--color-text); font-size: var(--text-sm); font-weight: var(--weight-medium); }
.zrp-route-arrow { color: var(--color-text-faint); }
.zrp-error, .zrp-conflict { color: var(--color-danger); font-size: var(--text-sm); }
.zrp-model-list { display: flex; flex-wrap: wrap; gap: var(--space-2); list-style: none; margin: 0; padding: 0; }
.zrp-model-list li { display: flex; gap: var(--space-2); padding: var(--space-1) var(--space-2); border-radius: var(--radius-sm); background: var(--color-fill-1); font-size: var(--text-xs); }
.zrp-context { color: var(--color-text-faint); }
.zrp-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); font-size: var(--text-sm); }
</style>
