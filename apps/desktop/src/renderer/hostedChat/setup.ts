import { computed, reactive, ref, watch } from 'vue';
import { hostedChatApi, type HostedAgentCapabilities, type HostedCapabilitySelection, type HostedConfig, type HostedSession } from './api';
import { hostedChatDefaults, isReadyEnvironment } from './defaults';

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
  const inspirationPending = ref(false);

  function selectDefaultAgent(): void {
    const agents = config.value?.agents ?? [];
    const agent = agents.find((item) => item.scope === 'official' && item.name.toLowerCase() === 'default')
      ?? agents.find((item) => item.name.toLowerCase() === 'default');
    agentId.value = agent?.id ?? '';
  }

  function useInspiration(prompt: string): void {
    draft.value = prompt;
    attachments.value = [];
    inspirationPending.value = true;
    if (config.value) {
      selectDefaultAgent();
      inspirationPending.value = false;
    }
  }

  watch(config, () => {
    if (!inspirationPending.value) return;
    selectDefaultAgent();
    inspirationPending.value = false;
  });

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
      if (!next.agents.some((agent) => agent.id === agentId.value)) agentId.value = defaults.agentId;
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
    inspirationPending.value = false;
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
