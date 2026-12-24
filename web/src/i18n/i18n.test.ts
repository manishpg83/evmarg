import { beforeEach, expect, test } from 'vitest';
import { chooseLocale, i18n, loadTexts, locales, setLocale } from './index.ts';

type Texts = { [key: string]: string | Texts };
const files = import.meta.glob<Texts>('./*/*.json', { eager: true, import: 'default' });

/** { "home.title": "..." } for one file */
function flat(texts: Texts, start = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(texts).flatMap(([key, value]) =>
      typeof value === 'string'
        ? [[start + key, value]]
        : Object.entries(flat(value, `${start}${key}.`)),
    ),
  );
}
const slots = (text: string): string[] => [...new Set(text.match(/\{[^}]*\}/g))].sort();
const names = [
  ...new Set(Object.keys(files).map((path) => path.split('/').at(-1)!.replace('.json', ''))),
];

beforeEach(() => {
  sessionStorage.clear();
  setLocale('en');
});

// These cover the files of every page, also ones added later.
test.each(names)('%s.json has the same keys and slots in English and in the Hindi test', (name) => {
  const english = flat(files[`./en/${name}.json`] ?? {});
  const hindi = flat(files[`./hi-test/${name}.json`] ?? {});
  expect(Object.keys(hindi).sort()).toEqual(Object.keys(english).sort());
  for (const [key, text] of Object.entries(english)) {
    expect(slots(hindi[key]!), key).toEqual(slots(text));
  }
});

test.each(names)('%s.json has no English sentence left in the Hindi test', (name) => {
  const english = flat(files[`./en/${name}.json`] ?? {});
  const hindi = flat(files[`./hi-test/${name}.json`] ?? {});
  const words = (text: string): number =>
    text.replace(/\{[^}]*\}/g, '').match(/\p{L}{2,}/gu)?.length ?? 0;
  const same = Object.keys(english).filter(
    (key) => english[key] === hindi[key] && words(english[key]!) > 1,
  );
  expect(same).toEqual([]);
});

test('every message can be read by vue-i18n', () => {
  // It gives @ | { } a meaning. A mistake throws here, instead of on a driver's screen.
  const { t, mergeLocaleMessage } = i18n.global;
  for (const [path, texts] of Object.entries(files)) {
    const [, locale, file] = path.split('/') as [string, string, string];
    const name = file.replace('.json', '');
    mergeLocaleMessage(locale, { [name]: texts });
    setLocale(locale);
    for (const key of Object.keys(flat(texts))) expect(t(`${name}.${key}`)).toBeTruthy();
  }
});

test('a folder is a language, and English is the first choice', () => {
  expect(locales).toEqual(expect.arrayContaining(['en', 'hi-test']));
  expect(chooseLocale('')).toBe('en');
  expect(chooseLocale('?lang=xx')).toBe('en');
});

test('?lang= lasts for the visit', () => {
  expect(chooseLocale('?lang=hi-test')).toBe('hi-test');
  expect(chooseLocale('')).toBe('hi-test');
  expect(chooseLocale('?lang=en')).toBe('en');
});

test('the page tells the browser its language', async () => {
  setLocale('hi-test');
  await loadTexts([]);
  expect(document.documentElement.lang).toBe('hi');
  expect(i18n.global.t('app.links.privacy')).toBe('गोपनीयता');
});

test('a file that does not exist yet is skipped', async () => {
  await expect(loadTexts(['no-such-page'])).resolves.toBeUndefined();
});
