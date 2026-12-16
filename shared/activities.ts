import { addDays, parseISODate } from './dates.js';
import type { Activity } from './records.js';

/**
 * A child's activities. One record is either a single session on its date, or a lesson that repeats on some weekdays from its date
 * until `repeatUntil` (without an end date it repeats for as long as someone looks). Only the listed weekdays count, so the start
 * date should be one of them.
 */

interface Occurrence {
  activity: Activity;
  date: string;
}

/** The most days one lookup covers, so a mistyped far-away date cannot make the app work through years. */
const MAX_SPAN_DAYS = 400;

/** The dates `activity` happens on between `from` and `to` (both included). */
export const datesOf = (activity: Activity, from: string, to: string): string[] => {
  const last = to < addDays(from, MAX_SPAN_DAYS) ? to : addDays(from, MAX_SPAN_DAYS);
  const weekdays = activity.repeatWeekdays ?? [];
  if (!weekdays.length) return activity.date >= from && activity.date <= last ? [activity.date] : [];
  const end = activity.repeatUntil && activity.repeatUntil < last ? activity.repeatUntil : last;
  const out: string[] = [];
  for (let day = activity.date > from ? activity.date : from; day <= end; day = addDays(day, 1)) {
    if (weekdays.includes(parseISODate(day).getDay())) out.push(day);
  }
  return out;
};

/** Every session between two dates, in date order. */
export const occurrencesIn = (activities: readonly Activity[], from: string, to: string): Occurrence[] =>
  activities
    .flatMap((activity) => datesOf(activity, from, to).map((date) => ({ activity, date })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.activity.title.localeCompare(b.activity.title));

/** The Monday-to-Sunday week that contains `day`. */
export const weekOf = (day: string): { from: string; to: string } => {
  const offset = (parseISODate(day).getDay() + 6) % 7;
  const from = addDays(day, -offset);
  return { from, to: addDays(from, 6) };
};

/** Minutes spent over the sessions in a period (sessions without a length count as zero). */
export const minutesIn = (activities: readonly Activity[], from: string, to: string): number =>
  occurrencesIn(activities, from, to).reduce((sum, o) => sum + (o.activity.durationMin ?? 0), 0);

export const isRecurring = (a: Pick<Activity, 'repeatWeekdays'>): boolean => (a.repeatWeekdays?.length ?? 0) > 0;
