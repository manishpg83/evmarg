<script setup lang="ts">
import { useI18n } from 'vue-i18n';

// Shown for a route whose page file does not exist yet. See router.ts.
const { t } = useI18n();
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.notBuilt.title') }}</h1>
  </div>
</template>
