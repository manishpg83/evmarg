import { onScopeDispose, readonly, ref, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

/** What a page set with usePageTitle, or null for the title of its route. */
const ownTitle = ref<string | null>(null);

/**
 * Names the page in the browser tab and for screen readers, such as "Chargers in Test City". Only
 * needed when the title depends on data: app.titles.<name of the route> is used otherwise, and
 * while this returns nothing.
 *
 *   usePageTitle(() => data.value && t('browse.stateTitle', { state: data.value.name }));
 */
export function usePageTitle(title: () => string | null | undefined): void {
  let mine: string | null = null;
  watchEffect(() => {
    mine = title() || null;
    ownTitle.value = mine;
  });
  onScopeDispose(() => {
    // The next page may have set its own already.
    if (ownTitle.value === mine) ownTitle.value = null;
  });
}

/** For App.vue: keeps the title of the tab right, and returns the name of the page. */
export function useDocumentTitle() {
  const { t } = useI18n();
  const route = useRoute();
  const pageName = ref('');
  watchEffect(() => {
    // Before the first page has opened, index.html has the name of the site.
    if (!route.name) return;
    pageName.value = ownTitle.value ?? t(`app.titles.${String(route.name)}`);
    document.title = t('app.pageTitle', { page: pageName.value });
  });
  return readonly(pageName);
}
