import { describe, expect, it } from 'vitest';
import { spendingInsights } from '../shared/insights';
import type { Expense } from '../shared/types';

let n = 0;
const e = (date: string, amount: number, over: Partial<Expense> = {}): Expense => ({
  id: `e${++n}`,
  title: 'Entry',
  amount,
  category: 'Food',
  date,
  isSubscription: false,
  ...over,
});
const kinds = (list: ReturnType<typeof spendingInsights>) => list.map((i) => i.kind);

describe('spending insights', () => {
  it('projects the month from the days so far, against the budget', () => {
    const list = spendingInsights([e('2026-10-02', 50), e('2026-10-08', 30)], '2026-10-10', 300);
    expect(list.find((i) => i.kind === 'pace')).toEqual({ kind: 'pace', projected: 248, budget: 300 });
    // Too early in the month to judge.
    expect(kinds(spendingInsights([e('2026-10-02', 50)], '2026-10-03'))).not.toContain('pace');
  });

  it('names the category that grew most against the same days of last month', () => {
    const list = spendingInsights(
      [e('2026-09-03', 40), e('2026-09-25', 500), e('2026-10-04', 90), e('2026-09-05', 20, { category: 'Toys' }), e('2026-10-05', 22, { category: 'Toys' })],
      '2026-10-10',
    );
    // Food: $90 against $40 (the $500 on 25 Sept is after the same day last month); Toys barely moved.
    expect(list.find((i) => i.kind === 'categoryUp')).toEqual({ kind: 'categoryUp', category: 'Food', now: 90, before: 40 });
  });

  it('flags a payment far above the usual for its category', () => {
    const usual = ['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'].map((d) => e(d, 20, { category: 'Shopping' }));
    const big = e('2026-10-03', 120, { category: 'Shopping', title: 'Aeon Mall' });
    const found = spendingInsights([...usual, big], '2026-10-10').find((i) => i.kind === 'unusual');
    expect(found).toEqual({ kind: 'unusual', expense: big, times: 6 });
    // Without enough history there is no "usual".
    expect(kinds(spendingInsights([...usual.slice(0, 2), big], '2026-10-10'))).not.toContain('unusual');
  });

  it('lists renewals in the coming week, the next gas refill and the next utility bill', () => {
    const list = spendingInsights(
      [
        e('2026-01-12', 12, { isSubscription: true, status: 'Active', frequency: 'Monthly', category: 'Subscription' }),
        e('2026-01-30', 5, { isSubscription: true, status: 'Paused', frequency: 'Monthly', category: 'Subscription' }),
        e('2026-09-01', 20, { category: 'Gas' }),
        e('2026-09-21', 20, { category: 'Gas' }),
        e('2026-07-14', 80, { category: 'Electricity' }),
        e('2026-08-13', 82, { category: 'Electricity' }),
        e('2026-09-12', 79, { category: 'Electricity' }),
      ],
      '2026-10-10',
    );
    expect(list).toContainEqual({ kind: 'renewals', count: 1, total: 12 });
    expect(list).toContainEqual({ kind: 'gasDue', date: '2026-10-11', daysLeft: 1 });
    expect(list).toContainEqual({ kind: 'billDue', category: 'Electricity', date: '2026-10-12' });
  });
});
