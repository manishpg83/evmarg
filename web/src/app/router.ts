import {
  createRouter,
  type RouteComponent,
  type Router,
  type RouterHistory,
  type RouteRecordRaw,
} from 'vue-router';
import { loadTexts } from '../i18n/index.ts';
import NotFound from './NotFound.vue';
import pageFiles from './page-files.json';
import { scrollBehavior } from './scroll.ts';
import { searchOrigin } from './search-origin.ts';

declare module 'vue-router' {
  interface RouteMeta {
    /** Files of web/src/i18n/<language>/ that are loaded before the page opens. app.json always is. */
    i18n?: string[];
  }
}

type PageFile = { default: RouteComponent };

// page-files.json has the exact name of every page file, below web/src/, so that a script can check
// them. Vite needs the names written out here as well, and shell.test.ts compares the two. A page
// that is not there yet shows "This page is being built". Each becomes a separate download.
const pages = import.meta.glob<PageFile>([
  '../pages/home/Home.vue',
  '../pages/browse/States.vue',
  '../pages/browse/State.vue',
  '../pages/results/Results.vue',
  '../pages/station/Station.vue',
  '../pages/networks/Networks.vue',
  '../pages/about/About.vue',
  '../pages/privacy/Privacy.vue',
]);
const page = (name: keyof typeof pageFiles) => async (): Promise<PageFile> =>
  pages[`../${pageFiles[name]}`]?.() ?? ((await import('./NotBuilt.vue')) as PageFile);

/**
 * Slug in api-contract.yaml: at most 60 characters, and a hyphen only between two others. Other forms
 * get "Page not found" without asking the API (FC-10). vue-router needs "\\)" for a bracket inside.
 */
const slug = '((?![a-z0-9-]{61}\\)[a-z0-9]+(?:-[a-z0-9]+\\)*)';

/** The addresses in architecture.md, section 7. Values in an address reach the page as props. */
export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: page('home'), meta: { i18n: ['home'] } },
  {
    path: '/search',
    name: 'search',
    component: page('results'),
    meta: { i18n: ['results', 'map'] },
    beforeEnter: () => (searchOrigin.value ? true : { name: 'home', replace: true }),
  },
  { path: '/states', name: 'states', component: page('states'), meta: { i18n: ['browse'] } },
  {
    path: `/in/:state${slug}`,
    name: 'state',
    component: page('state'),
    props: true,
    sensitive: true,
    meta: { i18n: ['browse'] },
  },
  {
    // "rest" is a value of :area too.
    path: `/in/:state${slug}/:area${slug}`,
    name: 'area',
    component: page('results'),
    props: true,
    sensitive: true,
    meta: { i18n: ['results', 'map'] },
  },
  {
    path: '/stations/:id([A-Za-z0-9-]{1,20})',
    name: 'station',
    component: page('station'),
    props: true,
    meta: { i18n: ['station'] },
  },
  {
    path: '/networks',
    name: 'networks',
    component: page('networks'),
    meta: { i18n: ['networks'] },
  },
  { path: '/about-data', name: 'about', component: page('about'), meta: { i18n: ['about'] } },
  {
    path: '/privacy',
    name: 'privacy',
    component: page('privacy'),
    meta: { i18n: ['privacy'] },
  },
  { path: '/:path(.*)*', name: 'notFound', component: NotFound },
];

export function createAppRouter(history: RouterHistory): Router {
  const router = createRouter({ history, routes, scrollBehavior });
  router.beforeResolve(async (to) => {
    await loadTexts(to.meta.i18n ?? []);
  });
  return router;
}
