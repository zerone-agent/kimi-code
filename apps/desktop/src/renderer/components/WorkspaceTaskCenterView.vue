<script setup lang="ts">
import { useWorkspaceViews } from '@moonshot-ai/app-client/composables';
import { computed, reactive } from 'vue';
import type { TaskSessionSource } from '@moonshot-ai/app-core/api';
import { isMacosDesktop } from '@moonshot-ai/app-core/lib';
import { useKimiWebClient, useWorkbenchClient } from '@moonshot-ai/app-client/client';
import { workspacesStore } from '@moonshot-ai/app-client/stores';
import { useKimiI18n } from '@moonshot-ai/app-i18n';
import { Button, Icon } from '@moonshot-ai/app-ui';
import WorkspaceTaskProject from './WorkspaceTaskProject.vue';

const props = defineProps<{ mobile?: boolean }>();
const emit = defineEmits<{
  conversation: [source: TaskSessionSource, target?: { turnNumber?: number; toolId?: string; compose?: boolean }];
  addWorkspace: [];
}>();
const client = useKimiWebClient();
const workbenchClient = useWorkbenchClient();
const { workspacesView, workspaceById } = useWorkspaceViews();
const { t } = useKimiI18n();
const target = workbenchClient.taskCenterTarget;
const missing = computed(() => target.value && 'workspaceId' in target.value && !workspaceById.value.has(target.value.workspaceId));
const emptyProjects = reactive(new Set<string>());
const allProjectsEmpty = computed(() => workspacesView.value.every(project => emptyProjects.has(project.id)));
function updateProjectEmpty(id: string, empty: boolean): void {
  if (empty) emptyProjects.add(id);
  else emptyProjects.delete(id);
}
</script>

<template>
  <main class="task-center-main yanxu-theme yanxu-compact-page dashboard-main conversation-layout" :class="{ 'task-center-macos': isMacosDesktop && !props.mobile }">
    <div v-if="isMacosDesktop && !props.mobile" class="conversation-top-drag macos-desktop" aria-hidden="true" />
    <div class="task-scroll conversation-scroll">
      <div class="task-content">
        <header class="task-header">
          <h1>{{ t('workspace.taskCenter.title') }}</h1>
          <p class="task-description">{{ t('workspace.taskCenter.description') }}</p>
        </header>
        <p v-if="!target" class="page-message" role="alert">{{ t('workspace.taskCenter.invalid') }}</p>
        <template v-else>
          <p v-if="missing" class="page-message" role="alert">{{ t('workspace.taskCenter.missing') }} <Button variant="text" @click="workbenchClient.openTaskCenter()">{{ t('workspace.taskCenter.back') }}</Button></p>
          <div v-if="!workspacesView.length" class="empty-projects">
            <Icon name="folder-tree" size="lg" />
            <h2>{{ t('workspace.taskCenter.noProjects') }}</h2>
            <p>{{ t('workspace.taskCenter.addProjectHint') }}</p>
            <Button icon="plus" @click="emit('addWorkspace')">{{ t('workspace.taskCenter.addProject') }}</Button>
          </div>
          <div v-else class="task-projects">
            <WorkspaceTaskProject v-for="project in workspacesView" :key="JSON.stringify([project.id, project.hostId ?? null])" :workspace-id="project.id" @empty-change="updateProjectEmpty(project.id, $event)" @conversation="(source, anchor) => emit('conversation', source, anchor)" />
            <div v-if="allProjectsEmpty && !missing" class="empty-projects" role="status">
              <h2>{{ t('workspace.taskCenter.empty') }}</h2>
              <p>{{ t('workspace.taskCenter.emptyHint') }}</p>
            </div>
          </div>
        </template>
      </div>
    </div>
  </main>
</template>

<style scoped src="./chat/conversation-layout.css"></style>
<style scoped>
.task-content :deep(.tasks) { gap: var(--yanxu-card-gap); }
.task-content :deep(.task-card) { padding: 12px 14px; border-radius: var(--yanxu-card-radius); }
.task-content :deep(.task-card-heading) { align-items: center; gap: 8px; }
.task-content :deep(.task-card-heading .ui-icon-button) { width: 26px; height: 26px; border-radius: 8px; }
.task-content :deep(.instruction) { font-size: 14px; }
.task-content :deep(.task-summary) { margin: 6px 0 8px; min-height: 0; font-size: 13px; line-height: 1.5; }
.task-content :deep(.source-link) { margin-bottom: 8px; }
.task-content :deep(.task-warning) { margin-top: 6px; }
.task-content :deep(.task-card-footer) { gap: 8px; padding-top: 8px; }
.task-content :deep(.task-card:hover) { border-color: var(--color-accent-bd); }
.task-content :deep(.instruction:hover) { color: var(--color-accent); }
.task-content :deep(.task-state) { padding: 3px 7px; border-radius: 4px; background: var(--color-surface); }
.task-content :deep(.task-state.is-active) { color: var(--color-accent); background: var(--color-accent-soft); }
.task-content :deep(.is-active .state-dot) { background: currentColor; }
.task-center-main { min-height: 0; overflow: hidden; color: var(--color-text); box-sizing: border-box; }
.task-center-macos { padding-top: var(--panel-head-h, 48px); }
.task-scroll { overflow: auto; }
.task-content { box-sizing: border-box; width: 100%; max-width: var(--yanxu-page-width); margin: 0 auto; padding: 28px var(--yanxu-page-gutter) 40px; }
.task-header { margin-bottom: 20px; }
h1 { margin: 0 0 6px; font-size: 26px; font-weight: 600; letter-spacing: -.6px; line-height: 1.25; }
.task-description { color: var(--color-text-muted); font-size: 14px; line-height: 1.7; margin: 0; }
.task-projects { display: flex; flex-direction: column; gap: 20px; }
.page-message { padding: 12px 16px; border-radius: var(--yanxu-card-radius); background: var(--color-fill-1); font-size: 13px; line-height: 1.65; }
.empty-projects { text-align: center; padding: 32px 16px; color: var(--color-text-muted); }
.empty-projects > :deep(svg) { margin: 0 auto 16px; }
.empty-projects h2 { color: var(--color-text); font-size: 18px; font-weight: 500; }
.empty-projects p { margin-bottom: 24px; font-size: 14px; }
@media (max-width: 650px) { .task-content { padding-block: 24px; } h1 { font-size: 25px; } }
</style>
