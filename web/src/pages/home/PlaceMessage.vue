<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { ApiError } from '../../app/api/client.ts';
import { useSite } from '../../app/api/site.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import { useList } from './list.ts';

/** What happened with the place search, below the field. "found" is the number of places. */
const {
  tooShort = false,
  found = undefined,
  error = undefined,
} = defineProps<{ tooShort?: boolean; found?: number; error?: ApiError }>();
defineEmits<{ retry: [] }>();
const { t } = useI18n();
const { either } = useList();
const { data: site } = useSite();

const states = computed(() => either((site.value?.states ?? []).map(({ name }) => name)));
</script>

<template>
  <!-- Always on the page, so that screen readers read what appears in it. -->
  <div role="status">
    <p v-if="tooShort" class="line">{{ t('home.place.tooShort') }}</p>
    <BaseMessage v-else-if="error" kind="warning" class="box">
      <p v-if="error.kind === 'offline'">{{ t('home.offline') }}</p>
      <p v-else-if="error.kind === 'limit'">{{ t('app.failure.limit') }}</p>
      <i18n-t v-else keypath="home.place.unavailable" tag="p" scope="global">
        <template #browse>
          <RouterLink :to="{ name: 'states' }">{{ t('home.browse') }}</RouterLink>
        </template>
      </i18n-t>
      <BaseButton @click="$emit('retry')">{{ t('app.tryAgain') }}</BaseButton>
    </BaseMessage>
    <p v-else-if="found" class="line">{{ t('home.place.found', found) }}</p>
    <BaseMessage v-else-if="found === 0" kind="warning" class="box">
      <i18n-t
        :keypath="states ? 'home.place.notFoundIn' : 'home.place.notFound'"
        tag="p"
        scope="global"
      >
        <template #states>{{ states }}</template>
        <template #browse>
          <RouterLink :to="{ name: 'states' }">{{ t('home.browse') }}</RouterLink>
        </template>
      </i18n-t>
    </BaseMessage>
  </div>
</template>

<style scoped>
.line {
  margin: var(--s-2) 0 0;
  font-size: var(--t-s);
}

.box {
  --c-focus: var(--c-link);

  margin: var(--s-2) 0 0;
}
</style>
