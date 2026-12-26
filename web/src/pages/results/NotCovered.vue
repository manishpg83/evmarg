<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SearchResult, Site } from '../../app/api/client.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import { useList } from '../home/list.ts';

// In place of the results when we do not cover the point or area (AC-97, AC-102 to AC-104).
const {
  coverage,
  place = undefined,
  site = undefined,
} = defineProps<{
  coverage: SearchResult['coverage'];
  /** The place the driver chose. Not given for their own position (AC-119) */
  place?: string;
  /** Undefined while it loads, and when it could not be loaded */
  site?: Site;
}>();
const { t } = useI18n();
const { all } = useList();

const state = computed(() => coverage.state?.name ?? '');
const states = computed(() => site?.states ?? []);
const isArea = computed(
  () => coverage.case === 'area_not_covered' || coverage.case === 'rest_of_state',
);
const message = computed(() => {
  if (coverage.case === 'area_not_covered') {
    return t('results.notCovered.named', { name: coverage.area?.name ?? '' });
  }
  if (coverage.case === 'rest_of_state')
    return t('results.notCovered.rest', { state: state.value });
  if (coverage.case === 'state_part_not_covered') {
    return place === undefined
      ? t('results.notCovered.here', { state: state.value })
      : t('results.notCovered.named', { name: place });
  }
  if (states.value.length === 0) return t('results.notCovered.state');
  const parts = states.value.map(({ name }) => t('results.notCovered.part', { state: name }));
  return t('results.notCovered.stateWithParts', { parts: all(parts) });
});
const areas = computed(
  () => states.value.find(({ slug }) => slug === coverage.state?.slug)?.coveredAreas ?? [],
);
/** The state with the covered areas, or all states when it could be more than one (AC-104). */
const covered = computed(() => {
  const only = states.value.length === 1 ? states.value[0] : undefined;
  const { slug } = coverage.state ?? only ?? {};
  return slug === undefined ? { name: 'states' } : { name: 'state', params: { state: slug } };
});
</script>

<template>
  <div>
    <div role="status">
      <BaseMessage
        ><p>{{ message }}</p></BaseMessage
      >
    </div>
    <template v-if="isArea && areas.length">
      <h2>{{ t('results.notCovered.areas', { state }) }}</h2>
      <div class="actions">
        <BaseButton
          v-for="area in areas"
          :key="area.slug"
          :to="{ name: 'area', params: { state: coverage.state!.slug, area: area.slug } }"
          >{{
            area.status === 'verified'
              ? area.name
              : t('results.notCovered.partlyArea', { area: area.name })
          }}</BaseButton
        >
      </div>
    </template>
    <div v-else class="actions">
      <BaseButton :to="covered">{{ t('results.notCovered.see') }}</BaseButton>
      <BaseButton :to="{ name: 'home' }">{{ t('results.anotherPlace') }}</BaseButton>
    </div>
  </div>
</template>
