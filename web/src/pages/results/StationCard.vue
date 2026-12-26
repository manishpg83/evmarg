<script setup lang="ts">
import { RouterLink } from 'vue-router';
import type { StationSummary } from '../../app/api/client.ts';
import DirectionsButton from '../../app/components/DirectionsButton.vue';
import StationFacts from '../../app/components/StationFacts.vue';
import { useFormat } from '../../app/format.ts';

/** One station in the list (AC-5). */
const { station } = defineProps<{ station: StationSummary }>();
const { distance } = useFormat();
</script>

<template>
  <li class="card">
    <!-- A milestone. Its cap is neutral: a lime one could be taken for "free now" (design.md, 4.9). -->
    <i18n-t keypath="results.distance" tag="p" scope="global" class="stone">
      <template #km>
        <span class="km">{{ distance(station.distanceKm) }}</span>
      </template>
    </i18n-t>
    <div class="about">
      <h3>
        <RouterLink :to="{ name: 'station', params: { id: station.id } }">{{
          station.name
        }}</RouterLink>
      </h3>
      <StationFacts :station="station" />
      <DirectionsButton :station="station" class="directions" />
    </div>
  </li>
</template>

<style scoped>
/* With very large text the distance goes above the rest. */
.card {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s-3);
  align-items: flex-start;
  padding: var(--s-3);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
}

.stone {
  flex: 0 0 4.5rem;
  margin: 0;
  padding-bottom: var(--s-2);
  overflow: hidden;
  border: 2px solid var(--c-ink);
  border-radius: var(--r-stone);
  font-size: var(--t-s);
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
}

.stone::before {
  content: '';
  display: block;
  height: 14px;
  margin-bottom: var(--s-2);
  background: var(--c-ink);
}

.km {
  display: block;
  font-size: var(--t-l);
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  line-height: 1.15;
}

.about {
  flex: 1 1 10.5rem;
  min-width: 0;
}

h3 a {
  display: inline-block;
  max-width: 100%;
  padding: 2px 0;
  font-size: 1.0625rem;
}

.directions {
  width: 100%;
  margin-top: var(--s-2);
}
</style>
