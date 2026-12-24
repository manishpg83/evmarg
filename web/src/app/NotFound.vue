<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import BaseButton from './components/BaseButton.vue';

const { t } = useI18n();
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.notFound.title') }}</h1>
    <p>{{ t('app.notFound.text') }}</p>
    <div class="actions">
      <BaseButton main :to="{ name: 'home' }">{{ t('app.findCharger') }}</BaseButton>
      <BaseButton :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
    </div>
  </div>
</template>
