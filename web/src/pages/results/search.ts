import { computed, onScopeDispose, ref, watch } from 'vue';
import {
  api,
  type SearchFilters,
  type SearchRequest,
  type SearchResult,
} from '../../app/api/client.ts';
import { useLoad } from '../../app/api/load.ts';
import { sessionRef } from '../../app/session.ts';
import type { Visit } from './visit.ts';

export const firstFilters = (): SearchFilters => ({
  connectorTypes: [],
  networks: [],
  minPowerKw: null,
  hideOutOfService: true,
  includeLightVehicle: false,
});
/** Kept until the tab is closed, as the privacy page says. Every search uses them (AC-18). */
export const filters = sessionRef<SearchFilters>('filters', firstFilters);

/** How many filters differ from their first setting. */
export const changedFilters = computed(() => {
  const now = filters.value;
  return (
    now.connectorTypes.length +
    now.networks.length +
    Number(now.minPowerKw !== null) +
    Number(!now.hideOutOfService) +
    Number(now.includeLightVehicle)
  );
});

/** Asked for by the contract: each change counts towards the limit of FC-12. */
const waitAfterChange = 300;

/**
 * The last answer, in memory only. Back from a station then shows the list at once, also without a
 * connection (FC-5), while it is loaded again. That includes the list that stayed on the screen when
 * a change of the radius or a filter failed.
 */
let last: { from: string; key: string; result: SearchResult } | undefined;
/** For tests. */
export function forgetLastResult(): void {
  last = undefined;
}

/** Searches now, and again after a change of the radius or a filter. */
export function useSearch(origin: SearchRequest['origin'], visit: Visit) {
  const request = computed(() => ({
    origin,
    radiusKm: origin.kind === 'area' ? null : visit.radius,
    filters: filters.value,
  }));
  const key = computed(() => JSON.stringify(request.value));
  const from = JSON.stringify(origin);
  // A new search from the same point does not start with the results of other filters.
  const same = last?.key === key.value || (last?.from === from && visit.counted);
  const remembered = same ? last?.result : undefined;

  const { data, error, loading, reload } = useLoad(async (signal) => {
    const asked = key.value;
    const intent = visit.counted ? 'refine' : 'new';
    visit.counted = true;
    try {
      const result = await api.search({ intent, ...request.value }, signal);
      last = { from, key: asked, result };
      return result;
    } catch (problem) {
      // It was not counted, so the next one is still the new one. One that a change of a filter
      // stopped may have been.
      if (intent === 'new' && !signal.aborted) visit.counted = false;
      throw problem;
    }
  });

  const waiting = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(key, () => {
    waiting.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      waiting.value = false;
      void reload();
    }, waitAfterChange);
  });
  onScopeDispose(() => clearTimeout(timer));

  return {
    /** Stays while it is loaded again, and when that fails (FC-5). */
    result: computed(() => data.value ?? remembered),
    error,
    /** The result does not match the radius and filters yet, or is being loaded again. */
    updating: computed(() => waiting.value || loading.value),
    reload,
  };
}
