<script setup lang="ts">
defineProps<{ size: number }>();
</script>

<template>
  <img class="yanxu-brand-mark" src="/yanxu-mark.svg" alt="" :width="size" :height="size" />
</template>

<style scoped>
.yanxu-brand-mark {
  display: block;
  flex: none;
}
</style>
