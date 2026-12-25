<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { StationDetail } from '../../app/api/client.ts';
import { phoneLink, webLink } from './contact.ts';
import CopyRow from './CopyRow.vue';

/** The three forms of AC-64: who to ask, because there is no live status. */
const { network } = defineProps<{ network: StationDetail['network'] }>();
const { t } = useI18n();

const phone = computed(
  () => network?.phone && { shown: network.phone, href: phoneLink(network.phone) },
);
const website = computed(
  () => network?.website && (webLink(network.website) ?? { shown: network.website, href: null }),
);
</script>

<template>
  <p v-if="!network">{{ t('station.live.noNetwork') }}</p>
  <p v-else-if="!phone && !website">
    {{ t('station.live.noContact', { network: network.name }) }}
  </p>
  <template v-else>
    <p>{{ t('station.live.askNetwork') }}</p>
    <!-- A value that is not a phone number or web address stays text. Not draggable, so that the
         text of a link can be selected (AC-113). -->
    <CopyRow v-if="phone" :value="phone.shown" :copy-label="t('station.copy.phone')">
      <component
        :is="phone.href ? 'a' : 'span'"
        :href="phone.href"
        class="contact"
        draggable="false"
        >{{ t('station.live.call', { network: network.name, phone: phone.shown }) }}</component
      >
    </CopyRow>
    <CopyRow v-if="website" :value="website.shown" :copy-label="t('station.copy.website')">
      <a
        v-if="website.href"
        :href="website.href"
        class="contact"
        draggable="false"
        target="_blank"
        rel="noopener noreferrer"
        >{{ t('station.live.website', { network: network.name, address: website.shown }) }}</a
      >
      <span v-else class="contact">{{
        t('station.live.website', { network: network.name, address: website.shown })
      }}</span>
    </CopyRow>
  </template>
</template>

<style scoped>
.contact {
  display: inline-block;
  padding: 10px 0;
  user-select: text;
}
</style>
