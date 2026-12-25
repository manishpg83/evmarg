<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useSite } from '../../app/api/site.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import BrowseRow from './BrowseRow.vue';

const { t } = useI18n();
const { data: site, error, loading, reload } = useSite();
</script>

<template>
  <div class="wrap">
    <h1>{{ t('app.titles.states') }}</h1>
    <template v-if="site">
      <ul v-if="site.states.length" class="rows">
        <BrowseRow
          v-for="{ slug, name } in site.states"
          :key="slug"
          :to="{ name: 'state', params: { state: slug } }"
          :name="name"
        >
          <span class="muted">{{ t('browse.partsCovered') }}</span>
        </BrowseRow>
      </ul>
      <p>{{ t('browse.others') }}</p>
    </template>
    <LoadingBlocks v-else-if="loading" :label="t('browse.loading')" />
    <LoadFailure v-else-if="error" :error="error" :failed-text="t('browse.failed')" @retry="reload">
      <BaseButton :to="{ name: 'home' }">{{ t('browse.searchPlace') }}</BaseButton>
    </LoadFailure>
  </div>
</template>

<style scoped>
.rows {
  margin: 0 0 var(--s-4);
  padding: 0;
}
</style>
