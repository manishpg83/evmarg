import { reactive, watch } from 'vue';
import { useRouter } from 'vue-router';

export const radii = [5, 10, 25, 50] as const;
export type Radius = (typeof radii)[number];
/** The list shows this many stations, and as many more with each "Show more" (AC-12). */
export const pageSize = 20;

export interface Visit {
  /** The search has been counted, so that it is not a new one after Back or a reload (AC-36). */
  counted: boolean;
  radius: Radius;
  view: 'list' | 'map';
  /** How many stations the list shows */
  shown: number;
  /** Why there was no map, until it works or is tried again */
  noMap?: 'failed' | 'off' | 'no-settings';
  /** Where the list started, in pixels below the top of the page. Not kept while scrolled to the top */
  listStart?: number;
  /** Tells one loading of the site from another */
  loadedAt: number;
}

/**
 * What this page has to remember when the driver comes back to it. It is kept in the entry of the
 * browser's history, so a new search starts with the first settings. It holds no place, and not where
 * the driver is.
 */
export function useVisit(): Visit {
  const { history } = useRouter().options;
  const kept = history.state.results as Partial<Visit> | undefined;
  const loadedAt = performance.timeOrigin;
  const visit = reactive<Visit>({
    counted: false,
    radius: 10,
    view: 'list',
    shown: pageSize,
    ...kept,
    loadedAt,
  });
  // After a reload nothing has failed yet, and on a phone nothing may try the map again.
  if (kept?.loadedAt !== loadedAt) visit.noMap = undefined;
  const { position } = history.state;
  watch(
    visit,
    () => {
      // With Back the browser is at the other entry already while the next page is being loaded.
      if (history.state.position !== position) return;
      history.replace(history.location, { ...history.state, results: { ...visit } });
    },
    { flush: 'sync' },
  );
  return visit;
}
