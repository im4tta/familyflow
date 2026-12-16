import { describe, expect, it } from 'vitest';
import { extraPaymentImpact, loanHealth } from '../shared/loanHealth';
import { type Loan, paymentFor } from '../shared/loans';
import { SAMPLE_LOAN_ID, SAMPLE_PAYMENT, SAMPLE_PRINCIPAL, SAMPLE_RATE, samplePayments, sampleSchedule } from './fixtures/sampleCarLoan';

const schedule = sampleSchedule();
const car: Loan = {
  id: SAMPLE_LOAN_ID,
  kind: 'car',
  name: 'Family car',
  lender: 'Sample Bank',
  currency: 'USD',
  principal: SAMPLE_PRINCIPAL,
  annualRate: SAMPLE_RATE,
  termMonths: 72,
  startDate: '2024-03-02',
  paymentAmount: SAMPLE_PAYMENT,
  schedule,
  fees: [],
  stage: null,
  remindDays: [3, 0],
  closedOn: null,
  notes: null,
};
const TODAY = '2026-12-11';
const paid = samplePayments();
const cents = (n: number) => Math.round(n * 100) / 100;

describe('loan health: the car loan', () => {
  it('adds up the schedule and what it costs', () => {
    const h = loanHealth(car, paid, TODAY);
    expect(h).not.toBeNull();
    if (!h) return;
    expect(h.scheduleGap).toBe(0);
    // 4,142.02 interest on 8,000 borrowed
    expect(h.costPer100).toBe(51.78);
    expect(cents(h.interestShare)).toBe(34.11);
    expect(h.monthsLeft).toBe(38);
    // what is left is the schedule from #35 on
    const left = schedule.slice(34);
    expect(h.stillToPay).toBe(cents(left.reduce((t, r) => t + r.payment, 0)));
    expect(h.interestLeft).toBe(cents(left.reduce((t, r) => t + r.interest, 0)));
    expect(h.next12.payments).toBe(cents(left.slice(0, 12).reduce((t, r) => t + r.payment, 0)));
    expect(h.years.map((y) => y.year)).toEqual(['2024', '2025', '2026', '2027', '2028', '2029', '2030']);
    expect(h.years[2]).toMatchObject({ paid: 12, total: 12 });
    expect(h.years[3]).toMatchObject({ paid: 0, total: 12 });
    expect(h.incomeShare).toBeNull();
    expect(loanHealth(car, paid, TODAY, 1700)?.incomeShare).toBe(10);
  });

  it('counts only payments that have both dates when judging punctuality', () => {
    const h = loanHealth(car, paid, TODAY);
    // only #34 has a paid date (1 Dec for 2 Dec): on time
    expect(h?.onTime).toEqual({ onTime: 1, late: 0 });
    const late = [...paid.slice(0, 33), paymentFor(schedule[33], SAMPLE_LOAN_ID, '2026-12-05')];
    expect(loanHealth(car, late, TODAY)?.onTime).toEqual({ onTime: 0, late: 1 });
  });

  it('flags a schedule that does not add up to the amount borrowed', () => {
    expect(loanHealth({ ...car, principal: SAMPLE_PRINCIPAL + 100 }, paid, TODAY)?.scheduleGap).toBe(100);
  });

  it('has nothing to say about a loan without a schedule', () => {
    expect(loanHealth({ ...car, schedule: null, annualRate: null, termMonths: null }, [], TODAY)).toBeNull();
  });
});

describe('loan health: paying extra', () => {
  it('reproduces the remaining schedule when nothing extra is paid (same interest rule, to the cent)', () => {
    const r = extraPaymentImpact(car, paid, TODAY, 0.01);
    expect(r).not.toBeNull();
    if (!r) return;
    const left = schedule.slice(34);
    expect(r.scheduled.count).toBe(left.length);
    expect(r.scheduled.payoffDate).toBe('2030-02-02');
    expect(Math.abs(r.scheduled.interest - cents(left.reduce((t, x) => t + x.interest, 0)))).toBeLessThanOrEqual(0.02);
  });

  it('also reproduces it from the first instalment on', () => {
    const r = extraPaymentImpact(car, [paymentFor(schedule[0], SAMPLE_LOAN_ID)], '2024-03-03', 0.01);
    expect(r?.scheduled.count).toBe(71);
    expect(Math.abs((r?.scheduled.interest ?? 0) - cents(schedule.slice(1).reduce((t, x) => t + x.interest, 0)))).toBeLessThanOrEqual(0.05);
  });

  it('saves more the more is paid, and shortens the loan', () => {
    const small = extraPaymentImpact(car, paid, TODAY, 500);
    const big = extraPaymentImpact(car, paid, TODAY, 1500);
    expect(small?.interestSaved).toBeGreaterThan(0);
    expect(big?.interestSaved).toBeGreaterThan(small?.interestSaved ?? 0);
    expect(big?.monthsSaved).toBeGreaterThan(small?.monthsSaved ?? 0);
    expect((big?.payoffDate ?? '9') < '2030-02-02').toBe(true);
  });

  it('paying everything off with the next instalment leaves only the next period’s interest', () => {
    const owed = SAMPLE_PRINCIPAL - paid.reduce((t, p) => t + p.principal, 0);
    const r = extraPaymentImpact(car, paid, TODAY, owed + 500);
    expect(r?.monthsSaved).toBe(37);
    expect(r?.payoffDate).toBe('2027-01-02');
    // only #35's interest is still paid
    expect(Math.abs(cents((r?.scheduled.interest ?? 0) - (r?.interestSaved ?? 0)) - schedule[34].interest)).toBeLessThanOrEqual(0.02);
  });

  it('gives nothing for a closed loan, no extra, or a loan with no rate', () => {
    expect(extraPaymentImpact(car, paid, TODAY, 0)).toBeNull();
    expect(extraPaymentImpact({ ...car, closedOn: '2026-12-01' }, paid, TODAY, 100)).toBeNull();
    expect(extraPaymentImpact({ ...car, annualRate: null }, paid, TODAY, 100)).toBeNull();
  });
});
