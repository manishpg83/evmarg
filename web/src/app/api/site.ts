import { api, type Site } from './client.ts';
import { useLoad, type Loaded } from './load.ts';

let site: Promise<Site> | undefined;

function loadSite(): Promise<Site> {
  site ??= api.getSite().catch((error: unknown) => {
    // So that "Try again" asks again.
    site = undefined;
    throw error;
  });
  return site;
}

/** Covered states and areas, the contact address and the map settings. Asked for once per visit. */
export const useSite = (): Loaded<Site> => useLoad(loadSite);

/** For tests. */
export function forgetSite(): void {
  site = undefined;
}
