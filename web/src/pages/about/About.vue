<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api, type AreaStatus } from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import ContactEmail from '../../app/components/ContactEmail.vue';
import CoverageLabel from '../../app/components/CoverageLabel.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import { useFormat } from '../../app/format.ts';

const { t } = useI18n();
const { date } = useFormat();
const { data, error, loading, reload } = useLoad((signal) => api.getAboutData(signal));

/**
 * The text waits for the first answer. The data adds lines above and between it, which would move
 * the page after Back or a link to #coverage has set the position.
 */
const waiting = computed(() => !data.value && !error.value);
const updated = computed(() => {
  if (data.value) {
    const day = data.value.listUpdatedOn;
    return day ? t('about.updated.on', { date: date(day) }) : t('about.updated.never');
  }
  return loading.value ? t('about.updated.loading') : t('about.updated.failed');
});
const meanings = computed((): { status: AreaStatus; meaning: string }[] => [
  { status: 'verified', meaning: t('about.coverage.verified') },
  { status: 'partly_covered', meaning: t('about.coverage.partly') },
  { status: 'not_covered', meaning: t('about.coverage.not') },
]);
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.titles.about') }}</h1>
    <LoadingBlocks v-if="waiting" :label="t('about.loading')" />
    <template v-else>
      <p>{{ updated }}</p>

      <h2>{{ t('about.checks.title') }}</h2>
      <p>{{ t('about.checks.how') }}</p>
      <p>{{ t('about.checks.often') }}</p>

      <h2>{{ t('about.status.title') }}</h2>
      <p>{{ t('about.status.text') }}</p>

      <h2 id="coverage">{{ t('about.coverage.title') }}</h2>
      <dl>
        <template v-for="{ status, meaning } in meanings" :key="status">
          <dt><CoverageLabel :status="status" /></dt>
          <dd>{{ meaning }}</dd>
        </template>
      </dl>

      <h2>{{ t('about.sources.title') }}</h2>
      <dl v-if="data">
        <template v-for="source in data.sources" :key="source.name">
          <dt>
            <a v-if="source.url" :href="source.url">{{ source.name }}</a>
            <template v-else>{{ source.name }}</template>
          </dt>
          <dd>
            <p>{{ source.creditText }}</p>
            <p v-if="source.use === 'leads'">{{ t('about.sources.leads') }}</p>
            <p v-if="source.use === 'map_and_places'">{{ t('about.sources.map') }}</p>
            <i18n-t
              v-if="source.licenceName"
              keypath="about.sources.licence"
              tag="p"
              scope="global"
            >
              <template #licence>
                <a v-if="source.licenceUrl" :href="source.licenceUrl">{{ source.licenceName }}</a>
                <template v-else>{{ source.licenceName }}</template>
              </template>
            </i18n-t>
            <p v-if="source.use === 'map_and_places'">
              {{ t('about.sources.placeListLicence') }}
              <a :href="data.placeListUrl" download>{{ t('about.sources.placeList') }}</a>
            </p>
          </dd>
        </template>
      </dl>
      <LoadingBlocks v-else-if="loading" :label="t('about.sources.loading')" :count="2" />
      <LoadFailure
        v-else-if="error"
        :error="error"
        :failed-text="t('about.sources.failed')"
        @retry="reload"
      />

      <h2>{{ t('about.order.title') }}</h2>
      <i18n-t keypath="about.order.text" tag="p" scope="global">
        <template #networks>
          <RouterLink :to="{ name: 'networks' }">{{ t('app.links.networks') }}</RouterLink>
        </template>
      </i18n-t>

      <h2 id="contact">{{ t('about.contact.title') }}</h2>
      <i18n-t keypath="about.contact.text" tag="p" scope="global">
        <template #address><ContactEmail /></template>
      </i18n-t>
    </template>
  </div>
</template>

<style scoped>
h2 {
  margin-top: var(--s-5);
}

p {
  margin-bottom: var(--s-3);
}

dl {
  margin: 0;
}

dt {
  font-weight: 700;
}

dd {
  margin: 0 0 var(--s-3);
}

dd p {
  margin-bottom: var(--s-1);
}
</style>
