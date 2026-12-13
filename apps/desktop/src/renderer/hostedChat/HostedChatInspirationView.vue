<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { Icon } from '@moonshot-ai/app-ui';

const emit = defineEmits<{ choose: [prompt: string]; back: [] }>();
const { t } = useI18n();
const cards = ['morningBrief', 'announcement', 'industryTracking', 'clientCommunication', 'financialReport', 'deepResearch'] as const;
</script>

<template>
  <section class="hosted-inspiration yanxu-theme">
    <header class="hosted-inspiration-head">
      <h1>{{ t('hostedChat.sections.inspiration') }}</h1>
      <button type="button" @click="emit('back')">
        {{ t('hostedChat.inspiration.back') }}
        <Icon name="arrow-right" size="sm" />
      </button>
    </header>
    <div class="hosted-inspiration-scroll">
      <div class="hosted-inspiration-content">
        <h2>{{ t('hostedChat.sections.inspiration') }}</h2>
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
.hosted-inspiration-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); min-height: 56px; padding: var(--space-2) var(--space-5); border-bottom: var(--p-hairline) solid var(--color-line); }
.hosted-inspiration-head h1 { font-size: var(--text-base); font-weight: var(--weight-medium); }
.hosted-inspiration-head button { display: inline-flex; align-items: center; gap: var(--space-1); border: 0; border-radius: var(--radius-sm); padding: var(--space-1) var(--space-2); background: transparent; color: var(--color-text-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.hosted-inspiration-head button:hover { background: var(--color-hover); color: var(--color-text); }
.hosted-inspiration-head button:focus-visible, .hosted-inspiration-card:focus-visible { outline: none; box-shadow: inset var(--p-focus-ring); }
.hosted-inspiration-scroll { flex: 1; min-height: 0; overflow: auto; }
.hosted-inspiration-content { width: 100%; padding: var(--space-4) var(--space-5) var(--space-5); }
.hosted-inspiration-content h2 { font-size: clamp(26px, 2.4vw, 30px); font-weight: var(--weight-semibold); letter-spacing: -.025em; }
.hosted-inspiration-intro { margin-top: var(--space-2); color: var(--color-text-muted); font-size: var(--text-base); }
.hosted-inspiration-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); margin-top: var(--space-4); }
.hosted-inspiration-card { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; min-height: 170px; padding: var(--space-4); border: 1px solid var(--color-line); border-radius: 8px; background: var(--color-surface-raised); color: var(--color-text); text-align: left; font: inherit; cursor: pointer; transition: border-color .15s, background .15s; }
.hosted-inspiration-card:hover { border-color: var(--color-accent-bd); background: var(--color-surface); }
.hosted-inspiration-category { color: var(--color-accent); background: var(--color-accent-soft); border-radius: 4px; padding: 3px 7px; font-size: var(--text-xs); }
.hosted-inspiration-card strong { margin-top: var(--space-2); font-size: 16px; font-weight: var(--weight-semibold); }
.hosted-inspiration-description { margin-top: var(--space-2); color: var(--color-text-muted); font-size: var(--text-sm); line-height: 1.5; }
.hosted-inspiration-action { display: inline-flex; align-items: center; gap: var(--space-1); margin-top: auto; padding-top: var(--space-3); color: var(--color-accent); font-size: var(--text-sm); }
@media (max-width: 720px) { .hosted-inspiration-grid { grid-template-columns: 1fr; } .hosted-inspiration-card { min-height: 170px; } }
</style>
