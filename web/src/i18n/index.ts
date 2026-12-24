import { createI18n } from 'vue-i18n';
import app from './en/app.json';

// Each folder here is a language, and each file in it belongs to one page or part. The name of the
// file is the first part of its keys: "title" in en/home.json is t('home.title').
//
// app.json is always loaded. A route names the other files it needs (app/router.ts), and they are
// loaded with the page. A new file or language needs no change here.
type Texts = Record<string, unknown>;
type Files = Record<string, () => Promise<Texts>>;
const released: Files = import.meta.glob<Texts>(
  ['./*/*.json', '!./en/app.json', '!./*-test/*.json'],
  { import: 'default' },
);
// Folders named "-test" hold text that no native speaker has checked, so drivers must not get it
// (Q-12). A build leaves it out unless VITE_TEST_LANGUAGES is "on". See README.md in this folder.
const unchecked: Files =
  import.meta.env.DEV || import.meta.env.VITE_TEST_LANGUAGES === 'on'
    ? import.meta.glob<Texts>('./*-test/*.json', { import: 'default' })
    : {};
const files = { ...released, ...unchecked };

export const defaultLocale = 'en';
export const locales = [
  ...new Set([defaultLocale, ...Object.keys(files).map((path) => path.split('/')[1] ?? '')]),
];

export const i18n = createI18n({
  legacy: false,
  locale: defaultLocale,
  fallbackLocale: defaultLocale,
  messages: { [defaultLocale]: { app } } as Record<string, { app: typeof app }>,
});

const loaded = new Set([`${defaultLocale}/app`]);

/** Loads files for the current language, and in English for anything it does not translate. */
export async function loadTexts(names: readonly string[]): Promise<void> {
  const wanted = [...new Set([defaultLocale, i18n.global.locale.value])];
  await Promise.all(
    wanted.flatMap((locale) =>
      ['app', ...names].map(async (name) => {
        const id = `${locale}/${name}`;
        const load = files[`./${id}.json`];
        if (loaded.has(id) || !load) return;
        i18n.global.mergeLocaleMessage(locale, { [name]: await load() });
        loaded.add(id);
      }),
    ),
  );
}

/** The language as browsers know it. "hi-test" holds test text in Hindi, so it is "hi". */
export const languageTag = (locale: string): string => locale.replace(/-test$/, '');

export function setLocale(locale: string): void {
  i18n.global.locale.value = locale;
  document.documentElement.lang = languageTag(locale);
}

const storageKey = 'evmarg-locale';

/**
 * English, unless the address has ?lang=<folder>. The choice then lasts until the tab is closed.
 * Only English is offered to drivers at launch. Where the build has the Hindi test text, this is how
 * it is opened (AC-70).
 */
export function chooseLocale(search: string): string {
  const asked = new URLSearchParams(search).get('lang');
  try {
    if (asked && locales.includes(asked)) sessionStorage.setItem(storageKey, asked);
    const kept = sessionStorage.getItem(storageKey);
    return kept && locales.includes(kept) ? kept : defaultLocale;
  } catch {
    // Storage can be switched off in the browser.
    return asked && locales.includes(asked) ? asked : defaultLocale;
  }
}
