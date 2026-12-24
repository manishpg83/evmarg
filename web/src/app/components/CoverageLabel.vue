<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AreaStatus } from '../api/client.ts';
import { useFormat } from '../format.ts';
import BaseIcon, { type IconName } from './BaseIcon.vue';

/** "verified-on" is the date from the API. With it the label reads "Verified on 15 December 2026". */
const { status, verifiedOn = null } = defineProps<{
  status: AreaStatus;
  verifiedOn?: string | null;
}>();
const { t } = useI18n();
const { date } = useFormat();

// The API may get new statuses. One we do not know must not promise anything, so it gets the most
// careful label: "Not yet covered".
const icon = computed((): IconName => {
  if (status === 'verified') return 'verified';
  return status === 'partly_covered' ? 'partly' : 'not-covered';
});
const label = computed(() => {
  if (status === 'partly_covered') return t('app.coverage.partlyCovered');
  if (status !== 'verified') return t('app.coverage.notCovered');
  return verifiedOn
    ? t('app.coverage.verifiedOn', { date: date(verifiedOn) })
    : t('app.coverage.verified');
});
</script>

<template>
  <span class="coverage" :class="{ partly: status === 'partly_covered' }">
    <BaseIcon :name="icon" />
    <span>{{ label }}</span>
  </span>
</template>

<style scoped>
.coverage {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-weight: 600;
}

.partly {
  color: var(--c-warn);
}
</style>
