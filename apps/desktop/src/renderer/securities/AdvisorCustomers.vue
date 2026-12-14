<script setup lang="ts">
import { ref } from 'vue';

import AdvisorCustomerActivity from './AdvisorCustomerActivity.vue';
import { useAdvisorCustomers } from './useAdvisorCustomers';

const props = defineProps<{ workspaceId: string; refreshKey?: string }>();
const { customers, visits, loading, saving, error, load, create } = useAdvisorCustomers(props.workspaceId, () => props.refreshKey);
const name = ref('');
const notes = ref('');

async function submit(): Promise<void> {
  if (!name.value.trim() || saving.value || loading.value) return;
  if (!await create(name.value, notes.value)) return;
  name.value = '';
  notes.value = '';
}
</script>

<template>
  <section class="advisor-page advisor-customers">
    <div class="section-title">
      <h2>客户资料</h2>
      <button class="link" type="button" :disabled="loading || saving" @click="load">刷新</button>
    </div>
    <div class="advisor-connector"><strong>CRM 连接器</strong><span>待实施</span></div>
    <form class="info-card advisor-customer-form" @submit.prevent="submit">
      <h3>手动录入客户</h3>
      <label>客户姓名<input v-model="name" maxlength="200" required :disabled="saving" /></label>
      <label>客户备注<textarea v-model="notes" maxlength="20000" rows="3" :disabled="saving" /></label>
      <button class="primary" type="submit" :disabled="!name.trim() || saving || loading">添加客户</button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">正在读取客户资料…</p>
    <p v-else-if="!customers.length && !error" class="empty">还没有客户资料。</p>
    <div v-else-if="customers.length" class="advisor-card-grid">
      <article v-for="customer in customers" :key="customer.id" class="info-card">
        <h3>{{ customer.name }}</h3>
        <p v-if="customer.notes" class="customer-notes">{{ customer.notes }}</p>
        <span class="meta">手动录入</span>
        <AdvisorCustomerActivity :customer-id="customer.id" :visits="visits" />
      </article>
    </div>
  </section>
</template>

<style scoped src="./advisor-workbench.css"></style>
