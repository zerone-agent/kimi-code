<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@moonshot-ai/app-ui';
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
const client = useKimiWebClient();
const { role, skills, error, selectRole, bindWorkspace, workspaceByRole } =
  useSecurities();
const taskIcons: Record<string, string> = {
  morning: 'file-text',
  industry: 'search',
  review: 'check',
  followup: 'clock',
  account: 'histogram',
};
const tasks = computed(() =>
  skills.value.filter(
    (skill) => skill.role === role.value && skill.source === 'org',
  ),
);
const activeRole = computed(
  () => securitiesRoles.find((item) => item.id === role.value)!,
);

function changeRole(next: SecuritiesRole): void {
  if (!selectRole(next)) return;
  const workspaceId = workspaceByRole.value[next];
  if (
    workspaceId &&
    client.workspacesView.value.some(
      (workspace) => workspace.id === workspaceId,
    )
  )
    client.openWorkspaceDraft(workspaceId);
}

function chooseTask(skill: SecuritiesSkill): void {
  const workspaceId = client.activeWorkspaceId.value;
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
    </div>
    <p class="home-topics">{{ activeRole.topics }}</p>
    <div class="home-rec-grid">
      <button
        v-for="(skill, index) in tasks"
        :key="skill.id"
        type="button"
        class="home-recommendation"
        :class="{ primary: index === 0 }"
        @click="chooseTask(skill)"
      >
        <span class="home-rec-icon" aria-hidden="true"
          ><Icon :name="taskIcons[skill.id] ?? 'skill'"
        /></span>
        <span
          ><b>{{ skill.id === 'morning' ? '准备晨会简报' : skill.title }}</b
          ><small :title="skill.description"
            >{{ skill.prompt.split('。')[0] }}。</small
          ><small class="task-output">产物 · {{ skill.output }}</small></span
        >
        <Icon
          class="arrow"
          name="arrow-up-right"
          size="sm"
          aria-hidden="true"
        />
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p class="conversation-note">
      点击推荐即可开始对话，按需补充公司、时间与资料。
    </p>
  </section>
</template>

<style scoped>
.securities-home {
  width: min(760px, 100%);
  margin: 54px auto 36px;
  color: #3d4d40;
  text-align: left;
}
.home-rec-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}
.role-picker {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: #f5f6f2;
  border-radius: 7px;
}
.role-picker button {
  padding: 6px 12px;
  font-size: 11px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #8b958b;
  cursor: pointer;
}
.role-picker button[aria-pressed='true'] {
  background: #fff;
  color: #31543c;
  box-shadow: 0 1px 4px #2030200d;
}
.home-topics {
  color: #9aa199;
  font-size: 10px;
  margin: 7px 0 12px;
}
.home-rec-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.home-recommendation {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  min-height: 72px;
  padding: 12px;
  border: 1px solid #e6e9e5;
  border-radius: 9px;
  text-align: left;
  background: #fff;
  cursor: pointer;
}
.home-recommendation:hover {
  background: #f8faf7;
  border-color: #b1c1a6;
}
.home-recommendation.primary {
  background: #f6f9f5;
  border-color: #dae5d8;
}
.home-rec-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 31px;
  height: 31px;
  border-radius: 8px;
  background: #edf3ec;
  color: #42654c;
  font-size: 16px;
}
.home-recommendation > span:nth-child(2) {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.home-recommendation b {
  color: #3d4d40;
  font-size: 12px;
  font-weight: 550;
}
.home-recommendation small {
  color: #8b958b;
  font-size: 10px;
  line-height: 1.7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.home-recommendation .task-output {
  color: #6d856d;
}
.arrow {
  margin-left: auto;
  color: #a1aaa1;
}
.conversation-note {
  margin: 12px 0;
  color: #9aa199;
  font-size: 10px;
  line-height: 1.8;
}
.error {
  color: #a85d48;
  font-size: 12px;
}
button:focus-visible,
select:focus-visible {
  outline: 2px solid #648369;
  outline-offset: 3px;
}
@media (max-width: 650px) {
  .home-rec-grid {
    grid-template-columns: 1fr;
  }
  .role-picker button {
    padding: 5px 8px;
  }
}
</style>
