import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  dueDateAt,
  formatUsd,
  isDueDate,
  isRealDate,
  paidTotal,
  payoutDateOf,
  payoutStage,
  policyStatus,
  remainingDues,
  reminderStage,
  spanBetween,
} from '../shared/policy';

// An education plan: $152.75 every six months from 27 June 2025; the first three are paid.
const terms = { firstDueDate: '2025-06-27', intervalMonths: 6 as const, lastDueDate: null };
const paid = [{ dueDate: '2025-06-27' }, { dueDate: '2025-12-27' }, { dueDate: '2026-06-27' }];

describe('premium dates', () => {
  it('counts every six months from the first date', () => {
    expect([0, 1, 2, 3, 4].map((k) => dueDateAt(terms, k))).toEqual(['2025-06-27', '2025-12-27', '2026-06-27', '2026-12-27', '2027-06-27']);
  });

  it('keeps the day of the month after a short month instead of drifting', () => {
    const monthly = { firstDueDate: '2026-01-31', intervalMonths: 1 as const };
    expect([0, 1, 2, 3].map((k) => dueDateAt(monthly, k))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('knows which dates belong to the schedule', () => {
    expect(isDueDate(terms, '2026-12-27')).toBe(true);
    expect(isDueDate(terms, '2026-12-28')).toBe(false);
    expect(isDueDate(terms, '2025-01-01')).toBe(false);
    expect(isDueDate({ ...terms, lastDueDate: '2026-06-27' }, '2026-12-27')).toBe(false);
  });
});

describe('where a policy stands', () => {
  it('is waiting for 27 December once June is paid', () => {
    const s = policyStatus(terms, paid, '2026-10-09');
    expect(s).toMatchObject({ state: 'upcoming', focus: '2026-12-27', focusDays: 79, next: '2026-12-27', overdue: [] });
  });

  it('is due today on the day itself', () => {
    expect(policyStatus(terms, paid, '2026-12-27')).toMatchObject({ state: 'today', focusDays: 0 });
  });

  it('turns overdue the day after, and keeps pointing at the oldest unpaid date', () => {
    const late = policyStatus(terms, paid, '2027-01-05');
    expect(late).toMatchObject({ state: 'overdue', focus: '2026-12-27', focusDays: -9, overdue: ['2026-12-27'], next: '2027-06-27' });
    const later = policyStatus(terms, paid, '2027-07-01');
    expect(later.overdue).toEqual(['2026-12-27', '2027-06-27']);
    expect(later.focus).toBe('2026-12-27');
  });

  it('recording the late payment moves on to the next date', () => {
    const s = policyStatus(terms, [...paid, { dueDate: '2026-12-27' }], '2027-01-05');
    expect(s).toMatchObject({ state: 'upcoming', focus: '2027-06-27' });
  });

  it('is complete once every premium up to the last date is paid', () => {
    const fixed = { ...terms, lastDueDate: '2026-12-27' };
    expect(policyStatus(fixed, [...paid, { dueDate: '2026-12-27' }], '2027-03-01')).toMatchObject({ state: 'complete', focus: null, focusDays: null });
    expect(remainingDues(fixed, paid)).toBe(1);
    expect(remainingDues(fixed, [...paid, { dueDate: '2026-12-27' }])).toBe(0);
  });

  it('does not count a total towards a term it does not have', () => {
    expect(remainingDues(terms, paid)).toBeNull();
  });
});

describe('reminders', () => {
  it('start 30 days before and move up the stages', () => {
    expect([79, 31].map(reminderStage)).toEqual([null, null]);
    expect([30, 29, 15].map(reminderStage)).toEqual(['before-30', 'before-30', 'before-30']);
    expect([14, 8].map(reminderStage)).toEqual(['before-14', 'before-14']);
    expect([7, 4].map(reminderStage)).toEqual(['before-7', 'before-7']);
    expect([3, 2].map(reminderStage)).toEqual(['before-3', 'before-3']);
    expect(reminderStage(1)).toBe('before-1');
    expect(reminderStage(0)).toBe('before-0');
  });

  it('keep coming once the date has passed, then weekly', () => {
    expect([-1, -2].map(reminderStage)).toEqual(['late-1', 'late-1']);
    expect([-3, -6].map(reminderStage)).toEqual(['late-3', 'late-3']);
    expect(reminderStage(-7)).toBe('late-7');
    expect(reminderStage(-30)).toBe('late-30');
    expect([-31, -34].map(reminderStage)).toEqual(['late-w4', 'late-w4']);
    expect(reminderStage(-38)).toBe('late-w5');
  });

  it('reach a stage once even when the daily job missed days', () => {
    // 20 days out is still in the 30-day stage whether or not day 30 ran.
    expect(reminderStage(20)).toBe(reminderStage(30));
  });
});

describe('payout', () => {
  it('is the child’s birthday in the payout year', () => {
    expect(payoutDateOf({ payoutAge: 15 }, '2023-05-14')).toBe('2038-05-14');
  });

  it('prefers a date typed in, and is unknown without a birthday', () => {
    expect(payoutDateOf({ payoutAge: 15, payoutDate: '2040-01-01' }, '2023-05-14')).toBe('2040-01-01');
    expect(payoutDateOf({ payoutAge: 15 }, null)).toBeNull();
    expect(payoutDateOf({ payoutAge: null }, '2023-05-14')).toBeNull();
  });

  it('reminds 90, 30 and 7 days before and on the day, not after', () => {
    expect([200, 91].map(payoutStage)).toEqual([null, null]);
    expect([90, 60].map(payoutStage)).toEqual(['payout-90', 'payout-90']);
    expect(payoutStage(30)).toBe('payout-30');
    expect(payoutStage(7)).toBe('payout-7');
    expect(payoutStage(0)).toBe('payout-0');
    expect(payoutStage(-1)).toBeNull();
  });
});

describe('helpers', () => {
  it('counts days and spans between dates', () => {
    expect(daysBetween('2026-10-09', '2026-12-27')).toBe(79);
    expect(daysBetween('2026-12-27', '2026-10-09')).toBe(-79);
    expect(spanBetween('2026-10-09', '2038-05-14')).toEqual({ years: 11, months: 7, days: 5 });
    expect(spanBetween('2026-10-09', '2026-10-09')).toEqual({ years: 0, months: 0, days: 0 });
  });

  it('adds up payments to the cent', () => {
    expect(paidTotal([{ amount: 152.75 }, { amount: 152.75 }, { amount: 152.75 }])).toBe(458.25);
  });

  it('writes dollars the way people say them', () => {
    expect(formatUsd(5000)).toBe('$5,000');
    expect(formatUsd(152.75)).toBe('$152.75');
    expect(formatUsd(393.9)).toBe('$393.90');
  });

  it('rejects dates that do not exist', () => {
    expect(isRealDate('2026-12-27')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('27/12/2026')).toBe(false);
  });
});
