<script setup lang="ts">
import BaseIcon, { type IconName } from './BaseIcon.vue';

// A message with an icon. Screen readers announce an error by themselves. For the other kinds, put
// the message inside an element with role="status" that is already on the page.
const { kind = 'info', icon = undefined } = defineProps<{
  kind?: 'info' | 'warning' | 'error';
  icon?: IconName;
}>();
</script>

<template>
  <div class="message" :class="kind" :role="kind === 'error' ? 'alert' : undefined">
    <BaseIcon class="mark" :name="icon ?? (kind === 'info' ? 'info' : 'warning')" />
    <div class="body"><slot /></div>
  </div>
</template>

<style scoped>
.message {
  display: flex;
  gap: var(--s-3);
  margin: 0 0 var(--s-3);
  padding: var(--s-3);
  border: 1px solid var(--c-link);
  border-radius: var(--r-m);
  background: var(--c-link-soft);
  color: var(--c-ink);
}

.warning {
  border-color: var(--c-warn);
  background: var(--c-warn-soft);
}

.error {
  border-color: var(--c-bad);
  background: var(--c-bad-soft);
}

.mark {
  margin-top: 2px;
}

.body {
  flex: 1;
  min-width: 0;
}

.body > :deep(p:last-child) {
  margin-bottom: 0;
}
</style>
