// QA tests for T29: what the shared LoadFailure.vue does in the filter panel and on the results
// page, and the daily totals of the Privacy page against the database.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { http, HttpResponse } from 'msw';
import type { VueWrapper } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { searchOrigin } from '../app/search-origin.ts';
import { mockApi, openPage, setUpPageTests } from '../app/testing.ts';

setUpPageTests();

/** Focuses "Try again", lets the API recover and presses it. */
async function tryAgain(site: VueWrapper, selector: string): Promise<void> {
  await vi.waitFor(() => expect(site.find(selector).exists()).toBe(true));
  const button = site.get<HTMLElement>(selector);
  button.element.focus();
  expect(document.activeElement).toBe(button.element);
  mockApi.play();
  await button.trigger('click');
  await vi.waitFor(() => expect(site.find(selector).exists()).toBe(false));
}

test('after "Try again" in the filter panel the keyboard stays in the panel', async () => {
  searchOrigin.value = { kind: 'device', lat: 0, lon: 0 };
  let down = true;
  const { site } = await openPage('/');
  mockApi.use(
    http.get('*/api/v1/filters', () =>
      down ? HttpResponse.json({ error: { code: 'internal_error' } }, { status: 500 }) : undefined,
    ),
  );
  await site.vm.$router.push('/search');
  const panel = 'dialog .actions button';
  await vi.waitFor(() => expect(site.find(panel).exists()).toBe(true));
  (site.get('dialog').element as HTMLDialogElement).showModal();
  down = false;
  await tryAgain(site, panel);
  expect(document.activeElement?.id).toBe('filters-title');
});

test('after "Try again" on an area page the keyboard goes on from the heading', async () => {
  const { site } = await openPage('/in/test-state/test-city', { mock: ['server-error'] });
  await tryAgain(site, 'main .pane > .actions button, main .pane div > .actions button');
  expect(document.activeElement).toBe(site.get('main h1').element);
});

test('AC-36, AC-66, AC-91: the Privacy page names each total the database can hold', async () => {
  const sql = readFileSync(
    resolve(import.meta.dirname, '../../../api/migrations/6_daily_totals.sql'),
    'utf8',
  );
  const metrics = /metric IN \(([^)]*)\)/.exec(sql)?.[1]?.match(/\w+/g);
  const words: Record<string, [string, string]> = {
    search: ['we count searches,', 'हर दिन की खोजें,'],
    search_no_results: ['searches with no result,', 'बिना नतीजे वाली खोजें,'],
    search_several_networks: [
      'searches that find two or more networks,',
      'दो या ज़्यादा नेटवर्क वाली खोजें,',
    ],
    area_opened: ['areas opened,', 'खोले गए क्षेत्र,'],
    station_opened: ['stations opened,', 'खोले गए स्टेशन,'],
    directions_pressed: ['Directions presses', '"रास्ता देखें" के दबाव'],
    request_refused: ['refused requests.', 'अस्वीकार किए गए अनुरोध'],
  };
  // A total that is added later needs words on the page too.
  expect(metrics?.toSorted()).toEqual(Object.keys(words).toSorted());
  for (const [locale, at] of [
    ['en', 0],
    ['hi-test', 1],
  ] as const) {
    const { site } = await openPage('/privacy', { locale });
    for (const pair of Object.values(words)) expect(site.get('main').text()).toContain(pair[at]);
    site.unmount();
  }
});
