<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

const { t } = useI18n();
</script>

<template>
  <header class="top">
    <RouterLink :to="{ name: 'home' }" class="logo" :aria-label="t('app.name')">
      <!-- The artwork of brand/icon.svg, unchanged (design.md, section 3). -->
      <svg viewBox="0 0 144 150" width="38.4" height="40" aria-hidden="true">
        <path
          d="M72 12 C39 12 15 36 15 67 C15 96 48 124 72 145 C96 124 129 96 129 67 C129 36 105 12 72 12Z"
          fill="#B6F542"
        />
        <path d="M79 29 L45 77 H69 L60 112 L101 60 H76 L79 29Z" fill="#111827" />
      </svg>
      <span
        ><b>{{ t('app.brandStart') }}</b
        >{{ t('app.brandEnd') }}</span
      >
    </RouterLink>
    <nav :aria-label="t('app.mainMenu')">
      <RouterLink :to="{ name: 'states' }">{{ t('app.links.states') }}</RouterLink>
    </nav>
  </header>
</template>

<style scoped>
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  column-gap: var(--s-4);
  min-height: 72px;
  padding: 0 max(var(--s-4), calc((100vw - 1120px) / 2));
  background: var(--c-ink);
}

a {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  color: var(--c-surface);
}

a:focus-visible {
  outline-color: var(--c-brand);
  outline-offset: 2px;
}

.logo {
  gap: 6px;
  font-size: var(--t-l);
  font-weight: 800;
  text-decoration: none;
}

.logo b {
  color: var(--c-brand);
  font-weight: inherit;
}

.logo svg {
  flex: none;
  width: 44px;
  height: 46px;
}

nav a {
  padding: 0 var(--s-3);
  border: 1px solid var(--c-control);
  border-radius: var(--r-m);
  font-weight: 600;
  text-decoration: none;
}

nav a:hover {
  background: var(--c-muted);
}

@media (max-width: 420px) {
  .top {
    min-height: 64px;
    padding-right: var(--s-3);
    padding-left: var(--s-3);
  }
}
</style>
