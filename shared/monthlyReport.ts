import { rielOf } from './constants.js';
import { addMonths, parseISODate, toISODate } from './dates.js';
import { lastMonthSameDaysSpent, payments, percentChange } from './spending.js';
import type { Expense } from './types.js';

/**
 * The family's month in numbers, for the monthly PDF report. This is the money part: what was spent, against what, on what and
 * on which days. It is pure (the report's other parts are gathered from the database in api/_lib/monthlyReport.ts), and it
 * counts "spent" the way the rest of the app does (shared/spending.ts: no subscription templates, nothing dated in the future).
 */

export interface ReportMoney {
  /** US dollars (what totals are kept in, riel payments at the rate they were recorded). */
  total: number;
  count: number;
  /** The month before. For a month not over yet it is the same days of that month, so the comparison is fair. */
  previousTotal: number;
  /** Percent change from the month before, when there was something to compare with. */
  changePct: number | null;
  /** The monthly budget and household income, when the family has set them. */
  budget: number | null;
  income: number | null;
  byCategory: { category: string; total: number; share: number }[];
  /** The five largest payments. */
  biggest: { date: string; title: string; category: string; amount: number }[];
  /** Total for each day of the month (index 0 is the 1st). */
  daily: number[];
  /** Payments entered in riel: how many, and the riel paid. */
  riel: { count: number; total: number };
}

const daysIn = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

/** The month before `month` ("2026-10" is "2026-09"). */
export const previousMonth = (month: string): string => toISODate(addMonths(parseISODate(`${month}-01`), -1)).slice(0, 7);

const sum = (rows: readonly { amount: number }[]) => rows.reduce((total, e) => total + e.amount, 0);

export const reportMoney = (expenses: readonly Expense[], month: string, today: string, budget = 0, income = 0): ReportMoney => {
  const inMonth = payments(expenses, today).filter((e) => e.date.startsWith(month));
  const total = sum(inMonth);
  const partial = today.startsWith(month);
  const before = previousMonth(month);
  const previousTotal = partial ? lastMonthSameDaysSpent(expenses, today) : sum(payments(expenses, today).filter((e) => e.date.startsWith(before)));

  const categories = new Map<string, number>();
  for (const e of inMonth) categories.set(e.category, (categories.get(e.category) ?? 0) + e.amount);

  const daily = new Array<number>(daysIn(month)).fill(0);
  for (const e of inMonth) daily[Number(e.date.slice(8, 10)) - 1] += e.amount;

  const inRiel = inMonth.filter((e) => e.currency === 'KHR');
  return {
    total,
    count: inMonth.length,
    previousTotal,
    changePct: percentChange(total, previousTotal) ?? null,
    budget: budget > 0 ? budget : null,
    income: income > 0 ? income : null,
    byCategory: [...categories]
      .map(([category, amount]) => ({ category, total: amount, share: total > 0 ? Math.round((amount / total) * 100) : 0 }))
      .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category)),
    biggest: [...inMonth]
      .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .slice(0, 5)
      .map((e) => ({ date: e.date, title: e.title, category: e.category, amount: e.amount })),
    daily,
    riel: { count: inRiel.length, total: inRiel.reduce((s, e) => s + rielOf(e), 0) },
  };
};
