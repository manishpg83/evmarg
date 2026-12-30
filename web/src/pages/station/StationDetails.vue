<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { StationDetail } from '../../app/api/client.ts';
import BaseIcon, { type IconName } from '../../app/components/BaseIcon.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import ContactEmail from '../../app/components/ContactEmail.vue';
import DirectionsButton from '../../app/components/DirectionsButton.vue';
import { useFormat } from '../../app/format.ts';
import { useStationText } from '../../app/station-text.ts';
import { webLink } from './contact.ts';
import CopyRow from './CopyRow.vue';
import NetworkContact from './NetworkContact.vue';

// Everything we hold about one station, in the order of mockups/station.html.
const { station } = defineProps<{ station: StationDetail }>();
const { t } = useI18n();
const { date } = useFormat();
const text = useStationText();

const vehicleWarning = computed(() => text.vehicleWarning(station.vehicleFit));
/** Without a date nobody can say that it is recent (AC-24). */
const old = computed(() => station.outOfDate || station.confirmation.on === null);
const confirmation = computed(() =>
  text.confirmation({
    ...station.confirmation,
    // An unchecked record never reads as checked, whatever else came with it (AC-111).
    kind: station.uncheckedSource ? 'source' : station.confirmation.kind,
  }),
);

/** A status we do not know is shown as "Unknown", never as working. */
const status = computed((): { icon: IconName; label: string } => {
  if (station.status === 'operational') {
    return { icon: 'inspected', label: t('station.status.operational') };
  }
  return station.status === 'out_of_service'
    ? { icon: 'close', label: t('station.status.outOfService') }
    : { icon: 'unknown', label: t('station.status.unknown') };
});

const access = computed(() => {
  if (station.access === null) return null;
  if (station.access === 'open') return t('station.more.open');
  if (station.access === 'customers_only') return t('station.more.customersOnly');
  if (station.access === 'paid_entry') return t('station.more.paidEntry');
  // Something is recorded, but this version has no words for it. It may be a restriction.
  return t('app.station.notKnown');
});

/** Decimal degrees with a point in every language, so that a map app can read what is copied. */
const degrees = new Intl.NumberFormat('en', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 6,
});
const coordinates = computed(
  () => `${degrees.format(station.lat)}, ${degrees.format(station.lon)}`,
);

const sources = computed(() =>
  station.sources.map((source) => {
    const { kind } = station.confirmation;
    if (source.isOwnList && !station.uncheckedSource) {
      if (kind === 'in_person') return { label: t('station.source.ownCheck'), own: true };
      if (kind === 'operator') return { label: t('station.source.fromOperator'), own: true };
    }
    return {
      label: source.updatedOn
        ? t('station.source.updated', { source: source.name, date: date(source.updatedOn) })
        : t('station.source.updateNotKnown', { source: source.name }),
      own: source.isOwnList,
      licence: source.licenceName,
      licenceHref: source.licenceUrl ? webLink(source.licenceUrl)?.href : undefined,
    };
  }),
);

const reportSubject = computed(() =>
  t('station.report.subject', { station: station.name, id: station.id }),
);
</script>

<template>
  <h1>{{ station.name }}</h1>
  <p class="network">
    <i18n-t v-if="station.network" keypath="app.station.network" tag="span" scope="global">
      <template #network>
        <b>{{ station.network.name }}</b>
      </template>
    </i18n-t>
    <b v-else>{{ text.network(null) }}</b>
  </p>

  <BaseMessage v-if="station.status === 'out_of_service'" kind="error" icon="close" :role="null">
    <i18n-t
      :keypath="station.confirmation.on ? 'station.outOfServiceOn' : 'station.outOfService'"
      tag="p"
      scope="global"
    >
      <template #status>
        <b>{{ t('app.station.outOfServiceStatus') }}</b>
      </template>
      <template v-if="station.confirmation.on" #date>{{ date(station.confirmation.on) }}</template>
    </i18n-t>
  </BaseMessage>
  <BaseMessage v-if="vehicleWarning" kind="warning">
    <p>{{ vehicleWarning }}</p>
  </BaseMessage>
  <BaseMessage v-if="station.road" icon="road">
    <i18n-t keypath="station.reachedFrom" tag="p" scope="global">
      <template #road>
        <b>{{ text.road(station.road) }}</b>
      </template>
    </i18n-t>
  </BaseMessage>
  <BaseMessage v-if="station.uncheckedSource" kind="warning">
    <p>{{ t('app.station.notChecked', { source: station.uncheckedSource.name }) }}</p>
  </BaseMessage>
  <BaseMessage v-if="old" kind="warning">
    <p>{{ t('app.station.outOfDate') }}</p>
  </BaseMessage>

  <DirectionsButton :station="station" main class="go" />

  <section v-if="station.findingNote" class="box">
    <h2 class="line"><BaseIcon name="sign" />{{ t('station.finding') }}</h2>
    <!-- Written in English and not translated (BR-23). -->
    <p lang="en">{{ station.findingNote }}</p>
  </section>

  <div class="columns">
    <div>
      <section class="box connectors">
        <h2 id="station-connectors">{{ t('station.connectors.title') }}</h2>
        <!-- The roles keep it a table for screen readers when the styles below change "display". -->
        <table role="table" aria-labelledby="station-connectors">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">{{ t('station.connectors.type') }}</th>
              <th role="columnheader" scope="col">{{ t('station.connectors.power') }}</th>
              <th role="columnheader" scope="col">{{ t('station.connectors.quantity') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <!-- The same type can be there twice, with different powers. -->
            <tr v-for="(connector, index) in station.connectors" :key="index" role="row">
              <th role="rowheader" scope="row">{{ connector.label }}</th>
              <td role="cell">{{ text.power(connector.powerKw) }}</td>
              <td role="cell">{{ connector.quantity ?? t('app.station.notKnown') }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="box">
        <h2>{{ t('station.status.title') }}</h2>
        <p class="line status" :class="{ bad: station.status === 'out_of_service' }">
          <BaseIcon :name="status.icon" /><span>{{ status.label }}</span>
        </p>
        <p>{{ confirmation }}</p>
        <NetworkContact :network="station.network" />
      </section>
    </div>

    <div>
      <section class="box">
        <h2>{{ t('station.location.title') }}</h2>
        <dl>
          <dt>{{ t('station.location.address') }}</dt>
          <dd>
            <CopyRow
              v-if="station.address"
              :value="station.address"
              :copy-label="t('station.copy.address')"
              >{{ station.address }}</CopyRow
            >
            <template v-else>{{ t('app.station.notKnown') }}</template>
          </dd>
          <dt>{{ t('station.location.coordinates') }}</dt>
          <dd>
            <CopyRow :value="coordinates" :copy-label="t('station.copy.coordinates')">{{
              coordinates
            }}</CopyRow>
          </dd>
        </dl>
      </section>

      <section class="box">
        <h2>{{ t('station.more.title') }}</h2>
        <dl>
          <template v-if="access">
            <dt>{{ t('station.more.access') }}</dt>
            <dd>{{ access }}</dd>
          </template>
          <template v-if="station.openingHours">
            <dt>{{ t('station.more.openingHours') }}</dt>
            <dd>{{ station.openingHours }}</dd>
          </template>
          <template v-if="station.price">
            <dt>{{ t('station.more.price') }}</dt>
            <dd>
              {{
                t('station.more.priceSeen', {
                  price: station.price.text,
                  date: date(station.price.seenOn),
                })
              }}
            </dd>
          </template>
          <template v-if="station.operator">
            <dt>{{ t('station.more.operator') }}</dt>
            <dd>{{ station.operator }}</dd>
          </template>
          <dt>{{ t('station.source.title') }}</dt>
          <dd v-for="(source, index) in sources" :key="index">
            {{ source.label }}
            <RouterLink v-if="source.own" :to="{ name: 'about' }" class="after">{{
              t('station.source.howWeCheck')
            }}</RouterLink>
            <a
              v-else-if="source.licenceHref"
              :href="source.licenceHref"
              class="after"
              target="_blank"
              rel="noopener noreferrer"
              >{{
                t('station.source.licence', { licence: source.licence ?? source.licenceHref })
              }}</a
            >
            <span v-else-if="source.licence" class="after">{{
              t('station.source.licence', { licence: source.licence })
            }}</span>
          </dd>
        </dl>
      </section>
    </div>
  </div>

  <i18n-t keypath="station.report.text" tag="p" scope="global">
    <template #email><ContactEmail :subject="reportSubject" /></template>
  </i18n-t>
</template>

<style scoped>
.network {
  margin-bottom: var(--s-3);
  font-size: var(--t-l);
}

/* Two classes, to win over BaseButton whatever is loaded first. */
.button.go {
  width: 100%;
  min-height: 56px;
  margin: var(--s-1) 0 var(--s-3);
  font-size: var(--t-l);
}

.box {
  margin: 0 0 var(--s-3);
  padding: var(--s-4);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
}

.box > :last-child {
  margin-bottom: 0;
}

.line {
  display: flex;
  gap: var(--s-2);
  align-items: center;
}

.status {
  font-weight: 700;
}

.bad {
  color: var(--c-bad);
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: var(--s-2) var(--s-2) var(--s-2) 0;
  border-top: 1px solid var(--c-line);
  text-align: left;
  vertical-align: top;
}

/* A long name wraps instead of making the page wider than the screen. The width keeps "CHAdeMO", the
   longest word in our names, whole. */
tbody th {
  min-width: 5em;
  overflow-wrap: anywhere;
}

tr > :last-child {
  padding-right: 0;
}

thead th {
  border: 0;
  color: var(--c-muted);
  font-size: var(--t-s);
}

.connectors {
  container-type: inline-size;
}

/* With large text on a phone three columns do not fit. The name then has a line of its own. */
@container (max-width: 17rem) {
  table,
  thead,
  tbody {
    display: block;
  }

  tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border-top: 1px solid var(--c-line);
  }

  thead tr {
    border: 0;
  }

  th,
  td {
    border: 0;
    overflow-wrap: anywhere;
  }

  tr > :first-child {
    grid-column: 1 / -1;
    padding: var(--s-2) 0 0;
  }
}

dl {
  margin: 0;
}

dt {
  color: var(--c-muted);
  font-size: var(--t-s);
}

dd {
  margin: 0 0 var(--s-3);
  overflow-wrap: anywhere;
}

dd:last-child {
  margin-bottom: 0;
}

.after {
  display: inline-block;
}

@media (min-width: 960px) {
  .button.go {
    width: auto;
    min-width: 320px;
  }

  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--s-4);
    align-items: start;
  }
}
</style>
