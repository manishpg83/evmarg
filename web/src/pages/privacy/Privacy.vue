<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import ContactEmail from '../../app/components/ContactEmail.vue';

// Every sentence says what the site and the server do (architecture.md, section 5). A change to what
// is sent, stored or logged needs a change here too.
const { t } = useI18n();
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.titles.privacy') }}</h1>
    <h2>{{ t('privacy.location.title') }}</h2>
    <p>{{ t('privacy.location.text') }}</p>
    <h2>{{ t('privacy.search.title') }}</h2>
    <p>{{ t('privacy.search.text') }}</p>
    <h2>{{ t('privacy.device.title') }}</h2>
    <p>{{ t('privacy.device.text') }}</p>
    <p>{{ t('privacy.device.cookies') }}</p>
    <h2>{{ t('privacy.logs.title') }}</h2>
    <p>{{ t('privacy.logs.text') }}</p>
    <p>{{ t('privacy.logs.limits') }}</p>
    <p>{{ t('privacy.logs.where') }}</p>
    <h2>{{ t('privacy.map.title') }}</h2>
    <p>{{ t('privacy.map.text') }}</p>
    <h2>{{ t('privacy.links.title') }}</h2>
    <p>{{ t('privacy.links.text') }}</p>
    <h2>{{ t('privacy.totals.title') }}</h2>
    <p>{{ t('privacy.totals.text') }}</p>
    <h2>{{ t('privacy.email.title') }}</h2>
    <p>{{ t('privacy.email.text') }}</p>
    <h2 id="contact">{{ t('privacy.contact.title') }}</h2>
    <i18n-t keypath="privacy.contact.text" tag="p" scope="global">
      <template #address><ContactEmail /></template>
    </i18n-t>
    <p>{{ t('privacy.contact.owner') }}</p>
  </div>
</template>

<style scoped>
h2 {
  margin-top: var(--s-5);
}

p {
  margin-bottom: var(--s-3);
}
</style>
