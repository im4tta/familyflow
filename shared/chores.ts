import { addDays, isRealDate, parseISODate, toISODate } from './dates.js';

/**
 * Recurring household tasks: bin collection days, cleaning, water delivery, an air-conditioner service, a school run. Pure functions:
 * the server decides what is due today and who is asked, the app shows what is coming and what was done.
 *
 * Two kinds of schedule. A *calendar* schedule (every day, on certain weekdays, on a day of the month, every N weeks) falls on fixed
 * days whether or not the last one was done. An *after done* schedule (every 7 days after it was last done) moves with the person:
 * the water was delivered late, so the next delivery is counted from then.
 */

export type ChoreKind = 'chore' | 'maintenance' | 'supply' | 'school' | 'other';
export const CHORE_KINDS: readonly ChoreKind[] = ['chore', 'maintenance', 'supply', 'school', 'other'];

export type Unit = 'days' | 'weeks' | 'months';

export type Recurrence =
  | { type: 'daily' }
  /** ISO weekdays: 1 = Monday ... 7 = Sunday. */
  | { type: 'weekly'; days: number[] }
  /** A day of the month; the 31st falls on the last day of a shorter month. */
  | { type: 'monthly'; day: number }
  /** Every N days/weeks/months counted from the start date. */
  | { type: 'every'; every: number; unit: Unit }
  /** Every N days/weeks/months after the last time it was done. */
  | { type: 'afterDone'; every: number; unit: Unit };

export interface Chore {
  id: string;
  title: string;
  kind: ChoreKind;
  recurrence: Recurrence;
  /** When in the day to remind, HH:MM (Phnom Penh). */
  time: string;
  /** The first day it can fall on. */
  startDate: string;
  endDate?: string | null;
  /** Usernames of the people who do it. Empty: anyone. */
  assignees: string[];
  /** Take turns: each time it falls due, the next person in the list is asked. */
  rotate: boolean;
  /** Days before it is due to give a heads-up (0: none). */
  remindBefore: number;
  active: boolean;
  note?: string | null;
  /** The last day it was done (YYYY-MM-DD), which "after done" schedules count from. */
  lastDoneOn?: string | null;
}

export type RunStatus = 'open' | 'done' | 'skipped';

/** One time a chore fell due. */
export interface ChoreRun {
  id: string;
  choreId: string;
  dueDate: string;
  assignee: string | null;
  status: RunStatus;
  doneBy?: string | null;
  doneAt?: string | null;
  /** When a snoozed reminder comes back (ISO time). */
  snoozeUntil?: string | null;
}

export const DEFAULT_TIME = '07:00';
export const SNOOZE_MINUTES = 30;

const MAX_EVERY = 365;

const isTime = (v: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** 1 = Monday ... 7 = Sunday. */
export const isoWeekday = (iso: string): number => parseISODate(iso).getDay() || 7;

const daysInMonth = (year: number, month0: number) => new Date(year, month0 + 1, 0).getDate();

const monthIndex = (iso: string): number => {
  const [y, m] = iso.split('-').map(Number);
  return y * 12 + (m - 1);
};

const dayOf = (iso: string): number => Number(iso.slice(8, 10));

/** A recurrence that makes sense: weekdays 1–7, a day of the month 1–31, a step between 1 and a year. */
export const isValidRecurrence = (r: Recurrence): boolean => {
  switch (r.type) {
    case 'daily':
      return true;
    case 'weekly':
      return r.days.length > 0 && r.days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7);
    case 'monthly':
      return Number.isInteger(r.day) && r.day >= 1 && r.day <= 31;
    case 'every':
    case 'afterDone':
      return Number.isInteger(r.every) && r.every >= 1 && r.every <= MAX_EVERY && ['days', 'weeks', 'months'].includes(r.unit);
  }
};

const stepDays = (every: number, unit: Unit) => (unit === 'weeks' ? every * 7 : every);

/** The day that comes `every` units after `iso` (a month step lands on the same day, or the last day of a shorter month). */
const advance = (iso: string, every: number, unit: Unit): string => {
  if (unit !== 'months') return addDays(iso, stepDays(every, unit));
  const d = parseISODate(iso);
  const month = d.getMonth() + every;
  const year = d.getFullYear() + Math.floor(month / 12);
  const m0 = ((month % 12) + 12) % 12;
  return toISODate(new Date(year, m0, Math.min(d.getDate(), daysInMonth(year, m0))));
};

/**
 * Whether a calendar schedule falls on a day. "After done" schedules do not have fixed days: use `dueDate` for them.
 * Days before the start or after the end never count.
 */
export const fallsOn = (c: Pick<Chore, 'recurrence' | 'startDate' | 'endDate'>, date: string): boolean => {
  if (date < c.startDate || (c.endDate && date > c.endDate)) return false;
  const r = c.recurrence;
  switch (r.type) {
    case 'daily':
      return true;
    case 'weekly':
      return r.days.includes(isoWeekday(date));
    case 'monthly': {
      const [y, m] = date.split('-').map(Number);
      return dayOf(date) === Math.min(r.day, daysInMonth(y, m - 1));
    }
    case 'every': {
      if (r.unit === 'months') {
        const [y, m] = date.split('-').map(Number);
        const months = monthIndex(date) - monthIndex(c.startDate);
        return months >= 0 && months % r.every === 0 && dayOf(date) === Math.min(dayOf(c.startDate), daysInMonth(y, m - 1));
      }
      const days = Math.round((parseISODate(date).getTime() - parseISODate(c.startDate).getTime()) / 86_400_000);
      return days >= 0 && days % stepDays(r.every, r.unit) === 0;
    }
    case 'afterDone':
      return false;
  }
};

/**
 * The day an "after done" chore is next due: counted from the last time it was done, or the start date if it never was. Null for
 * calendar schedules and for a chore that has ended.
 */
export const dueDate = (c: Pick<Chore, 'recurrence' | 'startDate' | 'endDate' | 'lastDoneOn'>): string | null => {
  if (c.recurrence.type !== 'afterDone') return null;
  const due = c.lastDoneOn ? advance(c.lastDoneOn, c.recurrence.every, c.recurrence.unit) : c.startDate;
  const day = due < c.startDate ? c.startDate : due;
  return c.endDate && day > c.endDate ? null : day;
};

/**
 * The next day on or after `from` that the chore is due, looking up to a year ahead; null when it never will be (ended, or no
 * schedule falls in that time). For an "after done" chore that is overdue, `from` itself.
 */
export const nextDue = (c: Chore, from: string): string | null => {
  if (!c.active) return null;
  if (c.recurrence.type === 'afterDone') {
    const due = dueDate(c);
    return due && due < from ? from : due;
  }
  for (let i = 0; i <= 366; i++) {
    const day = addDays(from, i);
    if (fallsOn(c, day)) return day;
  }
  return null;
};

/** Whether the chore is due on exactly this day (for an "after done" chore, on or after its due date). */
export const isDueOn = (c: Chore, date: string): boolean => {
  if (!c.active) return false;
  if (c.recurrence.type !== 'afterDone') return fallsOn(c, date);
  const due = dueDate(c);
  return !!due && date >= due;
};

/** Who is asked this time: the next in the list when taking turns (`index` counts how many times it has been due before), else the first. */
export const assigneeFor = (c: Pick<Chore, 'assignees' | 'rotate'>, index: number): string | null =>
  c.assignees.length === 0 ? null : c.assignees[c.rotate ? index % c.assignees.length : 0];

/** Minutes since midnight for HH:MM. */
export const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export const daysUntil = (a: string, b: string): number => Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);

/** A chore that can be saved: a real title, time, start date and schedule, and a heads-up that is not longer than the gap between times. */
export const choreProblem = (c: Chore): string | null => {
  if (!c.title.trim()) return 'A chore needs a name';
  if (!isTime(c.time)) return 'The time must be HH:MM';
  if (!isRealDate(c.startDate)) return 'The start date is not a real date';
  if (c.endDate && (!isRealDate(c.endDate) || c.endDate < c.startDate)) return 'The end date must be a real date after the start';
  if (!isValidRecurrence(c.recurrence)) return 'That schedule is not valid';
  if (c.remindBefore < 0 || c.remindBefore > 30) return 'The heads-up must be between 0 and 30 days';
  return null;
};

// ---------- what the family sees ----------

interface ChoreHealth {
  /** Done in the last 30 days, and how many fell due in that time (done, skipped and still open). */
  done: number;
  total: number;
  /** Open now, and how many of those are from before today. */
  open: number;
  overdue: number;
  /** Share done, 0–100, or null when nothing fell due yet. */
  percent: number | null;
}

/** How the household is doing with its tasks: what share of the last 30 days' tasks was done, and what is open now. */
export const choreHealth = (runs: Pick<ChoreRun, 'dueDate' | 'status'>[], today: string): ChoreHealth => {
  const since = addDays(today, -29);
  const recent = runs.filter((r) => r.dueDate >= since && r.dueDate <= today);
  const done = recent.filter((r) => r.status === 'done').length;
  const open = runs.filter((r) => r.status === 'open');
  return {
    done,
    total: recent.length,
    open: open.length,
    overdue: open.filter((r) => r.dueDate < today).length,
    percent: recent.length ? Math.round((done / recent.length) * 100) : null,
  };
};
