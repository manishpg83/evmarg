<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

const { t } = useI18n();
</script>

<template>
  <footer>
    <nav :aria-label="t('app.footerMenu')">
      <RouterLink :to="{ name: 'about' }">{{ t('app.links.about') }}</RouterLink>
      <RouterLink :to="{ name: 'networks' }">{{ t('app.links.networks') }}</RouterLink>
      <RouterLink :to="{ name: 'states' }">{{ t('app.links.states') }}</RouterLink>
      <RouterLink :to="{ name: 'privacy' }">{{ t('app.links.privacy') }}</RouterLink>
    </nav>
  </footer>
</template>

<style scoped>
footer {
  padding: var(--s-4);
  border-top: 1px solid var(--c-line);
  background: var(--c-surface);
}

nav {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--s-5);
}

a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
</style>
