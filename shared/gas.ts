import { addDays } from './dates.js';
import type { Expense } from './types.js';

/**
 * How long a tank lasts: the days between refills, from the dates of the family's Gas expenses. Several payments on one
 * day (a top-up and a bank line for the same fill) count as one refill.
 */

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000;
};

interface RefillStats {
  /** Days since the refill before it, by expense id (missing for the first refill). */
  sincePrevious: Map<string, number>;
  /** Typical days between refills: the median of the last six gaps, so one long trip doesn't skew it. */
  typicalDays?: number;
  /** The last refill date plus the typical gap. */
  nextRefill?: string;
  daysSinceLast?: number;
  /** Fuel spending per day over the gaps measured (US dollars). */
  costPerDay?: number;
  /** Litres used per day, from refills that recorded litres. */
  litersPerDay?: number;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const refillStats = (expenses: Expense[], today: string): RefillStats => {
  const gas = expenses.filter((e) => e.category === 'Gas' && !e.isSubscription && e.date <= today);
  // One entry per day, oldest first, with what was spent and filled that day.
  const days = new Map<string, { ids: string[]; amount: number; liters: number }>();
  for (const e of gas) {
    const d = days.get(e.date) ?? { ids: [], amount: 0, liters: 0 };
    d.ids.push(e.id);
    d.amount += e.amount;
    d.liters += e.liters ?? 0;
    days.set(e.date, d);
  }
  const dates = [...days.keys()].sort();
  const sincePrevious = new Map<string, number>();
  const gaps: { days: number; amount: number; liters: number }[] = [];
  for (let i = 1; i < dates.length; i++) {
    const gap = dayNumber(dates[i]) - dayNumber(dates[i - 1]);
    const previous = days.get(dates[i - 1]);
    for (const id of days.get(dates[i])?.ids ?? []) sincePrevious.set(id, gap);
    // What was bought at the previous refill is what lasted this long.
    if (previous) gaps.push({ days: gap, amount: previous.amount, liters: previous.liters });
  }
  const last = dates[dates.length - 1];
  if (!last) return { sincePrevious };
  const recent = gaps.slice(-6);
  const typicalDays = recent.length ? Math.max(1, Math.round(median(recent.map((g) => g.days)))) : undefined;
  const spanDays = recent.reduce((s, g) => s + g.days, 0);
  const withLiters = recent.filter((g) => g.liters > 0);
  const literDays = withLiters.reduce((s, g) => s + g.days, 0);
  return {
    sincePrevious,
    typicalDays,
    nextRefill: typicalDays ? addDays(last, typicalDays) : undefined,
    daysSinceLast: Math.max(0, dayNumber(today) - dayNumber(last)),
    costPerDay: spanDays ? recent.reduce((s, g) => s + g.amount, 0) / spanDays : undefined,
    litersPerDay: literDays ? withLiters.reduce((s, g) => s + g.liters, 0) / literDays : undefined,
  };
};
