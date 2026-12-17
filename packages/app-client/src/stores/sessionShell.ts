import { ref } from 'vue';
import { defineStore } from 'pinia';
import type { MainView, HostedChatSection, DashboardTarget, TaskCenterPage } from '@moonshot-ai/app-core/lib';
import { clientPinia } from './pinia';

export const useSessionShellStore = defineStore('kimi.sessionShell', () => {
  const mainView = ref<MainView>('chat');
  const sessionLoading = ref(false);
  const loading = ref(false);

  return {
    mainView,
    hostedChatId: ref<string>(),
    hostedChatSection: ref<HostedChatSection>(),
    dashboardTarget: ref<DashboardTarget | null>(null),
    taskCenterTarget: ref<TaskCenterPage | null>(null),
    sessionLoading,
    loading,
  };
});

export function sessionShellStore() {
  return useSessionShellStore(clientPinia);
}
