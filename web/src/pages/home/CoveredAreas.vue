<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { useSite } from '../../app/api/site.ts';
import CoverageLabel from '../../app/components/CoverageLabel.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import { useList } from './list.ts';

// "Now covering parts of [State]" with the covered areas (AC-99, AC-104).
const { t } = useI18n();
const { all } = useList();
const { data: site, error, loading, reload } = useSite();

const states = computed(() => site.value?.states ?? []);
const parts = computed(() =>
  all(states.value.map(({ name }) => t('home.coverage.part', { state: name }))),
);
</script>

<template>
  <section class="coverage-section" tabindex="-1">
    <div class="column">
      <template v-if="site">
        <h2>{{ states.length ? t('home.coverage.title', { parts }) : t('home.coverage.none') }}</h2>
        <ul v-if="states.length" class="areas">
          <template v-for="state in states" :key="state.slug">
            <li v-for="area in state.coveredAreas" :key="area.slug">
              <RouterLink
                :to="{ name: 'area', params: { state: state.slug, area: area.slug } }"
                class="area"
                >{{ area.name }}</RouterLink
              >
              <CoverageLabel :status="area.status" class="small" />
            </li>
          </template>
        </ul>
        <p v-for="state in states" :key="state.slug">
          <RouterLink :to="{ name: 'state', params: { state: state.slug } }">{{
            t('home.coverage.all', { state: state.name })
          }}</RouterLink>
        </p>
      </template>
      <LoadingBlocks v-else-if="loading" :label="t('home.coverage.loading')" :count="1" />
      <LoadFailure
        v-else-if="error"
        :error="error"
        :failed-text="t('home.coverage.failed')"
        @retry="reload"
      />
    </div>
  </section>
</template>

<style scoped>
.coverage-section {
  padding: var(--s-6) var(--s-4);
}

/* Focused by LoadFailure.vue after "Try again", never by Tab. */
.coverage-section:focus {
  outline: none;
}

.column {
  max-width: 1120px;
  margin: 0 auto;
  padding: var(--s-5);
  border: 1px solid var(--c-line);
  border-radius: var(--r-m);
  background: var(--c-surface);
}

h2 {
  margin-bottom: var(--s-4);
  font-size: var(--t-xl);
}

.areas {
  margin: 0 0 var(--s-2);
  padding: 0;
  list-style: none;
}

.areas li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s-2) var(--s-3);
  padding: var(--s-3) 0;
  border-bottom: 1px solid var(--c-line);
}

.area {
  display: flex;
  align-items: center;
  width: fit-content;
  min-height: var(--tap);
  font-weight: 700;
}

@media (min-width: 960px) {
  .coverage-section {
    padding: var(--s-7) var(--s-5);
  }

  .column {
    padding: var(--s-6);
  }

  .areas {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: var(--s-6);
  }
}
</style>
