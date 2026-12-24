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

/** BR-20: days since the last check. visible_station() holds the third limit, 365 days. */
export const recheckAfterDays = 150;
const warnAfterDays = 180;

/** AC-23 and AC-24. */
export function isOutOfDate(confirmedOn: string | null, today: string): boolean {
  return confirmedOn === null || daysBetween(confirmedOn, today) > warnAfterDays;
}
