<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api } from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import CoverageLabel from '../../app/components/CoverageLabel.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import { usePageTitle } from '../../app/page-title.ts';
import BrowseRow from './BrowseRow.vue';

/** "state" is the slug in the address. */
const { state } = defineProps<{ state: string }>();
const { t } = useI18n();
const { data, error, loading, reload } = useLoad(
  (signal) => api.getState(state, signal),
  () => state,
);

const notFound = computed(() => !data.value && error.value?.kind === 'not-found');
const title = computed(() => {
  if (data.value) return t('browse.stateTitle', { state: data.value.name });
  return notFound.value ? t('app.notFound.title') : undefined;
});
usePageTitle(() => title.value);

/** Cities first, then highways. The API has sorted each A to Z (AC-94). */
const groups = computed(() => {
  const areas = data.value?.areas ?? [];
  return [
    { id: 'city', heading: t('browse.cities'), areas: areas.filter(({ type }) => type === 'city') },
    // Also a kind of area that a later API may send, so that none is lost.
    {
      id: 'highway',
      heading: t('browse.highways'),
      areas: areas.filter(({ type }) => type !== 'city'),
    },
  ].filter((group) => group.areas.length > 0);
});
</script>

<template>
  <div class="wrap">
    <RouterLink :to="{ name: 'states' }" class="back">{{ t('browse.allStates') }}</RouterLink>
    <h1>{{ title ?? t('app.titles.state') }}</h1>
    <template v-if="data">
      <template v-for="group in groups" :key="group.id">
        <h2>{{ group.heading }}</h2>
        <ul>
          <BrowseRow
            v-for="area in group.areas"
            :key="area.slug"
            :to="{ name: 'area', params: { state: data.slug, area: area.slug } }"
            :name="area.name"
          >
            <CoverageLabel :status="area.status" :verified-on="area.verifiedOn" class="status" />
            <span v-if="area.stationCount !== null && area.networkCount !== null" class="muted">{{
              t('browse.counts', {
                stations: t('browse.stations', area.stationCount),
                networks: t('browse.networks', area.networkCount),
              })
            }}</span>
          </BrowseRow>
        </ul>
      </template>
      <h2>{{ t('browse.everywhereElse') }}</h2>
      <ul>
        <BrowseRow
          :to="{ name: 'area', params: { state: data.slug, area: 'rest' } }"
          :name="t('browse.rest', { state: data.name })"
        >
          <CoverageLabel status="not_covered" class="status" />
        </BrowseRow>
      </ul>
      <p>
        <RouterLink :to="{ name: 'about', hash: '#coverage' }">{{ t('browse.labels') }}</RouterLink>
      </p>
    </template>
    <LoadingBlocks v-else-if="loading" :label="t('browse.loading')" />
    <template v-else-if="notFound">
      <p>{{ t('browse.unknown') }}</p>
      <div class="actions">
        <BaseButton main :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
        <BaseButton :to="{ name: 'home' }">{{ t('browse.searchPlace') }}</BaseButton>
      </div>
    </template>
    <LoadFailure v-else-if="error" :error="error" :failed-text="t('browse.failed')" @retry="reload">
      <BaseButton :to="{ name: 'home' }">{{ t('browse.searchPlace') }}</BaseButton>
    </LoadFailure>
  </div>
</template>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}

h2 {
  margin-top: var(--s-5);
}

ul {
  margin: 0 0 var(--s-4);
  padding: 0;
}

.status {
  display: flex;
  margin-top: var(--s-1);
}
</style>
