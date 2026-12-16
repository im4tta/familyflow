import { daysBetween, type Loan, type LoanCurrency, type LoanPayment, loanState, onMonth, round, type ScheduleRow } from './loans.js';

/**
 * What a loan really costs and where it stands, worked out from the bank's schedule and the payments recorded. Nothing here is stored:
 * it is all derived, so it can never disagree with the schedule.
 */

/** Rounded UP to the smallest unit, which is how banks' printed schedules round their daily interest. */
const ceilTo = (n: number, currency: LoanCurrency): number => (currency === 'KHR' ? Math.ceil(n - 1e-6) : Math.ceil(n * 100 - 1e-6) / 100);

/** The instalment's date: the bank's own, and beyond its schedule the same day of each following month. */
const dateOf = (loan: Loan, plan: readonly ScheduleRow[], n: number): string => plan[n - 1]?.date ?? onMonth(loan.startDate, n - 1);

interface Payoff {
  /** Instalments still to pay, the last one included. */
  count: number;
  interest: number;
  payoffDate: string;
}

/**
 * Pays a balance off the way the bank does: interest each period is the balance at the yearly rate over 365 days for the days since the
 * last instalment, rounded up, and the rest of the instalment repays principal. `extra` is paid with the first instalment, on top of it.
 * The schedule's last instalment clears whatever is left, as a bank's does.
 * Null when the instalment does not even cover the interest, so the loan would never end.
 */
const payOff = (loan: Loan, plan: readonly ScheduleRow[], balance: number, fromN: number, payment: number, extra: number): Payoff | null => {
  const rate = loan.annualRate;
  if (rate === null || rate === undefined || balance <= 0 || payment <= 0) return null;
  let owed = balance;
  let since = fromN > 1 ? dateOf(loan, plan, fromN - 1) : onMonth(loan.startDate, -1);
  let interest = 0;
  for (let n = fromN, k = 0; n < fromN + 720; n++, k++) {
    const date = dateOf(loan, plan, n);
    const due = ceilTo(((owed * rate) / 100 / 365) * daysBetween(since, date), loan.currency);
    interest += due;
    since = date;
    if (payment - due >= owed - (k === 0 ? extra : 0) || n >= plan.length || n === fromN + 719)
      return { count: k + 1, interest: round(interest, loan.currency), payoffDate: date };
    if (payment <= due) return null;
    owed = round(owed - (payment - due) - (k === 0 ? extra : 0), loan.currency);
  }
  return null;
};

interface ExtraPayment {
  /** Instalments saved and the new last date. */
  monthsSaved: number;
  interestSaved: number;
  payoffDate: string;
  /** The same estimate without the extra payment, to compare with. */
  scheduled: Payoff;
}

/** What paying `extra` on top of the next instalment would change, against carrying on as scheduled. Null when it cannot be worked out. */
export const extraPaymentImpact = (loan: Loan, payments: readonly LoanPayment[], today: string, extra: number): ExtraPayment | null => {
  const s = loanState(loan, payments, today);
  const payment = loan.paymentAmount ?? s.monthly;
  if (s.closed || !s.next || !payment || !(extra > 0)) return null;
  const base = payOff(loan, s.plan, s.balance, s.next.n, payment, 0);
  const faster = payOff(loan, s.plan, s.balance, s.next.n, payment, Math.min(extra, s.balance));
  if (!base || !faster) return null;
  return {
    monthsSaved: base.count - faster.count,
    interestSaved: round(base.interest - faster.interest, loan.currency),
    payoffDate: faster.payoffDate,
    scheduled: base,
  };
};

interface YearBreakdown {
  year: string;
  principal: number;
  interest: number;
  payments: number;
  paid: number;
  total: number;
}

interface LoanHealth {
  /** Interest for every 100 borrowed, over the whole loan. */
  costPer100: number;
  /** Interest as a share of everything that is paid back, 0-100. */
  interestShare: number;
  interestLeft: number;
  /** Everything still to pay, interest included. */
  stillToPay: number;
  monthsLeft: number;
  next12: { payments: number; interest: number };
  years: YearBreakdown[];
  /** Instalments paid on or before the due date, and late, among those with a paid date. */
  onTime: { onTime: number; late: number };
  /** The monthly instalment as a share of income, 0-100, when income is known. */
  incomeShare: number | null;
  /** How far the schedule's principal is from the amount borrowed (0 when it adds up). */
  scheduleGap: number;
}

/** Null for a loan without a schedule: there is nothing to work from. */
export const loanHealth = (loan: Loan, payments: readonly LoanPayment[], today: string, monthlyIncome?: number | null): LoanHealth | null => {
  const s = loanState(loan, payments, today);
  if (!s.plan.length) return null;
  const own = payments.filter((p) => p.loanId === loan.id);
  const paidNos = new Set(own.map((p) => p.installmentNo).filter(Boolean));
  const sum = (rows: readonly ScheduleRow[], pick: (r: ScheduleRow) => number) =>
    round(
      rows.reduce((t, r) => t + pick(r), 0),
      loan.currency,
    );
  const totalInterest = sum(s.plan, (r) => r.interest);
  const totalPayments = sum(s.plan, (r) => r.payment);
  const unpaid = s.plan.filter((r) => !paidNos.has(r.n));
  const upcoming = unpaid.slice(0, 12);

  const years = new Map<string, YearBreakdown>();
  for (const r of s.plan) {
    const y = years.get(r.date.slice(0, 4)) ?? { year: r.date.slice(0, 4), principal: 0, interest: 0, payments: 0, paid: 0, total: 0 };
    y.principal += r.principal;
    y.interest += r.interest;
    y.payments += r.payment;
    y.total++;
    if (paidNos.has(r.n)) y.paid++;
    years.set(y.year, y);
  }

  const dated = own.filter((p) => p.paidOn && p.dueDate);
  const late = dated.filter((p) => daysBetween(p.dueDate as string, p.paidOn as string) > 0).length;
  const monthly = loan.paymentAmount ?? s.monthly;

  return {
    costPer100: loan.principal > 0 ? round((totalInterest / loan.principal) * 100, 'USD') : 0,
    interestShare: totalPayments > 0 ? (totalInterest / totalPayments) * 100 : 0,
    interestLeft: sum(unpaid, (r) => r.interest),
    stillToPay: sum(unpaid, (r) => r.payment),
    monthsLeft: unpaid.length,
    next12: { payments: sum(upcoming, (r) => r.payment), interest: sum(upcoming, (r) => r.interest) },
    years: [...years.values()].map((y) => ({
      ...y,
      principal: round(y.principal, loan.currency),
      interest: round(y.interest, loan.currency),
      payments: round(y.payments, loan.currency),
    })),
    onTime: { onTime: dated.length - late, late },
    incomeShare: monthlyIncome && monthly ? (monthly / monthlyIncome) * 100 : null,
    scheduleGap: Math.abs(round(sum(s.plan, (r) => r.principal) - loan.principal, loan.currency)),
  };
};
