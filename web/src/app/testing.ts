// Help for the tests of pages and parts. Not part of the site.
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach } from 'vitest';
import type { Component } from 'vue';
import { createMemoryHistory, type Router } from 'vue-router';
import { defaultLocale, i18n, loadTexts, setLocale } from '../i18n/index.ts';
import { forgetSite } from './api/site.ts';
import App from './App.vue';
import { mockApi } from './mocks/fetch.ts';
import type { Scenario } from './mocks/scenarios.ts';
import { createAppRouter } from './router.ts';
import { searchOrigin } from './search-origin.ts';

export { mockApi } from './mocks/fetch.ts';

/**
 * Call it once at the top of a test file. Each test then starts with the mock API running, empty
 * storage and English text, and what it opened is closed after it. A key that is not in the English
 * files makes the test fail.
 */
export function setUpPageTests(): void {
  const missing = new Set<string>();
  i18n.global.setMissingHandler((locale, key) => {
    if (locale === defaultLocale) missing.add(key);
  });
  enableAutoUnmount(afterEach);
  beforeEach(() => {
    missing.clear();
    sessionStorage.clear();
    searchOrigin.value = null;
    forgetSite();
    setLocale(defaultLocale);
    mockApi.start();
  });
  afterEach(() => {
    mockApi.stop();
    if (missing.size > 0) throw new Error(`missing-text: ${[...missing].join()}`);
  });
}

interface Options {
  mock?: Scenario[];
  /** A folder of web/src/i18n/, such as "hi-test" */
  locale?: string;
}

async function prepare({ mock = [], locale = defaultLocale }: Options): Promise<void> {
  mockApi.play(...mock);
  setLocale(locale);
  await loadTexts([]);
}

/**
 * Opens an address in the whole site: header, page and footer, with the text of the page loaded.
 * Answers of the API arrive later: await vi.waitFor(() => expect(site.text()).toContain('...')).
 */
export async function openPage(
  path: string,
  options: Options = {},
): Promise<{ site: VueWrapper; router: Router }> {
  await prepare(options);
  const router = createAppRouter(createMemoryHistory());
  await router.push(path);
  const site = mount(App, { global: { plugins: [i18n, router] }, attachTo: document.body });
  await flushPromises();
  return { site, router };
}

/** Shows one component by itself. "texts" are the translation files it needs, besides app.json. */
export async function openPart(
  component: Component,
  options: Options & { props?: Record<string, unknown>; texts?: string[] } = {},
): Promise<{ part: VueWrapper; router: Router }> {
  await prepare(options);
  await loadTexts(options.texts ?? []);
  const router = createAppRouter(createMemoryHistory());
  const part = mount(component, {
    props: options.props,
    global: { plugins: [i18n, router] },
    attachTo: document.body,
  });
  await flushPromises();
  return { part, router };
}
