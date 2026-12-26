<script setup lang="ts">
import { computed, nextTick, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SearchResult } from '../../app/api/client.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import ResultNotes from './ResultNotes.vue';
import StationCard from './StationCard.vue';
import { pageSize } from './visit.ts';

const { result } = defineProps<{ result: SearchResult }>();
/** How many stations are shown */
const shown = defineModel<number>('shown', { required: true });
const { t } = useI18n();
const list = useTemplateRef('list');

const visible = computed(() => result.stations.slice(0, shown.value));
const left = computed(() => result.stations.length - visible.value.length);
/** The notes come after the third station, where they are seen and push no result away. */
const notesAfter = computed(() => Math.min(3, visible.value.length) - 1);

async function showMore(): Promise<void> {
  const next = shown.value;
  shown.value += pageSize;
  await nextTick();
  // The button moves down, or goes away. Go on reading at the first new station.
  list.value?.querySelectorAll<HTMLElement>('h3 a')[next]?.focus();
}
</script>

<template>
  <div>
    <h2 class="visually-hidden">{{ t('results.stationsTitle') }}</h2>
    <ul ref="list" class="list">
      <template v-for="(station, i) in visible" :key="station.id">
        <StationCard :station="station" />
        <li v-if="i === notesAfter"><ResultNotes :omitted="result.omitted" /></li>
      </template>
    </ul>
    <BaseButton v-if="left > 0" class="more" @click="showMore">{{
      t('results.showMore', { left })
    }}</BaseButton>
  </div>
</template>

<style scoped>
.list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.more {
  width: 100%;
  margin-top: var(--s-3);
}
</style>
