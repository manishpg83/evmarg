<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { recordEvent } from '../api/client.ts';
import BaseButton from './BaseButton.vue';
import BaseIcon from './BaseIcon.vue';

/** Opens Google Maps with the station as the destination (AC-27), and counts the press (AC-36). */
const { station } = defineProps<{
  station: { name: string; lat: number; lon: number };
  /** Lime. For the station page only */
  main?: boolean;
}>();
const { t } = useI18n();
const href = computed(
  () =>
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${station.lat},${station.lon}`)}`,
);
</script>

<template>
  <BaseButton
    :href="href"
    :main="main"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="t('app.station.directionsTo', { station: station.name })"
    @click="recordEvent('directions_pressed')"
  >
    <BaseIcon name="directions" />
    {{ t('app.station.directions') }}
  </BaseButton>
</template>
