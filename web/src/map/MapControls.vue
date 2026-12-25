<script setup lang="ts">
import { useI18n } from 'vue-i18n';

// Moving and zooming without dragging (WCAG 2.5.7).
defineEmits<{
  /** In zoom levels */
  zoom: [levels: number];
  /** -1, 0 or 1 each */
  pan: [right: number, down: number];
}>();
const { t } = useI18n();

const arrows = [
  { key: 'left', path: 'M15 5l-7 7 7 7', right: -1, down: 0 },
  { key: 'up', path: 'M5 15l7-7 7 7', right: 0, down: -1 },
  { key: 'down', path: 'M5 9l7 7 7-7', right: 0, down: 1 },
  { key: 'right', path: 'M9 5l7 7-7 7', right: 1, down: 0 },
];
const zooms = [
  { key: 'out', path: 'M5 12h14', levels: -1 },
  { key: 'in', path: 'M5 12h14M12 5v14', levels: 1 },
];
</script>

<template>
  <div class="map-controls">
    <div class="set" role="group" :aria-label="t('map.move.label')">
      <button
        v-for="{ key, path, right, down } in arrows"
        :key="key"
        type="button"
        :aria-label="t(`map.move.${key}`)"
        :title="t(`map.move.${key}`)"
        @click="$emit('pan', right, down)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="path" /></svg>
      </button>
    </div>
    <div class="set" role="group" :aria-label="t('map.zoom.label')">
      <button
        v-for="{ key, path, levels } in zooms"
        :key="key"
        type="button"
        :aria-label="t(`map.zoom.${key}`)"
        :title="t(`map.zoom.${key}`)"
        @click="$emit('zoom', levels)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="path" /></svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Only the buttons can be pressed. The map between them moves as usual. */
.map-controls {
  display: flex;
  justify-content: space-between;
  pointer-events: none;
}

.set {
  display: flex;
  border: 2px solid var(--c-ink);
  border-radius: var(--r-m);
  background: var(--c-surface);
  box-shadow: var(--sh-1);
  pointer-events: auto;
}

button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--c-ink);
  cursor: pointer;
}

button + button {
  border-left: 1px solid var(--c-line);
}

button:hover {
  background: var(--c-link-soft);
}

svg {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
