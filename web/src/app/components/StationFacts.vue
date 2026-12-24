<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { StationSummary } from '../api/client.ts';
import { useStationText } from '../station-text.ts';
import BaseIcon from './BaseIcon.vue';

// What the list card and the map pop-up both say about a station, below its name and above
// Directions: network, connectors, power, status, road and warnings (AC-5, 23, 24, 49, 51, 106, 111).
const { station } = defineProps<{ station: StationSummary }>();
const { t } = useI18n();
const { network, highestPower, road, vehicleWarning } = useStationText();

const connectors = computed(() => station.connectorTypes.map(({ label }) => label).join(', '));
const warning = computed(() => vehicleWarning(station.vehicleFit));
</script>

<template>
  <div class="facts">
    <p>
      <i18n-t v-if="station.network" keypath="app.station.network" tag="span" scope="global">
        <template #network>
          <b>{{ station.network.name }}</b>
        </template>
      </i18n-t>
      <b v-else>{{ network(null) }}</b>
    </p>
    <p>
      {{
        t('app.station.connectorsAndPower', { connectors, power: highestPower(station.maxPowerKw) })
      }}
    </p>
    <p v-if="station.status === 'operational'" class="line">
      <BaseIcon name="inspected" /><span>{{ t('app.station.operational') }}</span>
    </p>
    <p v-else-if="station.status === 'out_of_service'" class="line bad">
      <BaseIcon name="close" />
      <i18n-t keypath="app.station.outOfService" tag="span" scope="global">
        <template #status>
          <b>{{ t('app.station.outOfServiceStatus') }}</b>
        </template>
      </i18n-t>
    </p>
    <p v-else class="line">
      <BaseIcon name="unknown" /><span>{{ t('app.station.statusUnknown') }}</span>
    </p>
    <p v-if="station.road" class="line">
      <BaseIcon name="road" /><b>{{ road(station.road) }}</b>
    </p>
    <p v-if="warning" class="line warn">
      <BaseIcon name="warning" /><span>{{ warning }}</span>
    </p>
    <p v-if="station.uncheckedSource" class="line warn">
      <BaseIcon name="warning" />
      <span>{{ t('app.station.notChecked', { source: station.uncheckedSource.name }) }}</span>
    </p>
    <p v-if="station.confirmation.on === null" class="line warn">
      <BaseIcon name="warning" /><span>{{ t('app.station.dateNotKnown') }}</span>
    </p>
    <p v-if="station.outOfDate" class="line warn">
      <BaseIcon name="warning" /><span>{{ t('app.station.outOfDate') }}</span>
    </p>
  </div>
</template>

<style scoped>
p {
  margin: 0 0 var(--s-1);
}

.line {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  font-size: var(--t-s);
}

.line .icon {
  width: 18px;
  height: 18px;
  margin-top: 1px;
}

.warn {
  color: var(--c-warn);
}

.bad {
  color: var(--c-bad);
}
</style>
