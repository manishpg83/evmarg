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
  /** Why there was no map, until it works again */
  noMap?: 'failed' | 'off' | 'no-settings';
}

/**
 * What this page has to remember when the driver comes back to it. It is kept in the entry of the
 * browser's history, so a new search starts with the first settings. It holds no position or place.
 */
export function useVisit(): Visit {
  const { history } = useRouter().options;
  const visit = reactive<Visit>({
    counted: false,
    radius: 10,
    view: 'list',
    shown: pageSize,
    ...(history.state.results as Partial<Visit> | undefined),
  });
  watch(
    visit,
    () => history.replace(history.location, { ...history.state, results: { ...visit } }),
    { flush: 'sync' },
  );
  return visit;
}
