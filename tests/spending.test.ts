import { describe, expect, it } from 'vitest';
import { spendingInsights } from '../shared/insights';
import { isSpend, lastMonthSameDaysSpent, monthSpent, payments, percentChange } from '../shared/spending';
import type { Expense } from '../shared/types';

const e = (id: string, amount: number, date: string, extra: Partial<Expense> = {}): Expense => ({
  id,
  title: id,
  amount,
  category: 'Food',
  date,
  isSubscription: false,
  ...extra,
});
const TODAY = '2026-10-13';

describe('what counts as spent', () => {
  const list = [
    e('a', 10, '2026-10-01'),
    e('b', 20, '2026-10-13'),
    e('future', 500, '2026-10-20'), // not paid yet
    e('master', 99, '2026-10-05', { isSubscription: true }), // template of a subscription
    e('old', 40, '2026-09-10'),
  ];

  it('ignores subscription templates and payments dated after today', () => {
    expect(isSpend(list[0], TODAY)).toBe(true);
    expect(isSpend(list[2], TODAY)).toBe(false);
    expect(isSpend(list[3], TODAY)).toBe(false);
    expect(payments(list, TODAY).map((x) => x.id)).toEqual(['a', 'b', 'old']);
  });

  it('totals the month so far the same way everywhere', () => {
    expect(monthSpent(list, TODAY)).toBe(30);
    expect(monthSpent([], TODAY)).toBe(0);
  });

  it('compares with the same days of last month (including a shorter month)', () => {
    const l = [e('s1', 10, '2026-09-05'), e('s2', 20, '2026-09-13'), e('s3', 70, '2026-09-14'), e('sub', 5, '2026-09-02', { isSubscription: true })];
    expect(lastMonthSameDaysSpent(l, TODAY)).toBe(30);
    // 31 March against 28 February 2026: the whole of February counts.
    expect(lastMonthSameDaysSpent([e('f', 8, '2026-02-28')], '2026-03-31')).toBe(8);
    // January looks back to December of the year before.
    expect(lastMonthSameDaysSpent([e('d', 12, '2025-12-02')], '2026-01-15')).toBe(12);
  });

  it('gives no percentage when there is nothing to compare with', () => {
    expect(percentChange(30, 0)).toBeUndefined();
    expect(percentChange(30, 20)).toBe(50);
    expect(percentChange(10, 20)).toBe(-50);
  });

  it('is the same total the insights work from', () => {
    const pace = spendingInsights([e('a', 100, '2026-10-02'), e('big', 9000, '2026-10-30'), e('m', 900, '2026-10-03', { isSubscription: true })], TODAY).find(
      (i) => i.kind === 'pace',
    );
    // 100 spent in 13 days of a 31-day month
    expect(pace).toMatchObject({ projected: Math.round((100 / 13) * 31) });
  });
});
