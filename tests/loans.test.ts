import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  dueBetween,
  type Loan,
  type LoanPayment,
  loanPaymentSchema,
  loanReminder,
  loanSchema,
  loanState,
  nextDue,
  onMonth,
  paymentFor,
  planOf,
  portfolio,
  regularPayment,
  type ScheduleRow,
} from '../shared/loans';

const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'car',
  kind: 'car',
  name: 'Car loan',
  currency: 'USD',
  principal: 12000,
  annualRate: 8,
  termMonths: 48,
  startDate: '2026-11-05',
  fees: [],
  remindDays: [3, 0],
  ...over,
});
const pay = (n: number, row: ScheduleRow, loanId = 'car'): LoanPayment => ({ ...paymentFor(row, loanId), installmentNo: n });

describe('dates a month apart', () => {
  it('keeps the day of the month, and the last day in a shorter month', () => {
    expect(onMonth('2026-01-31', 0)).toBe('2026-01-31');
    expect(onMonth('2026-01-31', 1)).toBe('2026-02-28');
    expect(onMonth('2026-01-31', 2)).toBe('2026-03-31');
    expect(onMonth('2026-01-31', 3)).toBe('2026-04-30');
    expect(onMonth('2026-11-05', 2)).toBe('2027-01-05');
    expect(onMonth('2024-01-31', 1)).toBe('2024-02-29');
  });
});

describe('a worked-out schedule', () => {
  it('follows the equal-instalment formula and clears the loan', () => {
    expect(regularPayment(12000, 8, 48)).toBeCloseTo(292.96, 2);
    const rows = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });
    expect(rows).toHaveLength(48);
    expect(rows[0]).toMatchObject({ n: 1, date: '2026-11-05', payment: 292.96, interest: 80, principal: 212.96, balance: 11787.04 });
    expect(rows[47].balance).toBe(0);
    expect(rows[47].date).toBe('2030-10-05');
    // every instalment is its interest plus its principal, and the principal adds up to the loan
    for (const r of rows) expect(Math.abs(r.payment - r.interest - r.principal)).toBeLessThan(0.011);
    expect(Math.round(rows.reduce((s, r) => s + r.principal, 0) * 100) / 100).toBe(12000);
  });

  it('handles a loan with no interest', () => {
    const rows = buildSchedule({ principal: 1200, annualRate: 0, termMonths: 12, startDate: '2026-11-01', currency: 'USD' });
    expect(rows.map((r) => r.payment)).toEqual(Array(12).fill(100));
    expect(rows[11].balance).toBe(0);
  });

  it('uses whole riel for a riel loan', () => {
    const rows = buildSchedule({ principal: 40_000_000, annualRate: 9, termMonths: 24, startDate: '2026-11-05', currency: 'KHR' });
    for (const r of rows) {
      expect(Number.isInteger(r.payment)).toBe(true);
      expect(Number.isInteger(r.interest)).toBe(true);
    }
    expect(rows[23].balance).toBe(0);
  });

  it('keeps the bank’s own instalment, and lets the last one absorb the difference', () => {
    const rows = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD', payment: 300 });
    expect(rows[0].payment).toBe(300);
    expect(rows.at(-1)?.balance).toBe(0);
    expect(rows.length).toBeLessThanOrEqual(48);
    expect(rows.at(-1)?.payment).toBeLessThanOrEqual(300 + 0.01);
  });

  it('prefers the bank’s schedule to a calculated one, and has none without figures', () => {
    const bank: ScheduleRow[] = [{ n: 1, date: '2026-11-05', payment: 100, principal: 90, interest: 10, balance: 910 }];
    expect(planOf(loan({ schedule: bank }))).toBe(bank);
    expect(planOf(loan({ annualRate: null }))).toEqual([]);
    expect(planOf(loan({ termMonths: null }))).toEqual([]);
  });
});

describe('where a loan stands', () => {
  const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });

  it('starts untouched, with the first instalment next', () => {
    const s = loanState(loan(), [], '2026-10-30');
    expect(s).toMatchObject({ paidCount: 0, totalCount: 48, balance: 12000, progress: 0, closed: false, monthly: 292.96, payoffDate: '2030-10-05' });
    expect(s.next).toMatchObject({ n: 1, date: '2026-11-05', payment: 292.96, days: 6 });
    expect(s.overdue).toEqual([]);
    expect(s.totalInterest).toBeGreaterThan(2000);
  });

  it('takes paid instalments off the balance, the interest and the fees into the totals', () => {
    const payments = [pay(1, plan[0]), pay(2, plan[1]), { ...pay(3, plan[2]), fees: 5 }];
    const s = loanState(loan(), payments, '2027-02-01');
    expect(s.paidCount).toBe(3);
    expect(s.balance).toBe(plan[2].balance);
    expect(s.principalPaid + s.balance).toBeCloseTo(12000, 2);
    expect(s.interestPaid).toBeCloseTo(plan[0].interest + plan[1].interest + plan[2].interest, 2);
    expect(s.feesPaid).toBe(5);
    expect(s.totalPaid).toBeCloseTo(plan[0].payment + plan[1].payment + plan[2].payment + 5, 2);
    expect(s.next?.n).toBe(4);
    expect(s.progress).toBeGreaterThan(5);
  });

  it('lists the instalments that are past their date and unpaid', () => {
    const s = loanState(loan(), [pay(1, plan[0])], '2027-01-10');
    expect(s.overdue.map((o) => [o.n, o.daysLate])).toEqual([
      [2, 36],
      [3, 5],
    ]);
    expect(s.next).toMatchObject({ n: 2, days: -36 });
  });

  it('an extra payment of principal lowers the balance without using up an instalment', () => {
    const extra: LoanPayment = { id: 'x', loanId: 'car', installmentNo: null, paidOn: '2026-12-01', principal: 1000, interest: 0, fees: 0 };
    const s = loanState(loan(), [pay(1, plan[0]), extra], '2026-12-01');
    expect(s.paidCount).toBe(1);
    expect(s.balance).toBeCloseTo(12000 - plan[0].principal - 1000, 2);
  });

  it('ignores other loans’ payments, and closes when everything is repaid', () => {
    const other = { ...pay(1, plan[0]), loanId: 'house' };
    expect(loanState(loan(), [other], '2026-10-30').paidCount).toBe(0);
    const all = plan.map((r) => pay(r.n, r));
    const done = loanState(loan(), all, '2031-01-01');
    expect(done).toMatchObject({ closed: true, next: null, overdue: [] });
    expect(done.balance).toBeLessThan(0.05);
  });

  it('a loan with a regular amount but no schedule still has instalments to pay', () => {
    const manual = loan({ annualRate: null, termMonths: null, paymentAmount: 250 });
    const s = loanState(manual, [], '2027-01-10');
    expect(s.totalCount).toBeNull();
    expect(s.overdue.map((o) => o.n)).toEqual([1, 2, 3]);
    expect(s.next?.payment).toBe(250);
    expect(loanState(loan({ annualRate: null, termMonths: null }), [], '2027-01-10').next).toBeNull();
  });

  it('a closed loan has nothing due', () => {
    expect(loanState(loan({ closedOn: '2026-12-01' }), [], '2027-01-10')).toMatchObject({ closed: true, next: null, overdue: [] });
  });
});

describe('all the loans together', () => {
  const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });
  const khr = loan({ id: 'moto', name: 'Motorbike', currency: 'KHR', principal: 8_000_000, annualRate: 12, termMonths: 12, startDate: '2026-11-20' });
  const all = [loan(), khr, loan({ id: 'old', closedOn: '2025-01-01' })];

  it('adds up per currency and never mixes riel with dollars; closed loans are left out', () => {
    const totals = portfolio(all, [pay(1, plan[0])], '2026-12-01');
    expect(totals.map((t) => [t.currency, t.loans])).toEqual([
      ['KHR', 1],
      ['USD', 1],
    ]);
    const usd = totals.find((t) => t.currency === 'USD');
    expect(usd?.monthly).toBe(292.96);
    expect(usd?.balance).toBeCloseTo(12000 - plan[0].principal, 2);
    expect(totals.find((t) => t.currency === 'KHR')?.monthly).toBeGreaterThan(700_000);
  });

  it('finds the soonest unpaid instalment, an overdue one first', () => {
    expect(nextDue(all, [], '2026-10-30')?.loan.id).toBe('car');
    expect(nextDue(all, [pay(1, plan[0])], '2026-11-10')?.loan.id).toBe('moto');
    expect(nextDue([], [], '2026-10-30')).toBeNull();
  });
});

describe('instalments in a stretch of dates', () => {
  const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });

  it('lists the unpaid ones that fall in the range', () => {
    expect(dueBetween(loan(), [pay(1, plan[0])], '2026-11-01', '2027-02-28').map((d) => [d.n, d.date])).toEqual([
      [2, '2026-12-05'],
      [3, '2027-01-05'],
      [4, '2027-02-05'],
    ]);
    expect(dueBetween(loan(), [], '2030-11-01', '2031-01-01')).toEqual([]);
    expect(dueBetween(loan({ closedOn: '2026-10-01' }), [], '2026-11-01', '2027-02-28')).toEqual([]);
  });

  it('works for a loan with a regular amount and no schedule', () => {
    const manual = loan({ annualRate: null, termMonths: null, paymentAmount: 250 });
    expect(dueBetween(manual, [], '2026-11-01', '2027-01-31').map((d) => [d.n, d.payment])).toEqual([
      [1, 250],
      [2, 250],
      [3, 250],
    ]);
  });
});

describe('instalment reminders', () => {
  const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });

  it('reminds at the lead times, once each, making up a missed day', () => {
    const at = (day: string, payments: LoanPayment[] = []) => loanReminder(loan(), payments, day);
    expect(at('2026-10-30')).toBeNull();
    expect(at('2026-11-02')).toMatchObject({ stage: 'd3', days: 3, late: false });
    expect(at('2026-11-04')).toMatchObject({ stage: 'd3', days: 1 });
    expect(at('2026-11-05')).toMatchObject({ stage: 'd0', days: 0 });
  });

  it('keeps reminding while late, less often as time goes by', () => {
    const at = (day: string) => loanReminder(loan(), [], day);
    expect(at('2026-11-06')).toMatchObject({ stage: 'late1', late: true, days: 1 });
    expect(at('2026-11-09')).toMatchObject({ stage: 'late3', days: 4 });
    expect(at('2026-11-12')).toMatchObject({ stage: 'late7', days: 7 });
    expect(at('2026-11-20')).toMatchObject({ stage: 'late14', days: 15 });
    expect(at('2027-02-01')).toBeNull();
  });

  it('moves on to the next instalment once one is paid, and stays quiet for a closed loan', () => {
    expect(loanReminder(loan(), [pay(1, plan[0])], '2026-11-06')).toBeNull();
    expect(loanReminder(loan(), [pay(1, plan[0])], '2026-12-04')).toMatchObject({ stage: 'd3', due: { n: 2 } });
    expect(loanReminder(loan({ closedOn: '2026-10-01' }), [], '2026-11-04')).toBeNull();
    expect(loanReminder(loan({ remindDays: [] }), [], '2026-11-04')).toBeNull();
  });
});

describe('what a loan is allowed to hold', () => {
  const ok = loan();
  it('accepts a normal loan and refuses impossible ones', () => {
    expect(loanSchema.safeParse(ok).success).toBe(true);
    expect(loanSchema.safeParse({ ...ok, principal: 0 }).success).toBe(false);
    expect(loanSchema.safeParse({ ...ok, startDate: '2026-02-30' }).success).toBe(false);
    expect(loanSchema.safeParse({ ...ok, annualRate: 140 }).success).toBe(false);
    expect(loanSchema.safeParse({ ...ok, currency: 'EUR' }).success).toBe(false);
    expect(loanSchema.safeParse({ ...ok, currency: 'KHR', principal: 1000.5 }).success).toBe(false);
  });

  it('wants a schedule numbered from 1', () => {
    const row = (n: number): ScheduleRow => ({ n, date: '2026-11-05', payment: 1, principal: 1, interest: 0, balance: 0 });
    expect(loanSchema.safeParse({ ...ok, schedule: [row(1), row(2)] }).success).toBe(true);
    expect(loanSchema.safeParse({ ...ok, schedule: [row(2), row(3)] }).success).toBe(false);
  });

  it('accepts a payment, with an unknown paid date', () => {
    const p = { id: 'p', loanId: 'car', installmentNo: 1, dueDate: '2026-11-05', paidOn: null, principal: 200, interest: 80, fees: 0 };
    expect(loanPaymentSchema.safeParse(p).success).toBe(true);
    expect(loanPaymentSchema.safeParse({ ...p, principal: -1 }).success).toBe(false);
    expect(loanPaymentSchema.safeParse({ ...p, paidOn: '2026-13-01' }).success).toBe(false);
  });
});
