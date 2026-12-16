import { z } from 'zod';
import { addDays, isRealDate, parseISODate, toISODate } from './dates.js';
import { cycleDays, isFrequency, occurrenceAt, parseFrequency } from './frequency.js';
import { daysUntil } from './leadTimes.js';

/**
 * Family events: anything the family wants on the calendar that is not already somewhere else (a visit from the grandparents, a
 * wedding to go to, the school trip fee deadline, the plumber coming). One day or several, with a time if there is one, and reminders
 * a chosen number of days before. They can repeat (every week, month, year or a custom period, see shared/frequency.ts), for as long
 * as the family wants. The calendar shows them, the .ics export carries them, and the morning brief mentions the ones today and
 * tomorrow.
 */

const id = z.string().min(1).max(80);
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();
const text = (max: number) => z.string().trim().max(max);

/** The reminders offered: on the day, the day before, a week before. */
export const EVENT_LEADS = [0, 1, 7] as const;

export const familyEventSchema = z
  .object({
    id,
    title: text(100).min(1),
    date,
    /** The last day of an event over several days. */
    endDate: optDate,
    /** 24-hour "HH:MM", when it has a time. */
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 14:30')
      .nullish()
      .or(z.literal('')),
    place: text(100).nullish(),
    note: text(300).nullish(),
    /** Days before to remind the parents (0 is the day itself). */
    remindDays: z.array(z.number().int().min(0).max(60)).max(5),
    /** How often it comes round: 'Weekly', 'Monthly', 'Yearly' or `Every:<n>:<unit>`. Empty or missing: it happens once. */
    repeat: z.string().refine(isFrequency, 'Not a repeat period').nullish().or(z.literal('')),
    /** The last day it comes round (the event on or before it is the final one). Empty: it goes on. */
    repeatUntil: optDate,
  })
  .refine((e) => !e.endDate || e.endDate >= e.date, { message: 'The last day is before the first', path: ['endDate'] })
  .refine((e) => !e.repeatUntil || e.repeatUntil >= e.date, { message: 'The repeating ends before the event starts', path: ['repeatUntil'] })
  // An event that lasts longer than the time before it comes round again would be on top of itself.
  .refine((e) => !e.repeat || daysUntil(lastDay(e), e.date) < cycleDays(e.repeat), {
    message: 'The event lasts longer than the time before it repeats',
    path: ['repeat'],
  });

export type FamilyEvent = z.infer<typeof familyEventSchema>;

export const lastDay = (e: { date: string; endDate?: string | null }): string => e.endDate || e.date;

/** One time an event happens: the first and last day of that occurrence (a one-day event has the same for both). */
interface EventOccurrence {
  date: string;
  endDate: string;
}

type Repeating = Pick<FamilyEvent, 'date' | 'endDate' | 'repeat' | 'repeatUntil'>;

/** The most occurrences looked at in one call (a daily event for a few years); each is cheap, and this only guards against bad data. */
const MAX_OCCURRENCES = 1500;

/**
 * The times the event happens that touch the days from `from` to `to` (both inclusive), oldest first: one for an event that does not
 * repeat, as many as fall in the range for one that does. Each repeat is as long as the first (a weekend away that repeats every
 * month is two days every month) and stops after `repeatUntil`.
 */
export const occurrencesIn = (e: Repeating, from: string, to: string, limit = MAX_OCCURRENCES): EventOccurrence[] => {
  const first = { date: e.date, endDate: lastDay(e) };
  if (!e.repeat) return first.date <= to && first.endDate >= from ? [first] : [];
  const span = daysUntil(first.endDate, e.date);
  const start = parseISODate(e.date);
  const { every, unit } = parseFrequency(e.repeat);
  // Skip straight to about where `from` is (one period early to be safe) rather than counting up from years ago.
  const away = daysUntil(from, e.date) - span;
  const stride = unit === 'day' ? every : unit === 'week' ? 7 * every : (unit === 'year' ? 365.25 : 30.44) * every;
  const out: EventOccurrence[] = [];
  for (let k = Math.max(0, Math.floor(away / stride) - 1), n = 0; n < MAX_OCCURRENCES && out.length < limit; k++, n++) {
    const date = toISODate(occurrenceAt(start, e.repeat, k));
    if (date > to || (e.repeatUntil && date > e.repeatUntil)) break;
    const endDate = addDays(date, span);
    if (endDate >= from) out.push({ date, endDate });
  }
  return out;
};

/** The first time the event happens that is not over yet on `today` (it may have started already), or null once it has stopped. */
export const nextOccurrence = (e: Repeating, today: string): EventOccurrence | null => {
  // Ten years ahead covers the longest period (every 10 years).
  return occurrencesIn(e, today, e.repeat ? addDays(today, 3700) : lastDay(e), 1)[0] ?? null;
};

/** Whether the event is on this day (the first, the last or any day between, in any of its repeats). */
export const onDay = (e: Repeating, day: string): boolean => occurrencesIn(e, day, day).length > 0;

/** The events on a day, the ones with a time in order, the ones without one first. */
export const eventsOn = <E extends Repeating & Pick<FamilyEvent, 'time' | 'title'>>(events: readonly E[], day: string): E[] =>
  events.filter((e) => onDay(e, day)).sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title));
