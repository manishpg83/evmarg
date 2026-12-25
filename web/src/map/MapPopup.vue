<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { StationSummary } from '../app/api/client.ts';
import BaseIcon from '../app/components/BaseIcon.vue';
import DirectionsButton from '../app/components/DirectionsButton.vue';
import StationFacts from '../app/components/StationFacts.vue';

// The station of a marker (AC-10, AC-51), or all of a group that no zoom can separate.
defineProps<{ stations: StationSummary[] }>();
defineEmits<{ close: [] }>();
const { t } = useI18n();

const closeButton = useTemplateRef<HTMLButtonElement>('closeButton');
defineExpose({ focus: (): void => closeButton.value?.focus() });
</script>

<template>
  <section class="popup" :aria-label="t('map.popup')" @keydown.esc="$emit('close')">
    <button
      ref="closeButton"
      type="button"
      class="close"
      :aria-label="t('map.close')"
      @click="$emit('close')"
    >
      <BaseIcon name="close" />
    </button>
    <article v-for="station in stations" :key="station.id">
      <h3>{{ station.name }}</h3>
      <StationFacts :station="station" />
      <p>
        <RouterLink
          :to="{ name: 'station', params: { id: station.id } }"
          :aria-label="t('map.detailsOf', { station: station.name })"
          >{{ t('map.details') }}</RouterLink
        >
      </p>
      <DirectionsButton :station="station" />
    </article>
  </section>
</template>

<style scoped>
.popup {
  position: relative;
  flex: 0 1 auto;
  min-height: 0;
  max-height: 70%;
  max-width: 360px;
  margin: 0 var(--s-2);
  overflow: auto;
  padding: var(--s-3);
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  box-shadow: var(--sh-2);
}

/* Stays in reach while a long list scrolls. */
.close {
  position: sticky;
  top: 0;
  float: right;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin: 0 0 var(--s-1) var(--s-2);
  padding: 0;
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  color: var(--c-ink);
  cursor: pointer;
}

.close:hover {
  background: var(--c-link-soft);
}

article + article {
  margin-top: var(--s-3);
  padding-top: var(--s-3);
  border-top: 1px solid var(--c-line);
}

p {
  margin: 0 0 var(--s-2);
}

a {
  display: inline-block;
  padding: 2px 0;
}
</style>
