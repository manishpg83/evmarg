import { createI18n } from 'vue-i18n';
import app from './en/app.json';

// Each file under en/ and hi-test/ belongs to one page. Its name is the first part of its keys.
export const i18n = createI18n({
  legacy: false,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en: { app } },
});
