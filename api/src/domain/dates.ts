// Dates are YYYY-MM-DD in Asia/Kolkata, and days are whole calendar days there.

const india = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dateInIndia(moment: Date = new Date()): string {
  return india.format(moment);
}

const dayMs = 24 * 60 * 60 * 1000;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / dayMs);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}

/**
 * True for a real day written YYYY-MM-DD. PostgreSQL also reads other forms, some as another day, and
 * it has no year 0000, which JavaScript does have.
 */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000')) return false;
  const moment = Date.parse(text);
  return !Number.isNaN(moment) && new Date(moment).toISOString().startsWith(text);
}

/** BR-7: a station check date or a price date of our own list is this day or later. */
export const earliestDate = '2020-01-01';

/** BR-20: days since the last check. visible_station() holds the third limit, 365 days. */
export const recheckAfterDays = 150;
const warnAfterDays = 180;

/** AC-23 and AC-24. */
export function isOutOfDate(confirmedOn: string | null, today: string): boolean {
  return confirmedOn === null || daysBetween(confirmedOn, today) > warnAfterDays;
}
