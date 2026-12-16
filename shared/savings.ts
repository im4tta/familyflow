import { addMonths, parseISODate, toISODate } from './dates.js';
import type { SavingsEntry, SavingsGoal } from './schemas.js';

/**
 * The family's savings: how much each goal holds, what it is aiming at, whether this month's saving has been made, and
 * when to remind. Pure functions; "today" is a YYYY-MM-DD string so the browser, the API and the daily job agree.
 */

type Money = Pick<SavingsEntry, 'amount' | 'date'>;

const cents = (n: number) => Math.round(n * 100) / 100;

export const balanceOf = (entries: Pick<SavingsEntry, 'amount'>[]): number => cents(entries.reduce((sum, e) => sum + e.amount, 0));

/** What went in (net of what came out) during a calendar month, "YYYY-MM". */
export const monthTotal = (entries: Money[], month: string): number =>
  cents(entries.filter((e) => e.date.startsWith(month)).reduce((sum, e) => sum + e.amount, 0));

const monthOf = (day: string) => day.slice(0, 7);
const previousMonth = (month: string) => toISODate(addMonths(parseISODate(`${month}-01`), -1)).slice(0, 7);

/** The planned monthly saving: income × percent for pay-yourself-first, else the amount entered. */
export const plannedMonthly = (goal: Pick<SavingsGoal, 'kind' | 'monthly' | 'income' | 'percent'>): number => {
  if (goal.kind === 'pay_first' && goal.income && goal.percent) return cents((goal.income * goal.percent) / 100);
  return goal.monthly ?? 0;
};

/**
 * The amount to reach: an emergency fund is a number of months of what the family spends (when that is known),
 * everything else the amount entered. Null when there is nothing to aim at.
 */
export const targetOf = (goal: Pick<SavingsGoal, 'kind' | 'target' | 'targetMonths'>, monthlySpending: number | null): number | null => {
  if (goal.kind === 'emergency' && goal.targetMonths && monthlySpending) return cents(goal.targetMonths * monthlySpending);
  return goal.target ?? null;
};

/** How many months of spending the money would cover. */
export const monthsCovered = (balance: number, monthlySpending: number | null): number | null =>
  monthlySpending && monthlySpending > 0 ? Math.round((balance / monthlySpending) * 10) / 10 : null;

/** Whole months from today to a date (at least 1, so "by next week" still means one month's saving). */
const monthsUntil = (today: string, due: string): number => {
  const a = parseISODate(today);
  const b = parseISODate(due);
  return Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()));
};

/** What to put in each month to reach the target by the due date; null without a target, a date, or when already there. */
export const neededPerMonth = (target: number | null, balance: number, dueDate: string | null | undefined, today: string): number | null => {
  if (!target || !dueDate || dueDate <= today || balance >= target) return null;
  return Math.ceil(((target - balance) / monthsUntil(today, dueDate)) * 100) / 100;
};

type MonthState = 'none' | 'paid' | 'upcoming' | 'due' | 'late';

interface MonthStatus {
  state: MonthState;
  planned: number;
  saved: number;
  /** The day of the month money comes in. */
  paydayDay: number;
}

/**
 * Whether this month's saving is made. `due` from payday, `late` three days after, `upcoming` before. A goal with no
 * monthly plan or one that is done has no monthly status.
 */
export const monthStatus = (
  goal: Pick<SavingsGoal, 'kind' | 'monthly' | 'income' | 'percent' | 'paydayDay' | 'completedOn'>,
  entries: Money[],
  today: string,
): MonthStatus => {
  const planned = plannedMonthly(goal);
  const paydayDay = goal.paydayDay ?? 1;
  const saved = Math.max(0, monthTotal(entries, monthOf(today)));
  if (goal.completedOn || planned <= 0) return { state: 'none', planned, saved, paydayDay };
  if (saved >= planned) return { state: 'paid', planned, saved, paydayDay };
  const day = Number(today.slice(8, 10));
  return { state: day < paydayDay ? 'upcoming' : day >= paydayDay + 3 ? 'late' : 'due', planned, saved, paydayDay };
};

/** Months in a row in which the planned saving was made, counting this month once it is made (and last month's run while this month is still open). */
export const monthStreak = (goal: Pick<SavingsGoal, 'kind' | 'monthly' | 'income' | 'percent'>, entries: Money[], today: string): number => {
  const planned = plannedMonthly(goal);
  if (planned <= 0) return 0;
  let month = monthOf(today);
  if (monthTotal(entries, month) < planned) month = previousMonth(month);
  let n = 0;
  while (n < 600 && monthTotal(entries, month) >= planned) {
    n++;
    month = previousMonth(month);
  }
  return n;
};

/** The saving reminders: on payday, then three and seven days after, while this month's saving has not been made. Null otherwise. */
export const savingsReminderStage = (status: MonthStatus, today: string): { key: string; late: number } | null => {
  if (status.state === 'none' || status.state === 'paid' || status.state === 'upcoming') return null;
  const late = Number(today.slice(8, 10)) - status.paydayDay;
  const step = late >= 7 ? 'late7' : late >= 3 ? 'late3' : 'day';
  return { key: `${monthOf(today)}:${step}`, late };
};
