import { parseISODate } from './dates.js';
import type { TranslateFn } from './types.js';

/** A person's age in whole calendar years, months and days (not "days / 30.44", which is a month out near birthdays). */
interface Age {
  years: number;
  months: number;
  days: number;
  /** Whole months in total, for the child-development charts. */
  totalMonths: number;
}

/** Age on `on` (YYYY-MM-DD) of someone born on `dob`; null when either date is missing or `dob` is after `on`. */
export const ageOn = (dob: string | undefined, on: string): Age | null => {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return null;
  const b = parseISODate(dob.slice(0, 10));
  const t = parseISODate(on);
  if (b > t) return null;
  let months = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
  if (t.getDate() < b.getDate()) months--;
  const anchor = new Date(b.getFullYear(), b.getMonth() + months, b.getDate());
  // Born on the 31st and the month is shorter: the anniversary lands on the 1st of the next month, so clamp to that month's end.
  if (anchor.getDate() !== b.getDate()) anchor.setDate(0);
  const days = Math.max(0, Math.round((t.getTime() - anchor.getTime()) / 86_400_000));
  return { years: Math.floor(months / 12), months: months % 12, days, totalMonths: months };
};

/** "5 mo", "2 yr", "2 yr 6 mo" in the app's language ("< 1 Month" for a newborn); adults get whole years only. */
export const formatAge = (age: Age, t: TranslateFn): string => {
  if (age.totalMonths < 1) return t('lessThanMonth');
  const fill = (key: string, values: Record<string, number>) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), t(key));
  if (age.years === 0) return fill('ageInMonths', { m: age.months });
  if (age.months === 0 || age.years >= 18) return fill('ageInYears', { y: age.years });
  return fill('ageInYearsMonths', { y: age.years, m: age.months });
};
