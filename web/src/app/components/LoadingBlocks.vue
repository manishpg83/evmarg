<script setup lang="ts">
/** Grey blocks in place of what is being loaded. "label" says what it is, such as "Loading areas". */
const { label, count = 3 } = defineProps<{ label: string; count?: number }>();
</script>

<template>
  <!-- scroll.ts looks for data-loading. Not aria-busy: it can keep the label from being read out. -->
  <div data-loading>
    <p role="status">{{ label }}</p>
    <div v-for="n in count" :key="n" class="block" aria-hidden="true"></div>
  </div>
</template>

<style scoped>
.block {
  height: 120px;
  margin-bottom: var(--s-3);
  border-radius: var(--r-m);
  background: var(--c-line);
  animation: pulse 1.4s ease-in-out infinite alternate;
}

@keyframes pulse {
  to {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .block {
    animation: none;
  }
}
</style>
