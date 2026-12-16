/** Local calendar date as YYYY-MM-DD. `toISOString()` is UTC, which is a day behind in Cambodia before 07:00. */
export const toISODate = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Parses YYYY-MM-DD as a LOCAL date (new Date('2026-01-05') is UTC midnight, which is the previous day west of Greenwich). */
export const parseISODate = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const todayISO = (): string => toISODate(new Date());

/** Whether a YYYY-MM-DD string is a real calendar date (2026-02-30 is not). */
export const isRealDate = (iso: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(iso) && toISODate(parseISODate(iso)) === iso;

export const addDays = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + days));
};

export const addMonths = (d: Date, months: number): Date => {
  const out = new Date(d.getFullYear(), d.getMonth() + months, d.getDate());
  if (out.getDate() !== d.getDate()) out.setDate(0);
  return out;
};

/** Whole calendar months between two dates (never negative). */
export const monthsBetween = (from: Date, to: Date): number => {
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months--;
  return Math.max(0, months);
};

/** Phnom Penh (UTC+7, no DST) calendar date for a given instant, independent of the server's timezone. */
export const phnomPenhDate = (now: Date = new Date()): Date => {
  const shifted = new Date(now.getTime() + 7 * 3600_000);
  return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
};

/** Minutes since midnight in Phnom Penh for a given instant (07:30 is 450). */
export const phnomPenhMinutes = (now: Date = new Date()): number => {
  const shifted = new Date(now.getTime() + 7 * 3600_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
};
