// Texts of the export. Anybody can write in Open Charge Map, so none of them is trusted.
import { printable, tidy } from '../import/text.ts';

const removed = '[removed]';
const longest = 300;
// Far more than a real text. The searches below take much longer on an endless one.
const worthReading = 2_000;

// The same forms as in noteProblem() of the import. Wide forms look the same to a person.
const emailAddresses = /[^\s@＠﹫,;<>()]+\s*[@＠﹫]\s*[^\s@＠﹫,;<>()]+[.．。][^\s@＠﹫,;<>()]+/g;
// 7 or more digits with only spaces, hyphens, brackets, dots and the like between them: a phone number
// can be written in all these ways. A slash or a comma ends a number, because real addresses have plot
// numbers such as 999/9999/9999 and lists such as 101,102,103.
const longNumbers =
  /[+＋]?\p{Nd}(?:[\s\p{Pd}\p{Ps}\p{Pe}\p{Pc}\p{M}\u2212.．。·•+＋~*|]*\p{Nd}){6,}/gu;
// "Plot 12 380015" has 8 digits and is no phone number. It stays only when the word before it says what
// the short number is, and the 6 digits can be a postcode in or around Gujarat. 4 digits and a postcode
// would look like a mobile number.
const shortAndPostcode = /^\p{Nd}{1,3}\P{Nd}+[34]\d{5}$/u;
const placeWord =
  /\b(?:plot|block|sector|survey|phase|gate|pillar|house|flat|unit|nh|sh)(?:\s*no)?[\s.:#-]*$/i;

const withoutLongNumbers = (line: string): string =>
  line.replace(longNumbers, (number, start: number) => {
    const before = line.slice(Math.max(0, start - 30), start);
    return shortAndPostcode.test(number) && placeWord.test(before) ? number : removed;
  });

/** A text on one line, without what may be personal. Empty when there is none. */
export type CleanText = { text: string; problem: null } | { text: null; problem: string };

const refuse = (problem: string): CleanText => ({ text: null, problem });
const tooLong = refuse(`is longer than ${longest} characters`);

/** A refused text is never given back: a part of it could hold what we must not keep. */
export function cleanText(value: unknown): CleanText {
  if (value === undefined || value === null) return { text: '', problem: null };
  if (typeof value !== 'string') return refuse('is not a text');
  if (value.length > worthReading) return tooLong;
  const line = tidy(value);
  // printable() replaces exactly the characters that the import refuses.
  if (printable(line, Infinity) !== line) return refuse('has a hidden or damaged character');
  const text = withoutLongNumbers(line.replace(emailAddresses, removed));
  return [...text].length > longest ? tooLong : { text, problem: null };
}

const pieceKey = (text: string): string => text.trim().toLowerCase();

/** One address from its parts. Many records repeat a part in the next field. */
export function cleanAddress(parts: unknown[]): CleanText {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const clean = cleanText(part);
    if (clean.problem !== null) return clean;
    if (clean.text === '' || seen.has(pieceKey(clean.text))) continue;
    kept.push(clean.text);
    for (const piece of [clean.text, ...clean.text.split(',')]) seen.add(pieceKey(piece));
  }
  const text = kept.join(', ');
  return [...text].length > longest ? tooLong : { text, problem: null };
}
