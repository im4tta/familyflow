import { isRealDate } from './dates.js';
import { daysBetween } from './policy.js';

/**
 * Birthdays, the wedding anniversary and other dates that come round every year, with the reminders for them. Pure
 * functions: the server uses them for the daily reminders and the Telegram digest, the app for the page and the countdown.
 */

export type DateKind = 'birthday' | 'wedding' | 'anniversary' | 'other';

/** A date the family saved (the wedding anniversary, an anniversary, a friend's birthday...). Members' birthdays come from their profile instead. */
export interface FamilyDate {
  id: string;
  kind: DateKind;
  title: string;
  /** The original date, YYYY-MM-DD. Its year is what turns "March 3" into "10 years". */
  date: string;
  /** Comes round every year (default) or happens once. */
  yearly: boolean;
  /** How many days before to remind, e.g. [14, 7, 1, 0]; 0 is the day itself. */
  remindDays: number[];
  note?: string;
}

/** The person a birthday belongs to (from the family profile). */
export interface Birthday {
  memberId: string;
  name: string;
  dateOfBirth: string;
}

export interface Occurrence {
  /** `member:<id>` for a profile birthday, otherwise the saved date's id. */
  id: string;
  kind: DateKind;
  title: string;
  /** The next day it falls on (today counts). */
  date: string;
  /** Days from today: 0 is today. */
  days: number;
  /** The age turned, or which anniversary it is; undefined for the first year or a one-off. */
  years?: number;
  source: 'member' | 'saved';
  memberId?: string;
  /** The original date. */
  original: string;
  remindDays: number[];
}

/** How far ahead each kind reminds by default (the family can change any of them). */
export const DEFAULT_REMIND_DAYS: Record<DateKind, number[]> = {
  birthday: [7, 1, 0],
  wedding: [30, 14, 7, 1, 0],
  anniversary: [14, 7, 1, 0],
  other: [7, 1, 0],
};

/** The choices offered in the app, in days before. */
export const REMIND_CHOICES = [0, 1, 3, 7, 14, 30] as const;

const MAX_REMIND_DAYS = 60;

/** A clean list: whole numbers from 0 to 60, no duplicates, largest first. */
export const cleanRemindDays = (days: readonly number[]): number[] =>
  [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= MAX_REMIND_DAYS))].sort((a, b) => b - a);

const iso = (y: number, m: number, d: number): string => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The date in a given year. A 29 February is kept on 28 February in years that have no 29th. */
export const inYear = (original: string, year: number): string => {
  const [, m, d] = original.split('-').map(Number);
  return m === 2 && d === 29 && !isLeap(year) ? iso(year, 2, 28) : iso(year, m, d);
};

/** The next day on or after `today` that this date falls on; null for a one-off date that has passed. */
export const nextOccurrence = (original: string, today: string, yearly = true): string | null => {
  if (!isRealDate(original)) return null;
  if (!yearly) return original >= today ? original : null;
  const year = Number(today.slice(0, 4));
  const thisYear = inYear(original, year);
  return thisYear >= today ? thisYear : inYear(original, year + 1);
};

const strip = (name: string) => name.replace(/\s*\(.*\)$/, '');

/** Everything that falls within `horizonDays` of today (default: the next year), soonest first. */
export const upcomingOccurrences = (input: {
  today: string;
  birthdays: readonly Birthday[];
  dates: readonly FamilyDate[];
  /** Reminder days used for members' birthdays. */
  birthdayRemindDays?: readonly number[];
  horizonDays?: number;
}): Occurrence[] => {
  const { today, horizonDays = 366 } = input;
  const out: Occurrence[] = [];
  const add = (o: Omit<Occurrence, 'days' | 'years'> & { yearly: boolean }) => {
    const next = nextOccurrence(o.original, today, o.yearly);
    if (!next) return;
    const days = daysBetween(today, next);
    if (days > horizonDays) return;
    const years = Number(next.slice(0, 4)) - Number(o.original.slice(0, 4));
    const { yearly: _yearly, ...rest } = o;
    out.push({ ...rest, date: next, days, years: o.yearly && years > 0 ? years : undefined });
  };
  const birthdayDays = cleanRemindDays(input.birthdayRemindDays ?? DEFAULT_REMIND_DAYS.birthday);
  for (const b of input.birthdays)
    if (isRealDate(b.dateOfBirth) && b.dateOfBirth <= today)
      add({
        id: `member:${b.memberId}`,
        kind: 'birthday',
        title: strip(b.name),
        date: '',
        source: 'member',
        memberId: b.memberId,
        original: b.dateOfBirth,
        remindDays: birthdayDays,
        yearly: true,
      });
  for (const d of input.dates)
    add({ id: d.id, kind: d.kind, title: d.title, date: '', source: 'saved', original: d.date, remindDays: cleanRemindDays(d.remindDays), yearly: d.yearly });
  return out.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
};

/**
 * Which reminder is due today for something `days` away: the smallest chosen lead time that is still at least `days`.
 * With [7, 1, 0], 7 days out, 5 days out and 3 days out all answer 7 (so a missed day is caught up, once), 1 answers 1,
 * and the day itself answers 0. Null when it is further away than every lead time, or has passed.
 */
export const reminderStage = (days: number, remindDays: readonly number[]): number | null => {
  if (days < 0) return null;
  const fits = remindDays.filter((r) => r >= days);
  return fits.length ? Math.min(...fits) : null;
};

/** "1st", "2nd", "3rd", "10th" (English). */
export const ordinal = (n: number): string => {
  const r = n % 100;
  if (r >= 11 && r <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

interface Countdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** The day itself, from midnight to midnight in the family's time zone. */
  isToday: boolean;
  /** Milliseconds left until it starts (never negative). */
  ms: number;
}

/** The family lives on Phnom Penh time (UTC+7, no daylight saving). */
const PHNOM_PENH_OFFSET = '+07:00';

/** Time left until midnight at the start of `date` (YYYY-MM-DD) in Phnom Penh. Once it has started, today's countdown is zero. */
export const countdownTo = (date: string, nowMs: number): Countdown => {
  const start = Date.parse(`${date}T00:00:00${PHNOM_PENH_OFFSET}`);
  const ms = Math.max(0, start - nowMs);
  const isToday = nowMs >= start && nowMs < start + 86_400_000;
  const total = Math.floor(ms / 1000);
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    isToday,
    ms,
  };
};

/** What falls in one calendar month (month is 1–12), for the calendar: birthdays and saved dates, each with its age or anniversary number. */
export const occurrencesInMonth = (year: number, month: number, birthdays: readonly Birthday[], dates: readonly FamilyDate[]): Occurrence[] => {
  const out: Occurrence[] = [];
  const add = (o: Omit<Occurrence, 'date' | 'days' | 'years'> & { yearly: boolean }) => {
    const first = Number(o.original.slice(0, 4));
    const date = o.yearly ? inYear(o.original, year) : o.original;
    if (!date.startsWith(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-`)) return;
    if (date < o.original) return;
    const { yearly: _yearly, ...rest } = o;
    out.push({ ...rest, date, days: 0, years: o.yearly && year > first ? year - first : undefined });
  };
  for (const b of birthdays)
    if (isRealDate(b.dateOfBirth))
      add({
        id: `member:${b.memberId}`,
        kind: 'birthday',
        title: strip(b.name),
        source: 'member',
        memberId: b.memberId,
        original: b.dateOfBirth,
        remindDays: [],
        yearly: true,
      });
  for (const d of dates)
    if (isRealDate(d.date)) add({ id: d.id, kind: d.kind, title: d.title, source: 'saved', original: d.date, remindDays: d.remindDays, yearly: d.yearly });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
};
