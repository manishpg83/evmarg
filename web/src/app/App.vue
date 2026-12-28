<script lang="ts">
/** What App.vue does just before the site is left. */
let beforeLeaving: (() => void) | undefined;
// Here, and not below, because it must come before the listener of the router, which saves the
// position. Browsers call them in the order in which they were added, also with "capture".
addEventListener('pagehide', () => beforeLeaving?.());
</script>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterView, useRouter, type RouteLocationNormalized } from 'vue-router';
import BaseButton from './components/BaseButton.vue';
import BaseMessage from './components/BaseMessage.vue';
import { useDocumentTitle } from './page-title.ts';
import SiteFooter from './SiteFooter.vue';
import SiteHeader from './SiteHeader.vue';

const { t } = useI18n();
const router = useRouter();
const pageName = useDocumentTitle();
const main = useTemplateRef('main');
const failure = useTemplateRef('failure');

/** The page that could not be downloaded, if any. */
const failed = ref<{ to: RouteLocationNormalized; offline: boolean }>();
/** True for a moment after "Try again" while still offline. */
const checking = ref(false);
/** True while a page is being opened. */
const busy = ref(true);
/** True when that takes long enough to say so. */
const slow = ref(false);
/** The name of a page after it was opened from another one. Screen readers read it out. */
const announce = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let checkingTimer: ReturnType<typeof setTimeout> | undefined;

const opening = (): void => {
  clearTimeout(timer);
  busy.value = true;
  timer = setTimeout(() => (slow.value = true), 500);
};
const opened = (): void => {
  clearTimeout(timer);
  busy.value = false;
  slow.value = false;
};

opening();
router.beforeEach(opening);
router.afterEach((to, from, problem) => {
  opened();
  if (problem) return;
  failed.value = undefined;
  const first = from.matched.length === 0;
  if (first || to.path === from.path) return;
  announce.value = true;
  // Tab continues from the top of the new page. The position is set by scroll.ts.
  void nextTick(() => main.value?.focus({ preventScroll: true }));
});
router.onError(async (error, to) => {
  console.error(error);
  opened();
  failed.value = { to, offline: !navigator.onLine };
  await nextTick();
  main.value?.scrollIntoView();
});

/**
 * Takes the message away and keeps the page below it where it is on the screen. The message is not
 * there after Back, so the router must save the position that the page has without it.
 */
function closeFailure(): void {
  const page = main.value?.lastElementChild;
  if (!failure.value || !page) return;
  const before = page.getBoundingClientRect().top;
  // At once, because the router saves the position before Vue updates the page.
  failure.value.hidden = true;
  failed.value = undefined;
  scrollBy(0, page.getBoundingClientRect().top - before);
}
// The router saves the position at three moments, and each of these comes just before one:
// a link, when the new page is there. If that page fails too, the message has not moved.
router.beforeResolve(closeFailure);
// Back and Forward. The router starts to listen after its first page, so later than this.
const stopListening = router.options.history.listen(closeFailure);
// Leaving the site, or loading it again as "Try again" does.
beforeLeaving = closeFailure;
onBeforeUnmount(() => {
  stopListening();
  beforeLeaving = undefined;
});

function openAgain({ to, offline }: { to: RouteLocationNormalized; offline: boolean }): void {
  // After a new release the old files are gone, and only loading everything again helps. Without a
  // connection that would lose the page that is still on screen.
  if (offline && !navigator.onLine) {
    // The message changes and comes back, so that the press is seen, and read out again.
    checking.value = true;
    clearTimeout(checkingTimer);
    checkingTimer = setTimeout(() => (checking.value = false), 500);
    return;
  }
  location.assign(to.fullPath);
}

function skip(): void {
  main.value?.focus();
  main.value?.scrollIntoView();
}
</script>

<template>
  <a class="skip" href="#main" @click.prevent="skip">{{ t('app.skipToContent') }}</a>
  <SiteHeader />
  <main id="main" ref="main" tabindex="-1">
    <div v-if="failed" ref="failure" class="wrap">
      <BaseMessage kind="error">
        <p v-if="checking">{{ t('app.loadingPage') }}</p>
        <p v-else>{{ failed.offline ? t('app.failure.offline') : t('app.failure.page') }}</p>
      </BaseMessage>
      <BaseButton @click="openAgain(failed)">{{ t('app.tryAgain') }}</BaseButton>
    </div>
    <!-- Must take no height, or the browser moves the old page and the router saves that position.
         In the page before its text, because some screen readers only read out what changes in it. -->
    <div v-else-if="busy" class="opening" role="status">
      <p v-if="slow">{{ t('app.loadingPage') }}</p>
    </div>
    <!-- A new address is a new page, also when both use the same file. -->
    <RouterView v-slot="{ Component, route }">
      <component :is="Component" :key="route.path" />
    </RouterView>
  </main>
  <SiteFooter />
  <p class="visually-hidden" role="status">{{ announce ? pageName : '' }}</p>
</template>

<style scoped>
main {
  /* Keeps the footer at the bottom of the screen, also while a page loads. See base.css. */
  flex: 1 0 auto;
}

/* Stays at the top of the window, over the page, wherever the driver has scrolled to. */
.opening {
  position: sticky;
  z-index: 8;
  top: 0;
  height: 0;
  pointer-events: none;
}

.opening p {
  position: absolute;
  top: var(--s-2);
  right: var(--s-4);
  left: var(--s-4);
  width: fit-content;
  margin: 0 auto;
  padding: var(--s-2) var(--s-4);
  border: 1px solid var(--c-control);
  border-radius: var(--r-m);
  background: var(--c-surface);
  box-shadow: var(--sh-1);
}

.skip {
  position: absolute;
  left: -9999px;
}

.skip:focus {
  top: 8px;
  left: 8px;
  z-index: 9;
  padding: var(--s-3);
  background: var(--c-surface);
}
</style>
