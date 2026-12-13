<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { Icon } from '@moonshot-ai/app-ui';

const emit = defineEmits<{ choose: [prompt: string] }>();
const { t } = useI18n();
const cards = ['morningBrief', 'announcement', 'industryTracking', 'clientCommunication', 'financialReport', 'deepResearch'] as const;
</script>

<template>
  <section class="hosted-inspiration yanxu-theme yanxu-compact-page">
    <div class="hosted-inspiration-scroll">
      <div class="hosted-chat-page-content">
        <h1 class="hosted-chat-page-title">{{ t('hostedChat.sections.inspiration') }}</h1>
        <p class="hosted-inspiration-intro">{{ t('hostedChat.inspiration.intro') }}</p>
        <div class="hosted-inspiration-grid">
          <button
            v-for="card in cards"
            :key="card"
            type="button"
            class="hosted-inspiration-card"
            @click="emit('choose', t(`hostedChat.inspiration.cards.${card}.prompt`))"
          >
            <span class="hosted-inspiration-category">{{ t(`hostedChat.inspiration.cards.${card}.category`) }}</span>
            <strong>{{ t(`hostedChat.inspiration.cards.${card}.title`) }}</strong>
            <span class="hosted-inspiration-description">{{ t(`hostedChat.inspiration.cards.${card}.prompt`) }}</span>
            <span class="hosted-inspiration-action">
              {{ t('hostedChat.inspiration.use') }}
              <Icon name="arrow-up-right" size="sm" />
            </span>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hosted-inspiration { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--color-bg); color: var(--color-text); }
.hosted-inspiration-scroll { flex: 1; min-height: 0; overflow: auto; }

.hosted-inspiration-intro { margin: 0; color: var(--color-text-muted); font-size: 14px; line-height: 1.7; }
.hosted-inspiration-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--yanxu-card-gap); margin-top: var(--yanxu-card-gap); }
.hosted-inspiration-card { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; padding: 12px 14px; border: 1px solid var(--color-line); border-radius: var(--yanxu-card-radius); background: var(--color-surface-raised); color: var(--color-text); text-align: left; font: inherit; cursor: pointer; transition: border-color .15s, background .15s; }
.hosted-inspiration-card:focus-visible { outline: none; box-shadow: inset var(--p-focus-ring); }
.hosted-inspiration-card:hover { border-color: var(--color-accent-bd); }
.hosted-inspiration-category { color: var(--color-accent); background: var(--color-accent-soft); border-radius: 4px; padding: 3px 7px; font-size: var(--text-xs); }
.hosted-inspiration-card strong { margin-top: var(--space-2); font-size: 14px; font-weight: var(--weight-semibold); }
.hosted-inspiration-description { margin-top: var(--space-2); color: var(--color-text-muted); font-size: var(--text-sm); line-height: 1.5; }
.hosted-inspiration-action { display: inline-flex; align-items: center; gap: var(--space-1); margin-top: auto; padding-top: var(--space-3); color: var(--color-accent); font-size: var(--text-sm); }
@media (max-width: 720px) { .hosted-inspiration-grid { grid-template-columns: 1fr; } }
</style>
