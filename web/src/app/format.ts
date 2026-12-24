import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { languageTag } from '../i18n/index.ts';

/** Dates and numbers as people in India write them, in the language of the page. */
export function useFormat() {
  const { locale } = useI18n();
  const region = computed(() => `${languageTag(locale.value)}-IN`);
  const numbers = computed(() => new Intl.NumberFormat(region.value, { maximumFractionDigits: 1 }));
  const distances = computed(
    () =>
      new Intl.NumberFormat(region.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  );
  const dates = computed(
    () => new Intl.DateTimeFormat(region.value, { dateStyle: 'long', timeZone: 'UTC' }),
  );
  return {
    /** 3.3 or 50 */
    number: (value: number): string => numbers.value.format(value),
    /** 1.1, always with one decimal place (BR-1) */
    distance: (km: number): string => distances.value.format(km),
    /** "2026-12-15" from the API gives "15 December 2026", in any time zone */
    date: (day: string): string => dates.value.format(new Date(`${day}T00:00:00Z`)),
  };
}
