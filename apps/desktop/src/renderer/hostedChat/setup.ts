import { computed, reactive, ref } from 'vue';
import { hostedChatApi, type HostedAgentCapabilities, type HostedCapabilitySelection, type HostedConfig, type HostedSession } from './api';
import { hostedChatDefaults, hostedInspirationAgent, isReadyEnvironment, type HostedInspirationCard } from './defaults';

export interface HostedAgentEditor {
  base?: HostedAgentCapabilities;
  changes: HostedCapabilitySelection;
  loading: boolean;
  saving: boolean;
  error: string;
  saved: boolean;
}

export function createHostedChatSetup(t: (key: 'hostedChat.projectAgents' | 'hostedChat.officialAgents') => string) {
  const config = ref<HostedConfig>();
  const loadingConfig = ref(false);
  const configError = ref('');
  const credentialsRevision = ref(0);
  let configRequest = 0;
  const agentId = ref('');
  const environmentId = ref('');
  const agentOptions = computed(() => config.value?.agents
    .toSorted((left, right) => {
      const financePriority = Number(right.name.startsWith('金融')) - Number(left.name.startsWith('金融'));
      return financePriority || (right.scope ?? '').localeCompare(left.scope ?? '');
    })
    .map(({ id, name, scope }) => ({
      value: id,
      label: name,
      group: scope === 'project' ? t('hostedChat.projectAgents') : scope === 'official' ? t('hostedChat.officialAgents') : '',
    })) ?? []);
  const agentEditors = reactive(new Map<string, HostedAgentEditor>());
  const initialChats = new Map<string, { session: HostedSession; text: string; files: File[]; submission: Promise<string> }>();
  const draft = ref<string>();
  const attachments = ref<File[]>([]);
  const researchDraft = ref<string>();
  const researchAttachments = ref<File[]>([]);
  const submitting = ref(false);
  let pendingInspiration: HostedInspirationCard | undefined;

  function useInspiration(prompt: string, card: HostedInspirationCard): void {
    draft.value = prompt;
    attachments.value = [];
    if (config.value?.configured) {
      agentId.value = hostedInspirationAgent(config.value, card);
      pendingInspiration = undefined;
    } else {
      pendingInspiration = card;
    }
  }

  async function loadConfig(): Promise<void> {
    if (loadingConfig.value) return;
    const requestId = ++configRequest;
    loadingConfig.value = true;
    configError.value = '';
    try {
      const next = await hostedChatApi.config();
      if (requestId !== configRequest) return;
      config.value = next;
      const defaults = hostedChatDefaults(next);
      if (pendingInspiration && next.configured) {
        agentId.value = hostedInspirationAgent(next, pendingInspiration);
        pendingInspiration = undefined;
      } else if (!next.agents.some((agent) => agent.id === agentId.value)) {
        agentId.value = defaults.agentId;
      }
      if (!next.environments.some((environment) => environment.id === environmentId.value && isReadyEnvironment(environment))) {
        environmentId.value = defaults.environmentId;
      }
    } catch (cause) {
      if (requestId === configRequest) configError.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (requestId === configRequest) loadingConfig.value = false;
    }
  }

  function reloadAfterCredentialsChange(): void {
    credentialsRevision.value += 1;
    config.value = undefined;
    agentEditors.clear();
    initialChats.clear();
    loadingConfig.value = false;
    void loadConfig();
  }

  function resetDraft(): void {
    pendingInspiration = undefined;
    const defaults = config.value ? hostedChatDefaults(config.value) : undefined;
    agentId.value = defaults?.agentId ?? '';
    environmentId.value = defaults?.environmentId ?? '';
    draft.value = undefined;
    attachments.value = [];
  }

  return {
    config, loadingConfig, configError, loadConfig, credentialsRevision, reloadAfterCredentialsChange,
    resetDraft, useInspiration, agentId, environmentId,
    agentOptions, agentEditors, initialChats, draft, attachments, researchDraft, researchAttachments, submitting,
  };
}

export type HostedChatSetup = ReturnType<typeof createHostedChatSetup>;
