<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Filters } from '../../app/api/client.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import { useStationText } from '../../app/station-text.ts';
import type { FilterPart } from './FilterPanel.vue';
import { changedFilters, filters } from './search.ts';
import { radii, type Radius, type Visit } from './visit.ts';

/** Radius, the two filters used most, List or Map, and the way to all filters. */
const { options = undefined, withRadius } = defineProps<{
  options?: Filters;
  /** False for an area, where no radius applies (AC-95) */
  withRadius: boolean;
}>();
const radius = defineModel<Radius>('radius', { required: true });
const view = defineModel<Visit['view']>('view', { required: true });
const emit = defineEmits<{ open: [part: FilterPart, opener: HTMLElement] }>();
const { t } = useI18n();
const { network } = useStationText();

const open = (part: FilterPart, event: MouseEvent): void =>
  emit('open', part, event.currentTarget as HTMLElement);

/** The one that is chosen by its name, or how many are. */
function chosen(values: string[], none: string, nameOf: (value: string) => string | undefined) {
  if (values.length === 0) return none;
  const name = values.length === 1 ? nameOf(values[0]!) : undefined;
  return name ?? t('results.controls.chosen', { count: values.length });
}
const networkNow = computed(() =>
  chosen(filters.value.networks, t('results.controls.allNetworks'), (value) =>
    value === 'unknown'
      ? network(null)
      : options?.networks.find(({ slug }) => slug === value)?.name,
  ),
);
const connectorNow = computed(() =>
  chosen(
    filters.value.connectorTypes,
    t('results.controls.anyConnector'),
    (value) => options?.connectorTypes.find(({ code }) => code === value)?.label,
  ),
);
</script>

<template>
  <div>
    <div class="row">
      <label v-if="withRadius" class="pick radius">
        <span class="name">{{ t('results.controls.radius') }}</span>
        <select v-model="radius" data-radius>
          <option v-for="km in radii" :key="km" :value="km">
            {{ t('results.controls.km', { km }) }}
          </option>
        </select>
      </label>
      <button
        type="button"
        class="pick"
        :class="{ on: filters.networks.length }"
        aria-haspopup="dialog"
        @click="open('network', $event)"
      >
        <span class="name">{{ t('results.controls.network') }}</span>
        {{ networkNow }}
      </button>
      <button
        type="button"
        class="pick"
        :class="{ on: filters.connectorTypes.length }"
        aria-haspopup="dialog"
        @click="open('connector', $event)"
      >
        <span class="name">{{ t('results.controls.connector') }}</span>
        {{ connectorNow }}
      </button>
    </div>
    <div class="row">
      <div class="view" role="group" :aria-label="t('results.controls.view')">
        <BaseButton :aria-pressed="view === 'list'" @click="view = 'list'">{{
          t('results.controls.list')
        }}</BaseButton>
        <BaseButton :aria-pressed="view === 'map'" @click="view = 'map'">{{
          t('results.controls.map')
        }}</BaseButton>
      </div>
      <BaseButton
        class="all"
        :class="{ on: changedFilters }"
        aria-haspopup="dialog"
        @click="open('all', $event)"
        >{{
          changedFilters
            ? t('results.controls.allFiltersChanged', { count: changedFilters })
            : t('results.controls.allFilters')
        }}</BaseButton
      >
    </div>
  </div>
</template>

<style scoped>
/* The widths are in rem, so that the controls go below each other when the text is very large. */
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-2);
  margin-bottom: var(--s-2);
}

.pick {
  position: relative;
  flex: 1 1 5.75rem;
  min-width: 0;
  min-height: var(--tap);
  padding: var(--s-1) var(--s-2);
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  font: 700 var(--t-s) / 1.3 var(--font);
  text-align: left;
  cursor: pointer;
}

.pick:hover {
  background: var(--c-link-soft);
}

.name {
  display: block;
  font-weight: 400;
}

.pick:lang(hi),
select:lang(hi) {
  line-height: 1.5;
}

.radius {
  padding: 0;
}

.radius .name {
  position: absolute;
  left: var(--s-2);
  top: var(--s-1);
  pointer-events: none;
}

.radius::after {
  content: '';
  position: absolute;
  right: 10px;
  bottom: 14px;
  width: 8px;
  height: 8px;
  border: solid;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
  pointer-events: none;
}

select {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 44px;
  padding: 1.4em 20px var(--s-1) var(--s-2);
  border: 0;
  border-radius: var(--r-s);
  appearance: none;
  background: none;
  color: inherit;
  font: 700 var(--t-m) / 1.2 var(--font);
  cursor: pointer;
}

.view {
  display: grid;
  flex: 3 1 11rem;
  grid-template-columns: 1fr 1fr;
}

.view .button {
  min-width: 0;
  padding: var(--s-1) var(--s-2);
}

.view .button:first-child {
  border-radius: var(--r-m) 0 0 var(--r-m);
}

.view .button:last-child {
  border-left: 0;
  border-radius: 0 var(--r-m) var(--r-m) 0;
}

.view [aria-pressed='true'] {
  background: var(--c-ink);
  color: var(--c-surface);
}

.view [aria-pressed='true']::before {
  content: '\2713';
  /* Not read out: aria-pressed says it. */
  content: '\2713' / '';
}

.all {
  flex: 2 1 7rem;
  min-width: 0;
  padding: var(--s-1) var(--s-2);
  font-size: var(--t-s);
}

.on {
  border-color: var(--c-link);
  background: var(--c-link-soft);
  color: var(--c-link);
}

/* The list and the map are side by side (AC-69). */
@media (min-width: 960px) {
  .view {
    display: none;
  }
}
</style>
