import { addMonths, isRealDate, parseISODate, toISODate } from './dates.js';
import type { Policy, PolicyPayment } from './schemas.js';

/**
 * Insurance policies that pay into a child's future (such as an education savings plan): when each premium is due, which ones
 * are paid, when to remind, and when the child reaches the payout age. Every function is pure and takes "today" as a
 * YYYY-MM-DD string, so the browser, the API and the daily reminder job always agree.
 */

/** The date fields a due-date calculation needs. */
type Terms = Pick<Policy, 'firstDueDate' | 'intervalMonths' | 'lastDueDate' | 'completedOn'>;

// Monthly premiums for a century; stops a bad first date from looping forever.
const MAX_DUES = 1200;

const DAY = 86_400_000;

/** Whole days from one date to another (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / DAY);

/**
 * The k-th premium date. Always counted from the first date (not from the previous one), so a policy due on the 31st
 * lands on the last day of shorter months and then goes back to the 31st.
 */
export const dueDateAt = (terms: Pick<Terms, 'firstDueDate' | 'intervalMonths'>, k: number): string =>
  toISODate(addMonths(parseISODate(terms.firstDueDate), k * terms.intervalMonths));

/** Whether `date` is one of the policy's premium dates (so a payment can only be recorded against a real one). */
export const isDueDate = (policy: Terms, date: string): boolean => {
  for (let k = 0; k < MAX_DUES; k++) {
    const due = dueDateAt(policy, k);
    if (due === date) return !policy.lastDueDate || due <= policy.lastDueDate;
    if (due > date) return false;
  }
  return false;
};

/** `done` is a policy the family marked done by hand (paid out, ended); `complete` is every premium up to the last date paid. */
export type PolicyState = 'done' | 'complete' | 'overdue' | 'today' | 'upcoming';

export interface PolicyStatus {
  state: PolicyState;
  /** Dates that passed without a payment, oldest first. */
  overdue: string[];
  /** The date the family should act on: the oldest overdue one, else the next coming up. Null once everything is paid. */
  focus: string | null;
  /** Days from today to `focus` (negative when overdue). */
  focusDays: number | null;
  /** The first unpaid date that is today or later. */
  next: string | null;
}

/** Where a policy stands on `today`, given the dates already paid. */
export const policyStatus = (policy: Terms, payments: Pick<PolicyPayment, 'dueDate'>[], today: string): PolicyStatus => {
  if (policy.completedOn) return { state: 'done', overdue: [], focus: null, focusDays: null, next: null };
  const paid = new Set(payments.map((p) => p.dueDate));
  const overdue: string[] = [];
  let next: string | null = null;
  for (let k = 0; k < MAX_DUES; k++) {
    const due = dueDateAt(policy, k);
    if (policy.lastDueDate && due > policy.lastDueDate) break;
    if (paid.has(due)) continue;
    if (due < today) overdue.push(due);
    else {
      next = due;
      break;
    }
  }
  const focus = overdue[0] ?? next;
  const focusDays = focus ? daysBetween(today, focus) : null;
  const state: PolicyState = !focus ? 'complete' : overdue.length ? 'overdue' : focusDays === 0 ? 'today' : 'upcoming';
  return { state, overdue, focus, focusDays, next };
};

/** Days before a due date on which the family is reminded (the day itself is 0). */
const REMIND_BEFORE = [30, 14, 7, 3, 1, 0] as const;
const OVERDUE_STEPS = [1, 3, 7, 14, 21, 30] as const;

/**
 * Which reminder a due date is at, as a short key, or null when it is too early to remind. A key is reached once and
 * stays until the next one, so a daily job that misses a day still sends each reminder exactly once; after a month
 * overdue the reminder repeats weekly until the payment is recorded.
 */
export const reminderStage = (daysUntilDue: number): string | null => {
  if (daysUntilDue < 0) {
    const late = -daysUntilDue;
    if (late > 30) return `late-w${Math.floor(late / 7)}`;
    return `late-${OVERDUE_STEPS.filter((d) => d <= late).pop()}`;
  }
  const step = [...REMIND_BEFORE].reverse().find((d) => daysUntilDue <= d);
  return step === undefined ? null : `before-${step}`;
};

/** Premium dates still to pay up to the policy's last date, or null when it has no last date (nothing to count towards). */
export const remainingDues = (policy: Terms, payments: Pick<PolicyPayment, 'dueDate'>[]): number | null => {
  if (!policy.lastDueDate) return null;
  const paid = new Set(payments.map((p) => p.dueDate));
  let left = 0;
  for (let k = 0; k < MAX_DUES; k++) {
    const due = dueDateAt(policy, k);
    if (due > policy.lastDueDate) break;
    if (!paid.has(due)) left++;
  }
  return left;
};

export const paidTotal = (payments: Pick<PolicyPayment, 'amount'>[]): number => Math.round(payments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

/** The date the policy pays out: the date typed in, else the child's birthday in the payout year. Null when neither is known. */
export const payoutDateOf = (policy: Pick<Policy, 'payoutDate' | 'payoutAge'>, dateOfBirth?: string | null): string | null => {
  if (policy.payoutDate) return policy.payoutDate;
  if (!policy.payoutAge || !dateOfBirth || !/^\d{4}-\d{2}-\d{2}/.test(dateOfBirth)) return null;
  return toISODate(addMonths(parseISODate(dateOfBirth.slice(0, 10)), policy.payoutAge * 12));
};

/** Days before the payout on which the family is reminded to get ready to claim it. */
const PAYOUT_REMIND_BEFORE = [90, 30, 7, 0] as const;

export const payoutStage = (daysUntilPayout: number): string | null => {
  if (daysUntilPayout < 0) return null;
  const step = [...PAYOUT_REMIND_BEFORE].reverse().find((d) => daysUntilPayout <= d);
  return step === undefined ? null : `payout-${step}`;
};

/** Years, months and days from one date to a later one (all zero when `to` is not later). */
export const spanBetween = (from: string, to: string): { years: number; months: number; days: number } => {
  const a = parseISODate(from);
  const b = parseISODate(to);
  if (b <= a) return { years: 0, months: 0, days: 0 };
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (addMonths(a, months) > b) months--;
  const days = Math.round((b.getTime() - addMonths(a, months).getTime()) / DAY);
  return { years: Math.floor(months / 12), months: months % 12, days };
};

export { isRealDate };

/** US dollars for people: "$5,000", "$152.75". Cents are shown only when there are some. */
export const formatUsd = (amount: number): string =>
  `$${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** What was paid in each calendar year (by the day it was paid, or the premium date when that is not known), newest year first. */
export const yearlyTotals = (payments: Pick<PolicyPayment, 'dueDate' | 'paidOn' | 'amount'>[]): { year: string; total: number; count: number }[] => {
  const years = new Map<string, { total: number; count: number }>();
  for (const p of payments) {
    const year = (p.paidOn ?? p.dueDate).slice(0, 4);
    const row = years.get(year) ?? { total: 0, count: 0 };
    years.set(year, { total: Math.round((row.total + p.amount) * 100) / 100, count: row.count + 1 });
  }
  return [...years].map(([year, v]) => ({ year, ...v })).sort((a, b) => b.year.localeCompare(a.year));
};
