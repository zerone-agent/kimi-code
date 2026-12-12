<script setup lang="ts">
defineProps<{ size: number }>();

const brandMarkUrl = `${import.meta.env.BASE_URL}yanxu-mark.svg`;
</script>

<template>
  <img class="yanxu-brand-mark" :src="brandMarkUrl" alt="" :width="size" :height="size" />
</template>

<style scoped>
.yanxu-brand-mark {
  display: block;
  flex: none;
}
</style>
