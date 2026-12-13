<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@moonshot-ai/app-ui';

const props = defineProps<{
  skills: readonly {
    key: string;
    title: string;
    name: string;
    description: string;
    category: string;
    origin: string;
    group: string;
    selected: boolean;
    choose: () => void;
    remove: () => void;
  }[];
  loading: boolean;
  refreshFailed: boolean;
}>();

const search = ref('');
const category = ref('');
const categories = computed(() => [...new Set(props.skills.map(skill => skill.category).filter(Boolean))]);
watch(categories, values => {
  if (!values.includes(category.value)) category.value = '';
});
const groups = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  const matches = props.skills.filter(skill => (!category.value || category.value === skill.category) &&
    (!query || [skill.name, skill.title, skill.description, skill.category, skill.origin].some(value => value.toLocaleLowerCase().includes(query))));
  if (query) {
    const nameMatch = (skill: typeof matches[number]) => [skill.name, skill.title].some(value => value.toLocaleLowerCase().includes(query));
    matches.sort((a, b) => Number(nameMatch(b)) - Number(nameMatch(a)));
  }
  return ['本岗位常用技能', '我的技能', '其他可用技能']
    .map(label => ({ label, items: matches.filter(skill => skill.group === label) }))
    .filter(group => group.items.length);
});
</script>

<template>
  <section class="workbench-skill-menu" aria-label="其他技能">
    <div class="skill-search">
      <label>
        <Icon name="search" size="sm" />
        <input v-model="search" aria-label="搜索可用技能" placeholder="搜索其他技能" @keydown.enter.prevent />
      </label>
      <select v-if="categories.length" v-model="category" aria-label="技能分类" @keydown.up.stop @keydown.down.stop>
        <option value="">全部分类</option>
        <option v-for="value in categories" :key="value" :value="value">{{ value }}</option>
      </select>
    </div>
    <p v-if="refreshFailed" role="status">会话技能刷新失败，重新打开可重试。</p>
    <p v-if="loading && !skills.length">正在加载技能…</p>
    <p v-else-if="!groups.length">{{ skills.length ? '没有匹配的可用技能' : '当前会话没有其他可用技能' }}</p>
    <section v-for="group in groups" :key="group.label" :aria-label="group.label">
      <div class="group-title">{{ group.label }}</div>
      <div v-for="skill in group.items" :key="skill.key" class="workbench-skill-row">
        <button
          type="button"
          role="menuitem"
          :title="[skill.description, skill.origin].filter(Boolean).join('\n')"
          :aria-label="skill.title"
          :disabled="skill.selected"
          @click="skill.choose"
        >
          <Icon :name="skill.selected ? 'check' : 'skill'" size="sm" />
          <span>{{ skill.title }}</span>
          <small>{{ skill.category }}</small>
        </button>
        <button v-if="skill.selected" type="button" role="menuitem" class="workbench-skill-remove" :aria-label="'移除技能 ' + skill.title" @click="skill.remove">移除</button>
      </div>
    </section>
  </section>
</template>

<style scoped>
.workbench-skill-menu {
  flex: none;
  margin: 4px 0;
  padding: 8px 0;
  border-block: 1px solid var(--color-line);
  color: var(--color-text);
  font-size: 13px;
}
.skill-search { display: flex; gap: 6px; padding: 0 6px; }
.skill-search label, select {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  background: var(--color-bg);
  color: var(--color-text-muted);
  border: 1px solid var(--color-line);
  border-radius: 7px;
}
.skill-search label { flex: 1; }
.skill-search label:focus-within { border-color: var(--color-accent); }
input, select, button { font: inherit; }
input { min-width: 0; width: 100%; padding: 0; background: transparent; border: 0; color: var(--color-text); outline: none; }
select { max-width: 40%; }
.group-title, p { padding: 8px 10px 4px; color: var(--color-text-muted); font-size: 12px; }
.workbench-skill-row { display: flex; align-items: center; }
.workbench-skill-row button {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 8px;
  min-width: 0;
  padding: 7px 10px;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}
.workbench-skill-row button:not(:disabled):is(:hover, :focus-visible) { background: var(--color-selected); }
.workbench-skill-row button:disabled { color: var(--color-accent); cursor: default; }
.workbench-skill-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.workbench-skill-row small { color: var(--color-text-muted); font-size: 12px; }
.workbench-skill-row .workbench-skill-remove { flex: none; font-size: 12px; }
</style>
