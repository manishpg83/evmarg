<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api, type SearchRequest } from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import { useSite } from '../../app/api/site.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import { usePageTitle } from '../../app/page-title.ts';
import { searchOrigin } from '../../app/search-origin.ts';
import StationMap, { type MapState, type SearchPoint } from '../../map/StationMap.vue';
import { useList } from '../home/list.ts';
import { useOffline } from './connection.ts';
import FilterPanel from './FilterPanel.vue';
import NotCovered from './NotCovered.vue';
import { useListPosition } from './position.ts';
import ResultNotes from './ResultNotes.vue';
import { filters, firstFilters, useSearch } from './search.ts';
import SearchControls from './SearchControls.vue';
import StationList from './StationList.vue';
import { pageSize, radii, useVisit } from './visit.ts';

// The results of a search (/search, from search-origin.ts) and of an area (/in/<state>/<area>, with
// "rest" for the rest of the state). App.vue makes a new page for each address.
const { state = undefined, area = undefined } = defineProps<{ state?: string; area?: string }>();
const { t } = useI18n();
const { either } = useList();
const heading = useTemplateRef('heading');
const panel = useTemplateRef('panel');
const pane = useTemplateRef('pane');
const list = useTemplateRef('list');

const isArea = state !== undefined && area !== undefined;
// The router opens /search only when there is one. A later search must not change this page.
const from = isArea ? null : searchOrigin.value;
const place = from?.kind === 'place' ? from.name : undefined;
function originOf(): SearchRequest['origin'] {
  if (isArea) return { kind: 'area', state, area };
  if (from?.kind === 'place') return { kind: 'place', placeId: from.placeId };
  return { kind: 'device', lat: from!.lat, lon: from!.lon };
}

const visit = useVisit();
const { result, error, updating, reload } = useSearch(originOf(), visit);
const { data: site, error: siteError, loading: siteLoading, reload: reloadSite } = useSite();
const { data: options, error: optionsError, reload: reloadOptions } = useLoad(api.getFilters);
const offline = useOffline(() => {
  if (error.value && error.value.kind !== 'not-found') void reload();
  if (siteError.value) void reloadSite();
  if (optionsError.value) void reloadOptions();
});

/** For "Try again". The map needs its settings from the site, so ask for those again too (FC-6). */
function retry(): void {
  void reload();
  if (siteError.value) void reloadSite();
}

/** What the page is instead of a list with a map, if anything. */
const instead = computed(() => {
  if (error.value?.kind === 'not-found') {
    return error.value.code === 'place_not_found' ? 'no-place' : 'no-page';
  }
  if (!result.value) return error.value && !updating.value ? 'failure' : null;
  const covered = ['none', 'partly_covered', 'outside_areas'];
  // Also for a case that a later API may send: with stations there is something to show.
  return covered.includes(result.value.coverage.case) || result.value.total > 0
    ? null
    : 'not-covered';
});

/** The area by its name, which the site knows before the first result is there. */
const areaNow = computed(() => {
  if (!isArea) return null;
  const known = site.value?.states.find(({ slug }) => slug === state)?.coveredAreas;
  return result.value?.coverage.area ?? known?.find(({ slug }) => slug === area) ?? null;
});
const title = computed(() => {
  if (instead.value === 'no-page') return t('app.notFound.title');
  if (place !== undefined) return t('results.title.place', { place });
  if (!isArea) return t('results.title.device');
  const coverage = result.value?.coverage;
  if (coverage?.case === 'rest_of_state') {
    return t('results.title.rest', { state: coverage.state?.name ?? '' });
  }
  if (!areaNow.value) return t('app.titles.area');
  const { name, type } = areaNow.value;
  if (coverage?.case === 'area_not_covered') return name;
  return t(type === 'highway' ? 'results.title.highway' : 'results.title.city', { area: name });
});
const finding = computed(() => {
  if (place !== undefined) return t('results.finding.place', { place });
  if (!isArea) return t('results.finding.device');
  if (!areaNow.value) return t('results.finding.area');
  const { name, type } = areaNow.value;
  return t(type === 'highway' ? 'results.finding.highway' : 'results.finding.city', { area: name });
});
// The browser keeps titles in its history, so a searched place is not in one.
usePageTitle(() => (isArea || instead.value === 'no-page' ? title.value : null));

const stations = computed(() => result.value?.stations ?? []);
const coverageMessage = computed(() => {
  const coverage = result.value?.coverage;
  if (coverage?.case === 'partly_covered') {
    return t('results.partlyCovered', { area: coverage.area?.name ?? '' });
  }
  if (coverage?.case !== 'outside_areas') return null;
  return place === undefined ? t('results.outside.device') : t('results.outside.place', { place });
});
/** Why the results on screen are not new (FC-5, FC-12). */
const oldResults = computed(() => {
  if (offline.value || error.value?.kind === 'offline') return t('results.old.offline');
  if (!error.value) return null;
  return error.value.kind === 'limit' ? t('results.old.limit') : t('results.old.failed');
});
const count = computed(() => {
  const found = t('results.stations', stations.value.length);
  const networks = result.value?.networkCount ?? 0;
  if (networks === 0) return found;
  return t('results.found', { stations: found, networks: t('results.networks', networks) });
});
const measured = computed(() => {
  const centre = isArea ? result.value?.centre : null;
  return centre ? t('results.order.from', { point: centre.label }) : t('results.order.here');
});
const placeNotFound = computed(() => {
  const states = site.value?.states.map(({ name }) => name) ?? [];
  return states.length
    ? t('results.placeNotFoundIn', { states: either(states) })
    : t('results.placeNotFound');
});

const mapState = ref<MapState>('waiting');
watch([mapState, siteError], ([now, failed], [before]) => {
  if (failed) visit.noMap = 'no-settings';
  else if (now === 'failed' || now === 'off') visit.noMap = now;
  else if (now === 'ready') visit.noMap = undefined;
  // It is being tried again, out of sight, and tells when that fails too.
  else if (now === 'waiting' && before === 'loading') visit.noMap = undefined;
});
/**
 * After Back the message and its button are there from the start, until the map works. If they came
 * only when the map fails again, they would push the list down after the position has been restored.
 */
const noMap = computed(() => {
  if (mapState.value === 'failed' || mapState.value === 'off') return true;
  if (mapState.value === 'ready') return false;
  return visit.noMap === 'failed' || (visit.noMap !== undefined && !site.value?.map);
});
const noSettings = computed(
  () => siteError.value !== undefined || (visit.noMap === 'no-settings' && !site.value),
);
const point = computed<SearchPoint | null>(() =>
  from?.kind === 'device' ? { lat: from.lat, lon: from.lon } : (result.value?.centre ?? null),
);

useListPosition(
  { pane: () => pane.value, list: () => list.value?.$el as HTMLElement | undefined },
  visit,
  () => updating.value,
);

const wider = computed(() => (isArea ? undefined : radii.find((km) => km > visit.radius)));
// Another radius or filter gives another list, which starts with its first stations.
watch([() => visit.radius, filters], () => (visit.shown = pageSize), { deep: true });

// A button such as "Try again" is gone when it has worked. Tab then goes on from the heading.
const focused = shallowRef<EventTarget | null>(null);
watch(
  [result, error, updating, noSettings],
  () => {
    const last = focused.value;
    const lost = last instanceof HTMLElement && !last.isConnected;
    if (lost && document.activeElement === document.body) {
      heading.value?.focus({ preventScroll: true });
    }
  },
  { flush: 'post' },
);
</script>

<template>
  <div @focusin="focused = $event.target">
    <div
      class="results"
      :class="{ alone: instead, map: visit.view === 'map', empty: !stations.length }"
    >
      <div ref="pane" class="pane">
        <div class="head">
          <h1 ref="heading" tabindex="-1">{{ title }}</h1>
          <RouterLink v-if="!instead" :to="{ name: 'home' }" class="new">{{
            t('results.newSearch')
          }}</RouterLink>
        </div>

        <template v-if="instead === 'no-page'">
          <p>{{ t('results.unknownArea') }}</p>
          <div class="actions">
            <BaseButton main :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
            <BaseButton :to="{ name: 'home' }">{{ t('results.searchPlace') }}</BaseButton>
          </div>
        </template>
        <template v-else-if="instead === 'no-place'">
          <BaseMessage kind="warning" role="alert">
            <p>{{ placeNotFound }}</p>
          </BaseMessage>
          <div class="actions">
            <BaseButton :to="{ name: 'home' }">{{ t('results.anotherPlace') }}</BaseButton>
            <BaseButton :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
          </div>
        </template>
        <LoadFailure
          v-else-if="instead === 'failure' && error"
          :error="error"
          :failed-text="t('results.failed')"
          @retry="retry"
        >
          <BaseButton :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
        </LoadFailure>

        <template v-else>
          <div role="status" class="messages">
            <BaseMessage v-if="result && oldResults" kind="warning">
              <p>{{ oldResults }}</p>
              <BaseButton @click="retry">{{ t('app.tryAgain') }}</BaseButton>
            </BaseMessage>
            <template v-if="!instead">
              <BaseMessage v-if="coverageMessage" kind="warning">
                <p>{{ coverageMessage }}</p>
              </BaseMessage>
              <BaseMessage v-if="noMap">
                <p>
                  {{ siteError && siteLoading ? t('map.loading') : t('map.unavailable.notice') }}
                </p>
                <!-- With old results, "Try again" above does this too. -->
                <BaseButton v-if="noSettings && !oldResults" @click="reloadSite">{{
                  t('app.tryAgain')
                }}</BaseButton>
              </BaseMessage>
            </template>
          </div>
          <NotCovered
            v-if="instead && result"
            :coverage="result.coverage"
            :place="place"
            :site="site"
          />
          <template v-else>
            <SearchControls
              v-model:radius="visit.radius"
              v-model:view="visit.view"
              :options="options"
              :with-radius="!isArea"
              @open="(part, opener) => panel?.open(part, opener)"
            />
            <div role="status">
              <p v-if="stations.length" class="count">{{ updating ? finding : count }}</p>
            </div>
            <template v-if="stations.length">
              <p class="small muted order">{{ measured }}</p>
              <StationList ref="list" v-model:shown="visit.shown" :result="result!" class="list" />
            </template>
            <!-- The map has its own message. In map view the blocks would push it off the screen. -->
            <LoadingBlocks
              v-else-if="updating"
              :label="finding"
              :count="visit.view === 'map' ? 0 : 3"
            />
            <div v-else-if="result">
              <div role="status">
                <h2>{{ t('results.none.title') }}</h2>
                <p>{{ t('results.none.text') }}</p>
              </div>
              <div class="actions">
                <BaseButton v-if="wider" main @click="visit.radius = wider">{{
                  t('results.none.wider', { km: wider })
                }}</BaseButton>
                <BaseButton @click="filters = firstFilters()">{{
                  t('results.clearFilters')
                }}</BaseButton>
              </div>
              <ResultNotes :omitted="result.omitted" />
            </div>
          </template>
        </template>
      </div>
      <!-- Hidden and not removed, so that it stays as the driver left it. -->
      <StationMap
        v-show="!instead"
        class="map-box"
        :settings="siteError ? null : site?.map"
        :stations="stations"
        :point="point"
        @state="mapState = $event"
      />
    </div>
    <!-- In map view on a phone the list is hidden, and its notes go below the map. -->
    <div v-if="!instead && result && stations.length && visit.view === 'map'" class="under">
      <ResultNotes :omitted="result.omitted" />
    </div>
    <FilterPanel
      ref="panel"
      :options="options"
      :error="optionsError"
      :found="updating || error ? undefined : result?.total"
      @retry="reloadOptions"
    />
  </div>
</template>

<style scoped>
.pane {
  min-width: 0;
  padding: var(--s-3) var(--s-4) var(--s-4);
}

.head {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s-3);
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--s-1);
}

h1 {
  flex: 1 1 10rem;
  min-width: 0;
  margin: 0;
  font-size: var(--t-l);
}

/* Focused by the program, never by Tab. */
h1:focus {
  outline: none;
}

.new {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}

.messages :deep(.message) {
  gap: var(--s-2);
  margin-bottom: var(--s-2);
  padding: var(--s-2) var(--s-3);
  font-size: var(--t-s);
}

.count {
  margin: 0;
  font-weight: 700;
}

.alone {
  max-width: var(--w-text);
  margin: 0 auto;
}

@media (max-width: 959px) {
  .results:not(.map) .map-box,
  .results.map:not(.empty) .list,
  .results.map .order {
    display: none;
  }

  /* The header, the controls and the map fill the screen together. */
  .results.map:not(.alone) {
    display: flex;
    flex-direction: column;
    min-height: calc(100vh - 56px);
    min-height: calc(100dvh - 56px);
  }

  .results.map:not(.alone) .pane {
    padding-bottom: var(--s-2);
  }

  .results.map .map-box {
    flex: 1 0 auto;
    height: auto;
  }

  .under {
    padding: var(--s-2) var(--s-4);
  }
}

@media (min-width: 960px) {
  /* The map cannot show less than its region allows, so a wide and low one would cut off stations in
     the north and south. */
  .results:not(.alone) {
    display: grid;
    grid-template-columns: var(--w-list) minmax(0, 1fr);
    align-items: start;
    max-width: calc(var(--w-list) + 140vh);
    margin: 0 auto;
  }

  .pane {
    padding: var(--s-5);
  }

  .map-box {
    position: sticky;
    top: 0;
    height: 100vh;
  }

  .under {
    display: none;
  }
}
</style>
