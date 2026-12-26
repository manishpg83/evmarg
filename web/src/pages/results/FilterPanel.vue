<script lang="ts">
/** The part of the panel to start at. */
export type FilterPart = 'network' | 'connector' | 'all';
</script>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ApiError, Filters } from '../../app/api/client.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import { useStationText } from '../../app/station-text.ts';
import { filters, firstFilters } from './search.ts';

/** Every filter. The results behind it follow each change (AC-13 to AC-17, AC-48, AC-53). */
const {
  options = undefined,
  error = undefined,
  found = undefined,
} = defineProps<{
  /** The networks and connectors to choose from. Undefined while they load, or with "error" */
  options?: Filters;
  error?: ApiError;
  /** How many stations match. Undefined while that is not known */
  found?: number;
}>();
defineEmits<{ retry: [] }>();
const { t } = useI18n();
const { network } = useStationText();
const dialog = useTemplateRef('dialog');
let openedBy: HTMLElement | undefined;

const powers = [null, 7, 22, 50, 100] as const;
const networks = computed(() => [
  ...(options?.networks ?? []),
  ...(options?.hasUnknownNetwork ? [{ slug: 'unknown', name: network(null) }] : []),
]);
const show = computed(() =>
  found === undefined ? t('results.filters.showAny') : t('results.filters.show', found),
);

function open(part: FilterPart, opener: HTMLElement): void {
  openedBy = opener;
  dialog.value?.showModal();
  if (part === 'all') return;
  const group = dialog.value?.querySelector(`[data-part="${part}"]`);
  group?.scrollIntoView();
  group?.querySelector('input')?.focus({ preventScroll: true });
}
const close = (): void => dialog.value?.close();
defineExpose({ open });
</script>

<template>
  <!-- Safari does not focus a button that is pressed, so the browser cannot always go back to it. -->
  <dialog ref="dialog" aria-labelledby="filters-title" @close="openedBy?.focus()">
    <div class="head">
      <h2 id="filters-title">{{ t('results.filters.title') }}</h2>
      <BaseButton :aria-label="t('results.filters.close')" @click="close">{{
        t('results.filters.closeShort')
      }}</BaseButton>
    </div>
    <div class="body">
      <div v-if="!options" class="part">
        <LoadFailure
          v-if="error"
          :error="error"
          :failed-text="t('results.filters.failed')"
          @retry="$emit('retry')"
        />
        <p v-else role="status">{{ t('results.filters.loading') }}</p>
      </div>
      <template v-else>
        <fieldset class="part" data-part="network">
          <legend>{{ t('results.controls.network') }}</legend>
          <p class="small muted">{{ t('results.filters.networkHelp') }}</p>
          <label v-for="{ slug, name } in networks" :key="slug" class="option">
            <input v-model="filters.networks" type="checkbox" :value="slug" />
            <span>{{ name }}</span>
          </label>
        </fieldset>
        <fieldset class="part" data-part="connector">
          <legend>{{ t('results.controls.connector') }}</legend>
          <p class="small muted">{{ t('results.filters.connectorHelp') }}</p>
          <label
            v-for="{ code, label, vehicleGroup } in options.connectorTypes"
            :key="code"
            class="option"
          >
            <input v-model="filters.connectorTypes" type="checkbox" :value="code" />
            <span>{{
              vehicleGroup === 'light'
                ? t('results.filters.lightConnector', { connector: label })
                : label
            }}</span>
          </label>
        </fieldset>
      </template>
      <fieldset class="part" data-part="power">
        <legend>{{ t('results.filters.power') }}</legend>
        <p class="small muted">{{ t('results.filters.powerHelp') }}</p>
        <label v-for="kw in powers" :key="String(kw)" class="option">
          <input v-model="filters.minPowerKw" type="radio" name="power" :value="kw" />
          <span>{{
            kw === null ? t('results.filters.anyPower') : t('results.filters.powerFrom', { kw })
          }}</span>
        </label>
      </fieldset>
      <fieldset class="part" data-part="more">
        <legend>{{ t('results.filters.more') }}</legend>
        <label class="option">
          <input v-model="filters.hideOutOfService" type="checkbox" />
          <span>{{ t('results.filters.hideOutOfService') }}</span>
        </label>
        <label v-if="options?.hasLightVehicleOnlyStations" class="option">
          <input v-model="filters.includeLightVehicle" type="checkbox" />
          <span>{{ t('results.filters.includeLightVehicle') }}</span>
        </label>
      </fieldset>
    </div>
    <div class="foot">
      <BaseButton @click="filters = firstFilters()">{{ t('results.clearFilters') }}</BaseButton>
      <BaseButton main @click="close">{{ show }}</BaseButton>
    </div>
    <!-- The page behind the panel is silent for screen readers. -->
    <p class="visually-hidden" role="status">
      {{ found === undefined ? '' : t('results.stations', found) }}
    </p>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(480px, calc(100vw - 16px));
  max-width: none;
  max-height: calc(100vh - 16px);
  max-height: calc(100dvh - 16px);
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  box-shadow: var(--sh-2);
}

dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog::backdrop {
  background: rgb(27 36 41 / 0.55);
}

.head,
.foot {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: var(--s-2);
  align-items: center;
  justify-content: space-between;
  padding: var(--s-2) var(--s-4);
}

.head {
  border-bottom: 1px solid var(--c-line);
}

.head h2 {
  margin: 0;
}

.foot {
  border-top: 1px solid var(--c-line);
}

.foot .button {
  flex: 1 1 8.75rem;
}

/* Only this part scrolls, so nothing lies over the choice that has the focus. */
.body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.part {
  min-width: 0;
  margin: 0;
  padding: var(--s-3) var(--s-4);
  border: 0;
  border-bottom: 1px solid var(--c-line);
}

legend {
  float: left;
  width: 100%;
  padding: 0;
  font-weight: 700;
}

legend + * {
  clear: both;
}

.option {
  display: flex;
  gap: var(--s-3);
  align-items: center;
  min-height: 44px;
  cursor: pointer;
}

.option span {
  min-width: 0;
}

input {
  flex: none;
  width: 22px;
  height: 22px;
  margin: 0;
  accent-color: var(--c-link);
}
</style>
