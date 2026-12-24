// Decides from the string alone whether it reads as text for people. Used by no-text-in-components.ts.

/** Stands for ${...} in a template string. */
export const hole = '\uFFFC';

export const hasLetter = (text: string): boolean => /\p{L}/u.test(text);

// Devanagari to Malayalam. No program code is written in these letters.
const indian = /[\u0900-\u0D7F]/;
const tags = /<\/?[a-z][^<>]*>/gi;
const svgPath = /^\s*[Mm][\s,]*-?[\d.][\d\s,.MmLlHhVvCcSsQqTtAaZzEe+-]*$/;
const generic =
  /^(serif|sans-serif|monospace|cursive|system-ui|ui-(serif|sans-serif|monospace|rounded))$/;
// "Noto Sans", "Noto Sans Devanagari Bold", "Noto Sans Devanagari Regular v1"
const fontFamily = /^(\p{Lu}[\p{L}\d]*\s)+(Sans|Serif|Mono)(\s\p{Lu}[\p{L}\d]*){0,3}(\sv\d+)?$/u;

function isFont(text: string): boolean {
  const names = text.split(',').map((name) => name.trim().replace(/^(["'])(.*)\1$/, '$2'));
  return (
    names.some((name) => generic.test(name) || fontFamily.test(name)) &&
    names.every((name) => generic.test(name) || /^\p{Lu}[\p{L}\d]*(\s\p{Lu}\S*)*$/u.test(name))
  );
}

// Words of CSS and of window.open(). A string made only of these is not text.
const codeWords = new Set(
  (
    'absolute all alternate and auto baseline bold both bottom center contain cover dashed dotted ' +
    'ease end fill fixed forwards hidden infinite inherit initial inset italic left linear ' +
    'middle none noopener noreferrer normal nowrap opacity repeat reverse right row column solid space span start ' +
    'sticky stretch top transform transparent'
  ).split(' '),
);
const cssSize = /^-?[\d.]+(px|r?em|m?s|[dls]?v[hw]|fr|deg|ch)$/;

type Kind = 'word' | 'number' | 'hole' | 'letter' | 'code';

function kindOf(token: string): Kind {
  if (token === hole) return 'hole';
  if (/^[\d.,:/+–-]*\d[\d.,:/+–-]*$/.test(token)) return 'number';
  if (/^\p{L}$/u.test(token)) return 'letter';
  // Wi-Fi and 24-hour are words. "card-wide" is code, and so is "stationCard".
  if (/^(\p{Lu}*\p{Ll}*(['’]\p{L}+)?|\p{Lu}\p{L}*(-\p{Lu}\p{L}*)+|\d+-\p{Ll}+)$/u.test(token)) {
    return 'word';
  }
  return 'code';
}

const trimmed = (token: string): string =>
  token.replace(/^[("'“‘¿¡[]+/, '').replace(/[)"'”’\].,;:!?…*]+$/, '');

/** One word that starts with a capital, such as "Search". Also the name of a key or a type. */
export const isCapitalised = (text: string): boolean =>
  /^\p{Lu}+\p{Ll}+$/u.test(trimmed(text.trim())) && !isFont(text);

/** Two or more words, a number with a word, "Loading…", HTML with words in it, or an Indian script. */
export function isSentence(text: string): boolean {
  if (indian.test(text)) return true;
  const withoutTags = text.replace(tags, ' ');
  if (withoutTags !== text) return hasLetter(withoutTags.replaceAll(hole, ' '));
  if (svgPath.test(text) || isFont(text)) return false;

  const tokens = text
    .trim()
    .split(/\s+/)
    .map(trimmed)
    .filter((token) => /[\p{L}\p{N}\uFFFC]/u.test(token));
  const kinds = tokens.map(kindOf);
  const count = (kind: Kind): number => kinds.filter((found) => found === kind).length;
  const words = tokens.filter((_token, i) => kinds[i] === 'word');
  const capital = /^\p{Lu}\p{Ll}/u.test(tokens[0] ?? '') || /^(A|I)$/.test(tokens[0] ?? '');

  if (words.length === 0) return false;
  if (
    !capital &&
    (words.every((word) => codeWords.has(word)) || tokens.some((t) => cssSize.test(t)))
  )
    return false;
  if (words.length > 1) return count('code') === 0 || capital || words.length > 2;
  if (count('code') > 0) return false;
  if (count('letter') > 0) return capital;
  // "card ${size}" is more likely a class than text, but "page 2" and "${n} stations" are text.
  if (count('number') > 0) return true;
  if (count('hole') > 0) return capital || kinds[0] === 'hole';
  return capital && /[.!?…:]$/.test(text.trim());
}
