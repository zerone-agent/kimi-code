import { ref, watch } from 'vue';
import type { AppAdvisorCustomer, AppAdvisorVisit } from '@moonshot-ai/app-core/api';
import { getKimiWebApi } from '../api';

export function useAdvisorCustomers(workspaceId: string, refreshKey: () => string | undefined) {
  const customers = ref<AppAdvisorCustomer[]>([]);
  const visits = ref<AppAdvisorVisit[]>([]);
  const loading = ref(false);
  const saving = ref(false);
  const error = ref('');

  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const api = getKimiWebApi();
      const [people, records] = await Promise.all([api.listAdvisorCustomers(workspaceId), api.listAdvisorVisits(workspaceId)]);
      customers.value = people;
      visits.value = records;
    } catch {
      error.value = '无法读取客户资料，请刷新重试。';
    } finally {
      loading.value = false;
    }
  }

  async function create(name: string, notes: string): Promise<boolean> {
    saving.value = true;
    error.value = '';
    try {
      const customer = await getKimiWebApi().createAdvisorCustomer(workspaceId, { name, notes });
      customers.value.unshift(customer);
      return true;
    } catch {
      error.value = '无法保存客户资料，请重试。';
      return false;
    } finally {
      saving.value = false;
    }
  }

  watch(refreshKey, load, { immediate: true });
  return { customers, visits, loading, saving, error, load, create };
}
