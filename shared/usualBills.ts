import { addDays } from './dates.js';
import type { ExpenseCategory } from './types.js';

/**
 * Bills the family pays again and again (the electricity, the internet, the gas) and the day of the month they usually pay each one,
 * worked out from what was actually paid: "Electricity is usually paid around the 12th, about $38". Nothing is typed in; a bill needs
 * three months of history before it is predicted, and one whose day jumps around (more than a few days) is not guessed at.
 * Water bills that carry their own due date are left to their own reminders. Pure; "today" is a YYYY-MM-DD string.
 */

export const USUAL_CATEGORIES: readonly ExpenseCategory[] = ['Electricity', 'Water', 'Gas', 'Bills'];

/** The most recent months looked at, and how many of them must have a payment before a bill counts as regular. */
const WINDOW_DAYS = 400;
const MIN_MONTHS = 3;
/** The typical distance of the payment day from its middle day; more than this and the bill is not regular enough to predict. */
const MAX_SPREAD = 4;
const RECENT_PAYMENTS = 6;

/** What a payment must have to be looked at (an Expense has all of these). */
export interface Payment {
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  isSubscription: boolean;
  currency?: 'USD' | 'KHR';
  riel?: number;
  /** Water bills with a due date have their own reminders. */
  bill?: { dueDate?: string } | null;
}

export interface UsualBill {
  key: string;
  /** As the family last wrote it. */
  title: string;
  category: ExpenseCategory;
  /** The day of the month it is usually paid. */
  day: number;
  /** About how much (US dollars). */
  amount: number;
  currency: 'USD' | 'KHR';
  /** About how much, in riel, when the bills are paid in riel. */
  riel?: number;
  months: number;
  lastPaid: string;
}

const NOISE = new Set([
  'bill',
  'bills',
  'invoice',
  'payment',
  'paid',
  'pay',
  'jan',
  'january',
  'feb',
  'february',
  'mar',
  'march',
  'apr',
  'april',
  'may',
  'jun',
  'june',
  'jul',
  'july',
  'aug',
  'august',
  'sep',
  'sept',
  'september',
  'oct',
  'october',
  'nov',
  'november',
  'dec',
  'december',
  'មករា',
  'កុម្ភៈ',
  'មីនា',
  'មេសា',
  'ឧសភា',
  'មិថុនា',
  'កក្កដា',
  'សីហា',
  'កញ្ញា',
  'តុលា',
  'វិច្ឆិកា',
  'ធ្នូ',
]);

/** Which bill a payment belongs to: its category and its title without months, years, numbers and filler words ("Electricity bill Oct 2026" → electricity). */
export const billKey = (p: Pick<Payment, 'category' | 'title'>): string => {
  const words = p.title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOISE.has(w));
  return `${p.category}|${words.join(' ')}`;
};

const median = (values: number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

const dayOf = (iso: string) => Number(iso.slice(8, 10));
const monthOf = (iso: string) => iso.slice(0, 7);
const validDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso);
const daysIn = (today: string) => new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();

const eligible = (p: Payment, today: string): boolean =>
  USUAL_CATEGORIES.includes(p.category) &&
  !p.isSubscription &&
  !p.bill?.dueDate &&
  validDate(p.date) &&
  p.date <= today &&
  p.date >= addDays(today, -WINDOW_DAYS);

/** The regular bills in what has been paid, soonest day of the month first. */
export const usualBills = (payments: readonly Payment[], today: string): UsualBill[] => {
  const groups = new Map<string, Payment[]>();
  for (const p of payments) if (eligible(p, today)) groups.set(billKey(p), [...(groups.get(billKey(p)) ?? []), p]);

  const out: UsualBill[] = [];
  for (const [key, all] of groups) {
    // One payment a month: the last one (two in a month is a correction or a second meter, not a second bill).
    const byMonth = new Map<string, Payment>();
    for (const p of [...all].sort((a, b) => a.date.localeCompare(b.date))) byMonth.set(monthOf(p.date), p);
    const months = [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (months.length < MIN_MONTHS) continue;
    const days = months.map((p) => dayOf(p.date));
    const day = Math.round(median(days));
    if (median(days.map((d) => Math.abs(d - day))) > MAX_SPREAD) continue;
    const recent = months.slice(-RECENT_PAYMENTS);
    const khr = recent.filter((p) => p.currency === 'KHR');
    const last = months[months.length - 1];
    out.push({
      key,
      title: last.title,
      category: last.category,
      day,
      amount: median(recent.map((p) => p.amount)),
      currency: khr.length * 2 > recent.length ? 'KHR' : 'USD',
      ...(khr.length * 2 > recent.length && khr.every((p) => p.riel) ? { riel: Math.round(median(khr.map((p) => p.riel ?? 0))) } : {}),
      months: months.length,
      lastPaid: last.date,
    });
  }
  return out.sort((a, b) => a.day - b.day || a.title.localeCompare(b.title));
};

type UsualState = 'paid' | 'later' | 'soon' | 'due' | 'late';

/**
 * Where a regular bill stands this month: paid (a payment is recorded this month), later (more than 2 days to its usual day),
 * soon (within 2 days of it, or on it), due (its usual day passed in the last 3 days) or late (longer ago, and still nothing recorded).
 */
export const usualState = (bill: UsualBill, payments: readonly Payment[], today: string): { state: UsualState; days: number } => {
  const day = Math.min(bill.day, daysIn(today));
  const days = day - dayOf(today);
  const paid = payments.some(
    (p) => p.date >= `${monthOf(today)}-01` && p.date <= today && billKey(p) === bill.key && USUAL_CATEGORIES.includes(p.category) && !p.isSubscription,
  );
  if (paid) return { state: 'paid', days };
  return { state: days > 2 ? 'later' : days >= 0 ? 'soon' : days >= -3 ? 'due' : 'late', days };
};

/** The one reminder a regular bill needs now (or none): once when its day is near or has just passed, once more when it is late. */
export const usualReminder = (state: UsualState): 'soon' | 'late' | null => (state === 'soon' || state === 'due' ? 'soon' : state === 'late' ? 'late' : null);

/** "$38.00", or "152,000៛" for a bill paid in riel. */
export const usualAmountText = (bill: Pick<UsualBill, 'amount' | 'currency' | 'riel'>): string =>
  bill.currency === 'KHR' && bill.riel ? `${bill.riel.toLocaleString('en-US')}៛` : `$${bill.amount.toFixed(2)}`;
