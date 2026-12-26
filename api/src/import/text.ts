// The sheet is typed by people and downloaded by hand, so nothing in it is trusted.

/** What was typed cannot be used. The message is for the maintainer's screen. */
export class BadInput extends Error {}

/** The file cannot be read as a station list at all (FC-8). The message can hold words from it. */
export class BadFile extends BadInput {}

// Controls, invisible and direction-changing characters, private ones, and the mark that is left when
// letters were lost. Two joiners are allowed, because Indian scripts need them. See tidy.
const unsafe = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029\ufffd]/u;

// Characters that show nothing, so a cell with only these is empty, and digits around them look like one
// number. A joiner stays where it can change the letter before it.
const showsNothing =
  /(?!\p{Cf})\p{Default_Ignorable_Code_Point}|(?<!(?=[\p{L}\p{M}])[\p{sc=Gujr}\p{sc=Deva}\p{sc=Beng}\p{sc=Guru}\p{sc=Orya}\p{sc=Taml}\p{sc=Telu}\p{sc=Knda}\p{sc=Mlym}\p{sc=Arab}])[\u200c\u200d]/gu;

/**
 * One line, single spaces. Line breaks, tabs and the empty Braille character inside a cell become a
 * space, and characters that show nothing are taken out.
 */
export const tidy = (cell: string): string =>
  cell
    .replace(showsNothing, '')
    .replace(/[\t\n\r\u2800]/g, ' ')
    .replace(/[^\S\ufeff\u2028\u2029]+/g, ' ')
    .replace(/^ | $/g, '')
    .normalize('NFC');

/** Why a tidy cell cannot be used as text, or null. It never repeats the cell. */
export function textProblem(text: string, limit: number): string | null {
  if (unsafe.test(text)) {
    return 'has a hidden or damaged character. Clear the cell and type it again';
  }
  if (/^#(REF|N\/A|NAME|VALUE|DIV\/0|ERROR|NUM|NULL)[!?]?$/i.test(text)) {
    return 'holds an error message of the sheet instead of a value';
  }
  if (/^[=+\-@＝＋－＠]/.test(text)) {
    return 'starts with =, +, - or @, which a spreadsheet can run as a formula. Write it another way';
  }
  if ([...text].length > limit) return `is longer than ${limit} characters`;
  return null;
}

/** For text of unknown origin on a maintainer's screen: no control codes, and not endless. */
export function printable(text: string, limit = 80): string {
  const safe = [...text].map((letter) => (unsafe.test(letter) ? '?' : letter));
  return safe.length > limit ? `${safe.slice(0, limit).join('')}...` : safe.join('');
}

/**
 * One line of a CSV file that a person will open in a spreadsheet. A cell that would run as a formula
 * gets an apostrophe in front, which makes the spreadsheet show it as text.
 */
export function csvLine(cells: (string | number | null)[]): string {
  const cell = (value: string | number | null): string => {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    const safe = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `${cells.map(cell).join(',')}\r\n`;
}

const digitsInRow = (text: string, ignored: RegExp): boolean =>
  /\p{Nd}{7}/u.test(text.replace(ignored, ''));
const emailAddress = /[^\s@]+\s*@\s*[^\s@]+\.[^\s@]+/;

/** AC-116: why a finding note is left out, or null. The reason never repeats the note. */
export function noteProblem(note: string): string | null {
  const problem = textProblem(note, 120);
  if (problem) return problem;
  // Wide forms of digits and @ look the same to a person.
  const plain = note.normalize('NFKC');
  if (emailAddress.test(plain)) return 'has an email address';
  // The digits must follow each other with only spaces and hyphens between them.
  if (digitsInRow(plain, /(?<=\p{Nd})[\s\p{Pd}\u2212]+(?=\p{Nd})/gu)) {
    return 'has 7 or more digits in a row, like a phone number';
  }
  return null;
}

/** True when a text that drivers see may hold a phone number, an address or a vehicle number. */
export function mayBePersonal(text: string): boolean {
  const plain = text.normalize('NFKC');
  return (
    plain.includes('@') ||
    digitsInRow(plain, /(?<=\p{Nd})[\s\p{Pd}\u2212.()/_+]+(?=\p{Nd})/gu) ||
    /\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b/i.test(plain)
  );
}
