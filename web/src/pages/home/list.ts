import { useI18n } from 'vue-i18n';
import { languageTag } from '../../i18n/index.ts';

/** Joins names as people in India write them: "A, B and C", or "A, B or C". */
export function useList() {
  const { locale } = useI18n();
  const join = (items: string[], type: Intl.ListFormatType): string =>
    new Intl.ListFormat(`${languageTag(locale.value)}-IN`, { type }).format(items);
  return {
    all: (items: string[]): string => join(items, 'conjunction'),
    either: (items: string[]): string => join(items, 'disjunction'),
  };
}
