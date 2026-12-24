// Order, and the forms of names that are compared instead of the names themselves.

const english = new Intl.Collator('en', { sensitivity: 'accent' });

/** "A to Z" in the contract: ignores case, uses English collation. */
export const compareNames = (a: string, b: string): number => english.compare(a, b);

export const byName = (a: { name: string }, b: { name: string }): number =>
  compareNames(a.name, b.name);

/** Ignores case, accents, spaces, hyphens and punctuation. Keeps the vowel signs of Indian scripts. */
export function placeKey(text: string): string {
  return text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Mn}\p{Mc}]|[\u0300-\u036f]/gu, '');
}

/**
 * What the database compares typed text with. A mark in front of each key says what it is:
 *   =prahladnagar   the name
 *   -nagar          the name from a later word onwards
 *   +prahladgarden  another spelling
 */
export function placeSearchText(name: string, otherNames: string[] = []): string {
  const words = name.split(/[\s\-‐-―]+/).filter((word) => placeKey(word) !== '');
  const later = words.slice(1).map((_, index) => placeKey(words.slice(index + 1).join('')));
  const others = otherNames.map(placeKey).filter((key) => key !== '');
  return [
    `=${placeKey(name)}`,
    ...later.map((key) => `-${key}`),
    ...[...new Set(others)].map((key) => `+${key}`),
  ].join(' ');
}

/** The form of a network's spelling that network_alias holds (BR-17). */
export function networkKey(spelling: string): string {
  return spelling.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** A web address part, or an empty string when the name has no Latin letters or digits. */
export function slugFrom(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-|-$/g, '');
}
