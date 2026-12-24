<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSite } from '../api/site.ts';

/** The contact address, as a link that opens a new email (AC-117, AC-118). */
const { subject = undefined } = defineProps<{ subject?: string }>();
const { t } = useI18n();
const { data: site, error, reload } = useSite();

const address = computed(() => site.value?.contactEmail);
const href = computed(() => {
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return `mailto:${address.value}${query}`;
});
</script>

<template>
  <a v-if="address" :href="href">{{ address }}</a>
  <b v-else-if="site">{{ t('app.contact.notSupplied') }}</b>
  <span v-else-if="error" role="alert">
    {{ t('app.contact.failed') }}
    <button type="button" class="again" @click="reload">{{ t('app.tryAgain') }}</button>
  </span>
  <span v-else>{{ t('app.contact.loading') }}</span>
</template>

<style scoped>
.again {
  min-height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--c-link);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
