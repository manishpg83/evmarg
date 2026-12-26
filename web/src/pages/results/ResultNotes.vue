<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { SearchResult } from '../../app/api/client.ts';

/** What the results leave out: by the filters (AC-17, AC-47), and because we do not hold it (AC-55). */
const { omitted } = defineProps<{ omitted: SearchResult['omitted'] }>();
const { t } = useI18n();
</script>

<template>
  <div class="notes">
    <p v-if="omitted.lightVehicleOnly">
      {{ t('results.leftOut.lightVehicleOnly', omitted.lightVehicleOnly) }}
    </p>
    <p v-if="omitted.outOfService">
      {{ t('results.leftOut.outOfService', omitted.outOfService) }}
    </p>
    <p v-if="omitted.unknownPower">
      {{ t('results.leftOut.unknownPower', omitted.unknownPower) }}
    </p>
    <p>
      {{ t('results.notEvery') }}
      <RouterLink :to="{ name: 'networks' }">{{ t('app.links.networks') }}</RouterLink>
    </p>
  </div>
</template>

<style scoped>
.notes {
  padding: var(--s-1) 0;
  font-size: var(--t-s);
}

p {
  margin: 0 0 var(--s-1);
}
</style>
