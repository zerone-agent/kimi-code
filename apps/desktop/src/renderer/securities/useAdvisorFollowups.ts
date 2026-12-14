import { ref, watch } from 'vue';
import type { AppAdvisorFollowup, AppAdvisorVisit } from '@moonshot-ai/app-core/api';
import { getKimiWebApi } from '../api';

export function useAdvisorFollowups(workspaceId: string, refreshKey: () => string | undefined) {
  const followups = ref<AppAdvisorFollowup[]>([]);
  const visits = ref<AppAdvisorVisit[]>([]);
  const loading = ref(false);
  const error = ref('');
  let generation = 0;

  async function load(): Promise<void> {
    const request = ++generation;
    loading.value = true;
    error.value = '';
    try {
      const api = getKimiWebApi();
      const [results, records] = await Promise.all([api.listAdvisorFollowups(workspaceId), api.listAdvisorVisits(workspaceId)]);
      if (request !== generation) return;
      followups.value = results;
      visits.value = records;
    } catch {
      if (request === generation) error.value = '无法读取回访结果，请刷新重试。';
    } finally {
      if (request === generation) loading.value = false;
    }
  }

  watch(refreshKey, load, { immediate: true });
  return { followups, visits, loading, error, load };
}
