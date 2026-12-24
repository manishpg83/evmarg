<script lang="ts">
// The outline icons of the mockups, on a grid of 24 x 24. Always put words beside them.
const icons = {
  close: 'M6 6l12 12M18 6 6 18',
  directions: 'M12 3 20 20l-8-4-8 4z',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 7.5v.5',
  inspected:
    'M7 4h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M9 3h6v3H9zM9 13l2 2 4-4',
  location: 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12M12 2v4M12 18v4M2 12h4M18 12h4',
  'not-covered': 'M8 12h8',
  partly: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 3v18M12 8H4.5M12 13H3.5M12 18H5.5',
  road: 'M8 3 4 21M16 3l4 18M12 4v3M12 11v3M12 18v3',
  sign: 'M12 3v2M12 13v8M8 21h8M4 5h12l4 4-4 4H4z',
  unknown:
    'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.5',
  verified: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12l3 3 5-6',
  warning: 'M12 4 2.5 20h19zM12 10v4M12 17v.5',
};
export type IconName = keyof typeof icons;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle v-if="name === 'not-covered'" cx="12" cy="12" r="9" stroke-dasharray="3 4" />
    <path :d="icons[name]" />
  </svg>
</template>

<style scoped>
.icon {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
