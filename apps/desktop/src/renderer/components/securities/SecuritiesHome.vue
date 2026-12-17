<script setup lang="ts">
import { computed, ref } from 'vue';
import SecuritiesIcon from './SecuritiesIcon.vue';
import { useKimiWebClient } from '@moonshot-ai/app-client/client';
import {
  securitiesRoles,
  securitiesTaskPrompt,
  type SecuritiesRole,
  type SecuritiesSkill,
} from './catalog';
import { useSecurities } from './useSecurities';

const emit = defineEmits<{
  prompt: [skill: SecuritiesSkill, text: string];
}>();
import { useWorkspaceViews } from '@moonshot-ai/app-client/composables';
const client = useKimiWebClient();
const { activeWorkspaceId, workspacesView } = useWorkspaceViews();
const { role, skills, error, selectRole, bindWorkspace, workspaceByRole } =
  useSecurities();
const taskIcons: Partial<Record<string, InstanceType<typeof SecuritiesIcon>['$props']['name']>> = {
  morning: 'announcements',
  industry: 'search',
  review: 'checklist',
  followup: 'clock',
  account: 'accounts',
};
const taskDescriptions: Record<string, string> = {
  morning: '根据已选行情准备一份晨会简报',
  industry: '帮我阅读今天关注的 10 家公司的公告，只告诉我发生了哪些重要变化，并附上原文出处。',
  review: '帮我检查研究报告里的数字、时间和引用来源。',
};
const tasks = computed(() =>
  skills.value.filter(
    (skill) => skill.role === role.value && skill.source === 'org',
  ),
);
const activeRole = computed(
  () => securitiesRoles.find((item) => item.id === role.value)!,
);

const roleSwitch = ref<HTMLDetailsElement>();

function changeRole(next: SecuritiesRole): void {
  if (roleSwitch.value) roleSwitch.value.open = false;
  if (!selectRole(next)) return;
  const workspaceId = workspaceByRole.value[next];
  if (
    workspaceId &&
    workspacesView.value.some(
      (workspace) => workspace.id === workspaceId,
    )
  )
    client.openWorkspaceDraft(workspaceId);
}

function chooseTask(skill: SecuritiesSkill): void {
  const workspaceId = activeWorkspaceId.value;
  if (workspaceId && !bindWorkspace(workspaceId)) return;
  emit(
    'prompt',
    skill,
    securitiesTaskPrompt(skill, {
      company: '',
      period: '',
      materials: '',
    }),
  );
}
</script>

<template>
  <section class="securities-home">
    <div class="home-rec-heading">
      <span>证券工作推荐</span>
      <details ref="roleSwitch" class="role-switch">
        <summary>{{ activeRole.topics }}</summary>
        <div class="role-picker" role="group" aria-label="当前岗位">
        <button
          v-for="item in securitiesRoles"
          :key="item.id"
          type="button"
          :aria-pressed="role === item.id"
          @click="changeRole(item.id)"
        >
          {{ item.title }}
        </button>
      </div>
      </details>
    </div>
    <div class="home-rec-grid">
      <button
        v-for="skill in tasks"
        :key="skill.id"
        type="button"
        class="home-recommendation"
        @click="chooseTask(skill)"
      >
        <span class="home-rec-icon" aria-hidden="true"
          ><SecuritiesIcon :name="taskIcons[skill.id] ?? 'announcements'"
        /></span>
        <span
          ><b>{{ skill.id === 'morning' ? '准备晨会简报' : skill.title }}</b
          ><small :title="`${skill.description} · 产物 · ${skill.output}`"
            >{{ taskDescriptions[skill.id] ?? skill.prompt.split('。')[0] }}</small></span
        >
        <SecuritiesIcon class="arrow" name="arrow-right" />
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

  </section>
</template>

<style scoped>
.securities-home { width: 100%; margin: 36px auto 0; color: var(--color-yanxu-text); text-align: left; }
.home-rec-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; font-size: 14px; font-weight: 500; }
.role-switch { position: relative; font-size: 12px; color: var(--color-yanxu-faint); }
summary { list-style: none; cursor: pointer; }
summary:hover { color: var(--color-yanxu-accent); }
.role-picker { position: absolute; right: 0; top: 100%; z-index: 1; display: grid; background: white; border: 1px solid var(--color-yanxu-line); border-radius: 8px; padding: 4px; }
.role-picker button { padding: 8px 14px; border-radius: 6px; white-space: nowrap; }
.role-picker button:hover, .role-picker button[aria-pressed='true'] { background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); }
button { cursor: pointer; font: inherit; color: inherit; border: 0; background: white; }
.home-rec-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.home-recommendation { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 78px; padding: 14px; border: 1px solid var(--color-yanxu-line); border-radius: 10px; text-align: left; }
.home-recommendation:hover { background: var(--color-yanxu-surface); border-color: var(--color-yanxu-accent-border); }
.home-rec-icon { display: grid; place-items: center; flex: none; width: 36px; height: 36px; border-radius: 8px; background: var(--color-yanxu-accent-soft); color: var(--color-yanxu-accent); }
.home-recommendation > span:nth-child(2) { display: grid; gap: 4px; min-width: 0; }
.home-recommendation b { font-size: 14px; font-weight: 500; }
.home-recommendation small { color: var(--color-yanxu-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.arrow { width: 16px; height: 16px; flex: none; margin-left: auto; color: var(--color-yanxu-faint); }
.error { color: var(--color-yanxu-danger); font-size: 12px; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--color-yanxu-accent); outline-offset: 2px; }
@container (max-width: 640px) {
  .home-rec-grid { grid-template-columns: 1fr; }
}
</style>
