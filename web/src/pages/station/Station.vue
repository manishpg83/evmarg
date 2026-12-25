<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api, recordEvent } from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import BaseButton from '../../app/components/BaseButton.vue';
import BaseMessage from '../../app/components/BaseMessage.vue';
import LoadFailure from '../../app/components/LoadFailure.vue';
import LoadingBlocks from '../../app/components/LoadingBlocks.vue';
import { usePageTitle } from '../../app/page-title.ts';
import StationDetails from './StationDetails.vue';

/** "id" is the part of the address after /stations/. App.vue makes a new page for another one. */
const { id } = defineProps<{ id: string }>();
const { t } = useI18n();
const router = useRouter();
const page = useTemplateRef('page');

const { data: station, error, loading, reload } = useLoad((signal) => api.getStation(id, signal));
// Also after it was shown: a station that has been taken off the list must not stay on screen (BR-5).
const notListed = computed(() => error.value?.kind === 'not-found');
usePageTitle(() => (notListed.value ? t('station.notListed') : station.value?.name));

// Once for each opened page, not again after "Try again" (AC-36).
watch(station, () => recordEvent('station_opened'), { once: true });

const offline = ref(!navigator.onLine);
const connectionChanged = (): void => {
  offline.value = !navigator.onLine;
  if (!offline.value && error.value && !notListed.value) void tryAgain();
};
addEventListener('online', connectionChanged);
addEventListener('offline', connectionChanged);
onScopeDispose(() => {
  removeEventListener('online', connectionChanged);
  removeEventListener('offline', connectionChanged);
});

async function tryAgain(): Promise<void> {
  const button = document.activeElement;
  await reload();
  await nextTick();
  // The button that was pressed is gone when it worked. Tab then goes on from this page.
  if (button && !button.isConnected && document.activeElement === document.body) {
    page.value?.focus({ preventScroll: true });
  }
}

/** The results the driver came from, if any. Going back there keeps the filters and the position. */
const results = ((): string | null => {
  const { back } = router.options.history.state;
  if (typeof back !== 'string') return null;
  const { name } = router.resolve(back);
  return name === 'search' || name === 'area' ? back : null;
})();
function goBack(event: MouseEvent): void {
  // With one of these keys the browser opens a new tab.
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  router.back();
}
/** For a driver who opened the address of the station itself (AC-22). */
const areaPath = computed(
  () => station.value && `/in/${station.value.state.slug}/${station.value.area.slug}`,
);
</script>

<template>
  <div ref="page" class="wrap page" tabindex="-1">
    <template v-if="notListed">
      <h1>{{ t('station.notListed') }}</h1>
      <div class="actions">
        <BaseButton main :to="{ name: 'home' }">{{ t('app.findCharger') }}</BaseButton>
        <BaseButton :to="{ name: 'states' }">{{ t('app.browseByState') }}</BaseButton>
      </div>
    </template>
    <template v-else>
      <a v-if="results" :href="results" class="back" @click="goBack">{{
        t('station.backToResults')
      }}</a>
      <RouterLink v-else-if="station && areaPath" :to="areaPath" class="back">{{
        t('station.chargersIn', { area: station.area.name })
      }}</RouterLink>

      <template v-if="station">
        <div role="status">
          <BaseMessage v-if="offline || error" kind="warning">
            <p>{{ offline ? t('station.offline') : t('station.notRefreshed') }}</p>
            <BaseButton @click="tryAgain">{{ t('app.tryAgain') }}</BaseButton>
          </BaseMessage>
        </div>
        <StationDetails :station="station" />
      </template>
      <LoadingBlocks v-else-if="loading" :label="t('station.loading')" />
      <template v-else-if="error">
        <h1>{{ t('station.failed') }}</h1>
        <LoadFailure :error="error" @retry="tryAgain" />
      </template>
    </template>
  </div>
</template>

<style scoped>
/* Focused by the program after "Try again", never by Tab. */
.page:focus {
  outline: none;
}

.back {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}

@media (min-width: 960px) {
  .page {
    max-width: 1040px;
    padding: var(--s-5);
  }
}
</style>
