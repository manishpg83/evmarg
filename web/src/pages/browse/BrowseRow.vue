<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router';

/** One state or area in a list of Browse by state. The whole box is the link. */
defineProps<{ to: RouteLocationRaw; name: string }>();
</script>

<template>
  <li>
    <RouterLink :to="to" class="row">
      <b>{{ name }}</b>
      <slot />
    </RouterLink>
  </li>
</template>

<style scoped>
li {
  margin-bottom: var(--s-2);
  list-style: none;
}

.row {
  display: block;
  padding: var(--s-3) var(--s-4);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  text-decoration: none;
}

.row:hover {
  border-color: var(--c-link);
}

b {
  display: block;
  color: var(--c-link);
  font-size: var(--t-l);
  line-height: 1.35;
  text-decoration: underline;
}

b:lang(hi) {
  line-height: 1.6;
}
</style>
