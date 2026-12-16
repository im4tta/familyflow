/**
 * What counts as "spent". One definition for Home, Finance, Explore, the spending insights and the 80% / 100% budget alerts,
 * so the same month never shows two different totals:
 *  - the master row of a subscription is a template, not a payment (each renewal is its own expense row);
 *  - a payment dated after today has not happened yet.
 */
interface Spend {
  amount: number;
  date: string;
  isSubscription?: boolean;
}

export const isSpend = (e: Pick<Spend, 'date' | 'isSubscription'>, today: string): boolean => !e.isSubscription && e.date <= today;

/** Payments made so far: no subscription templates, nothing dated after `today`. */
export const payments = <T extends Spend>(expenses: readonly T[], today: string): T[] => expenses.filter((e) => isSpend(e, today));

/** Total spent in the calendar month of `today`, up to and including `today`. */
export const monthSpent = (expenses: readonly Spend[], today: string): number => {
  const month = today.slice(0, 7);
  return expenses.reduce((sum, e) => (e.date.startsWith(month) && isSpend(e, today) ? sum + e.amount : sum), 0);
};

/** Total spent in the previous calendar month over the same days (1st up to the same day number), a fair comparison early in the month. */
export const lastMonthSameDaysSpent = (expenses: readonly Spend[], today: string): number => {
  const [y, m, d] = today.split('-').map(Number);
  const prev = new Date(y, m - 2, 1);
  const prefix = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
  const lastDay = new Date(y, m - 1, 0).getDate();
  const upTo = Math.min(d, lastDay);
  return expenses.reduce((sum, e) => (!e.isSubscription && e.date.startsWith(prefix) && Number(e.date.slice(8, 10)) <= upTo ? sum + e.amount : sum), 0);
};

/** Percentage change from `before` to `now`, or undefined when there is nothing to compare against. */
export const percentChange = (now: number, before: number): number | undefined => (before > 0 ? Math.round(((now - before) / before) * 100) : undefined);
