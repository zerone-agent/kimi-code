import { ref, watch } from 'vue';
import type { AppAdvisorCustomer, AppAdvisorEvidenceInput, AppAdvisorFollowup, AppAdvisorVisit } from '@moonshot-ai/app-core/api';
import { getKimiWebApi } from '../api';

export function useAdvisorVisits(projectId: string, refreshKey: () => string | undefined) {
  const customers = ref<AppAdvisorCustomer[]>([]);
  const preparations = ref<Extract<AppAdvisorFollowup, { type: 'preparation' }>[]>([]);
  const visits = ref<AppAdvisorVisit[]>([]);
  const loading = ref(false);
  const saving = ref(false);
  const error = ref('');
  let version = 0;

  async function load(): Promise<void> {
    const request = ++version;
    loading.value = true;
    error.value = '';
    try {
      const api = getKimiWebApi();
      const [people, results, records] = await Promise.all([
        api.listAdvisorCustomers(projectId), api.listAdvisorFollowups(projectId), api.listAdvisorVisits(projectId),
      ]);
      if (request !== version) return;
      customers.value = people;
      preparations.value = results.filter(item => item.type === 'preparation');
      visits.value = records;
    } catch {
      if (request === version) error.value = '无法读取回访记录，请刷新重试。';
    } finally {
      if (request === version) loading.value = false;
    }
  }

  async function mutate(run: () => Promise<AppAdvisorVisit>, failure: string): Promise<AppAdvisorVisit | undefined> {
    if (saving.value || loading.value) return undefined;
    saving.value = true;
    error.value = '';
    try {
      const updated = await run();
      await load();
      return updated;
    } catch (cause) {
      error.value = cause instanceof Error ? `${failure} ${cause.message}` : failure;
      return undefined;
    } finally {
      saving.value = false;
    }
  }

  watch(refreshKey, load, { immediate: true });
  return {
    customers, preparations, visits, loading, saving, error, load,
    download: (roundId: string, evidenceId: string) => getKimiWebApi().downloadAdvisorEvidence(projectId, roundId, evidenceId),
    record: (input: AppAdvisorEvidenceInput, file?: File) => mutate(
      async () => {
        const api = getKimiWebApi();
        const upload = file ? await api.uploadFile({ file, name: file.name, expiresInSec: 900 }) : undefined;
        return api.recordAdvisorEvidence(projectId, { ...input, ...(upload ? { fileId: upload.id } : {}) });
      }, '无法保存原始回访记录。'),
    edit: (roundId: string, input: { summary: string; message: string; expectedRevision: number }) => mutate(
      () => getKimiWebApi().editAdvisorRecap(projectId, roundId, input), '无法保存草稿，请核对最新版本。'),
  };
}
