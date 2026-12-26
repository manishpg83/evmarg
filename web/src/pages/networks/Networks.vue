<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api, type NetworksPage } from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import CoverageLabel from '../../app/components/CoverageLabel.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';

type Area = NetworksPage['areas'][number];
type Network = NetworksPage['networks'][number];

const { t } = useI18n();
const { data, error, loading, reload } = useLoad((signal) => api.getNetworks(signal));

const severalStates = computed(
  () => new Set((data.value?.areas ?? []).map(({ state }) => state.slug)).size > 1,
);
const nameOf = ({ name, state }: Area): string =>
  severalStates.value ? t('networks.areaInState', { area: name, state: state.name }) : name;

/** "2 stations", or "None listed" for an area that the network is not in. */
function countIn({ byArea }: Network, { slug, state }: Area): string {
  const own = byArea.find((one) => one.state === state.slug && one.area === slug);
  return own ? t('networks.stations', own.stationCount) : t('networks.noneListed');
}
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.titles.networks') }}</h1>
    <template v-if="data">
      <p>{{ t('networks.notAll') }}</p>
      <h2>{{ t('networks.areas') }}</h2>
      <ul v-if="data.areas.length">
        <li v-for="area in data.areas" :key="`${area.state.slug}/${area.slug}`">
          <h3>
            <RouterLink
              :to="{ name: 'area', params: { state: area.state.slug, area: area.slug } }"
              >{{ nameOf(area) }}</RouterLink
            >
          </h3>
          <CoverageLabel :status="area.status" />
        </li>
      </ul>
      <p v-else>{{ t('networks.noAreas') }}</p>
      <h2>{{ t('networks.list') }}</h2>
      <template v-if="data.networks.length">
        <ul>
          <li v-for="network in data.networks" :key="network.slug">
            <h3>{{ network.name }}</h3>
            <dl>
              <div>
                <dt>{{ t('networks.allAreas') }}</dt>
                <dd class="count">{{ t('networks.stations', network.stationCount) }}</dd>
              </div>
              <div v-for="area in data.areas" :key="`${area.state.slug}/${area.slug}`">
                <dt>{{ nameOf(area) }}</dt>
                <dd class="count">{{ countIn(network, area) }}</dd>
              </div>
              <div>
                <dt>{{ t('networks.live') }}</dt>
                <dd>
                  {{
                    network.hasLiveStatus
                      ? t('networks.liveSupplied')
                      : t('networks.liveNotSupplied')
                  }}
                </dd>
              </div>
            </dl>
          </li>
        </ul>
        <p class="counting">{{ t('networks.counting') }}</p>
      </template>
      <p v-else>{{ t('networks.noNetworks') }}</p>
    </template>
    <LoadingBlocks v-else-if="loading" :label="t('networks.loading')" :count="2" />
    <LoadFailure
      v-else-if="error"
      :error="error"
      :failed-text="t('networks.failed')"
      @retry="reload"
    />
  </div>
</template>

<style scoped>
h2 {
  margin-top: var(--s-5);
}

ul {
  display: grid;
  gap: var(--s-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  min-width: 0;
  padding: var(--s-3) var(--s-4);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
}

h3 {
  margin: 0 0 var(--s-1);
  font-size: var(--t-l);
  line-height: 1.35;
}

h3:lang(hi) {
  line-height: 1.6;
}

dl {
  margin: 0;
}

dl div {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s-4);
  padding: var(--s-1) 0;
  border-top: 1px solid var(--c-line);
}

/* Only as wide as the longest word needs, so that a line breaks between words. When both parts do
   not fit beside each other, as with large text, the second one goes below. */
dt,
dd {
  flex: 1 1 min-content;
  max-width: 100%;
}

dd {
  margin: 0;
  font-weight: 700;
  text-align: right;
}

/* "25 stations" stays on one line. */
.count {
  flex: 0 0 auto;
  margin-left: auto;
}

.counting {
  margin-top: var(--s-4);
}

@media (min-width: 720px) {
  ul {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
