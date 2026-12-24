<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router';

// A link when it has "to" (a page of ours) or "href" (elsewhere), otherwise a button. Other
// attributes, such as disabled, aria-expanded and @click, go to the element itself.
const { to = undefined, href = undefined } = defineProps<{
  to?: RouteLocationRaw;
  href?: string;
  /** The lime one. At most one in a view, and never in a list of stations (design.md, section 6) */
  main?: boolean;
}>();
</script>

<template>
  <RouterLink v-if="to !== undefined" :to="to" class="button" :class="{ main }"
    ><slot
  /></RouterLink>
  <a v-else-if="href !== undefined" :href="href" class="button" :class="{ main }"><slot /></a>
  <button v-else type="button" class="button" :class="{ main }"><slot /></button>
</template>

<style scoped>
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s-2);
  min-height: var(--tap);
  padding: var(--s-2) var(--s-4);
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  font: 700 var(--t-m) / 1.4 var(--font);
  text-align: center;
  text-decoration: none;
  cursor: pointer;
}

.button:hover {
  background: var(--c-link-soft);
}

.main {
  background: var(--c-brand);
}

.main:hover {
  background: var(--c-brand-hover);
}
</style>
