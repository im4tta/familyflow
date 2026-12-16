import { describe, expect, it } from 'vitest';
import {
  balanceOf,
  monthStatus,
  monthStreak,
  monthsCovered,
  monthTotal,
  neededPerMonth,
  plannedMonthly,
  savingsReminderStage,
  targetOf,
} from '../shared/savings';

const e = (date: string, amount: number) => ({ date, amount });

describe('savings goals', () => {
  it('adds up what went in and came out', () => {
    expect(balanceOf([{ amount: 100 }, { amount: 50.25 }, { amount: -20 }])).toBe(130.25);
    expect(monthTotal([e('2026-10-01', 100), e('2026-10-20', 50), e('2026-09-30', 70)], '2026-10')).toBe(150);
  });

  it('works out the monthly saving from income and a percentage for pay yourself first', () => {
    expect(plannedMonthly({ kind: 'pay_first', income: 1500, percent: 20, monthly: null })).toBe(300);
    expect(plannedMonthly({ kind: 'sinking', income: null, percent: null, monthly: 80 })).toBe(80);
    expect(plannedMonthly({ kind: 'custom', income: null, percent: null, monthly: null })).toBe(0);
  });

  it('sets an emergency fund as months of what the family spends, when that is known', () => {
    expect(targetOf({ kind: 'emergency', target: null, targetMonths: 6 }, 800)).toBe(4800);
    expect(targetOf({ kind: 'emergency', target: 3000, targetMonths: null }, 800)).toBe(3000);
    expect(targetOf({ kind: 'emergency', target: null, targetMonths: 6 }, null)).toBeNull();
    expect(targetOf({ kind: 'education', target: 5000, targetMonths: null }, 800)).toBe(5000);
  });

  it('says how many months of spending the money covers', () => {
    expect(monthsCovered(1900, 800)).toBe(2.4);
    expect(monthsCovered(1900, null)).toBeNull();
    expect(monthsCovered(1900, 0)).toBeNull();
  });

  it('works out what to put in each month to reach a target by a date', () => {
    expect(neededPerMonth(1200, 0, '2027-10-09', '2026-10-09')).toBe(100);
    expect(neededPerMonth(1000, 250, '2027-04-09', '2026-10-09')).toBe(125);
    expect(neededPerMonth(1000, 1000, '2027-04-09', '2026-10-09')).toBeNull(); // already there
    expect(neededPerMonth(1000, 0, '2026-10-09', '2026-10-09')).toBeNull(); // no time left
    expect(neededPerMonth(null, 0, '2027-04-09', '2026-10-09')).toBeNull();
    expect(neededPerMonth(500, 0, '2026-10-20', '2026-10-09')).toBe(500); // within the month: all of it, now
  });
});

describe('this month’s saving', () => {
  const goal = { kind: 'pay_first' as const, income: 1000, percent: 10, monthly: null, paydayDay: 5, completedOn: null };

  it('is upcoming before payday, due on it, late three days after, paid once it is made', () => {
    expect(monthStatus(goal, [], '2026-10-04').state).toBe('upcoming');
    expect(monthStatus(goal, [], '2026-10-05').state).toBe('due');
    expect(monthStatus(goal, [], '2026-10-07').state).toBe('due');
    expect(monthStatus(goal, [], '2026-10-08').state).toBe('late');
    expect(monthStatus(goal, [e('2026-10-05', 100)], '2026-10-08')).toMatchObject({ state: 'paid', planned: 100, saved: 100 });
    // Part of it does not count as paid
    expect(monthStatus(goal, [e('2026-10-05', 60)], '2026-10-08')).toMatchObject({ state: 'late', saved: 60 });
  });

  it('has no monthly status without a plan, or once the goal is done', () => {
    expect(monthStatus({ ...goal, income: null, percent: null }, [], '2026-10-08').state).toBe('none');
    expect(monthStatus({ ...goal, completedOn: '2026-09-01' }, [], '2026-10-08').state).toBe('none');
  });

  it('counts months in a row, keeping last month’s run alive while this month is open', () => {
    const entries = [e('2026-07-05', 100), e('2026-08-05', 100), e('2026-09-05', 100)];
    expect(monthStreak(goal, entries, '2026-10-02')).toBe(3);
    expect(monthStreak(goal, [...entries, e('2026-10-05', 100)], '2026-10-06')).toBe(4);
    expect(monthStreak(goal, [e('2026-07-05', 100), e('2026-09-05', 100)], '2026-10-02')).toBe(1);
    expect(monthStreak({ ...goal, income: null, percent: null }, entries, '2026-10-02')).toBe(0);
  });

  it('reminds on payday and again at three and seven days, once each month, until it is saved', () => {
    const at = (day: string, entries: { date: string; amount: number }[] = []) => savingsReminderStage(monthStatus(goal, entries, day), day);
    expect(at('2026-10-04')).toBeNull();
    expect(at('2026-10-05')).toEqual({ key: '2026-10:day', late: 0 });
    expect(at('2026-10-06')).toEqual({ key: '2026-10:day', late: 1 });
    expect(at('2026-10-08')).toEqual({ key: '2026-10:late3', late: 3 });
    expect(at('2026-10-12')).toEqual({ key: '2026-10:late7', late: 7 });
    expect(at('2026-10-12', [e('2026-10-10', 100)])).toBeNull();
  });
});
