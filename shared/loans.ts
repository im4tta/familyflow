import { z } from 'zod';
import { isRealDate, parseISODate, toISODate } from './dates.js';

/**
 * Loans and installments: one model for the house loan, a car loan and anything else the family pays back in instalments. A loan
 * is not an expense (the money is borrowed and repaid, and only the interest and fees are a cost), so loans and their payments
 * live apart from the expenses and are never added into spending.
 *
 * Amounts stay in the loan's own currency (USD in cents, KHR in whole riel); nothing here converts between the two.
 */

export const LOAN_KINDS = ['home', 'car', 'personal', 'other'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];
export const LOAN_CURRENCIES = ['USD', 'KHR'] as const;
export type LoanCurrency = (typeof LOAN_CURRENCIES)[number];

/** The id the house loan gets when the old tracker is brought across (see api/_lib/loans.ts). */
export const HOUSE_LOAN_ID = 'house-loan';

const id = z.string().min(1).max(80);
const money = z.number().min(0).max(100_000_000_000);
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();

/** One instalment of a schedule: what is due on `date`, split into principal and interest, and the principal left after it. */
export const scheduleRowSchema = z.object({
  n: z.number().int().min(1).max(720),
  date,
  payment: money,
  principal: money,
  interest: money,
  balance: money,
});
export type ScheduleRow = z.infer<typeof scheduleRowSchema>;

/** A cost paid up front or along the way that is not part of the instalments (processing fee, valuation, insurance). */
const loanFeeSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  amount: money,
  paid: z.boolean(),
});

export const loanSchema = z
  .object({
    id,
    kind: z.enum(LOAN_KINDS),
    name: z.string().trim().min(1).max(80),
    lender: z.string().max(80).nullish(),
    currency: z.enum(LOAN_CURRENCIES),
    /** The amount borrowed (for the house, the balance the bank's schedule starts from). */
    principal: z.number().positive().max(100_000_000_000),
    /** Yearly interest rate in percent, when it is known. Without it, a schedule can only come from the bank. */
    annualRate: z.number().min(0).max(100).nullish(),
    termMonths: z.number().int().min(1).max(720).nullish(),
    /** The date of the first instalment; the later ones fall on the same day of each month. */
    startDate: date,
    /** The regular instalment, when it is known (otherwise it is worked out from rate and term). */
    paymentAmount: z.number().positive().max(100_000_000_000).nullish(),
    /** The bank's own schedule, when there is one. It is used as given and never recalculated. */
    schedule: z.array(scheduleRowSchema).max(720).nullish(),
    fees: z.array(loanFeeSchema).max(30),
    /** The steps of getting the loan approved and paid out, tracked by the house loan (0 = none done). */
    stage: z.number().int().min(-1).max(20).nullish(),
    /** Days before an instalment is due that the family is reminded (0 = on the day). */
    remindDays: z.array(z.number().int().min(0).max(30)).max(6),
    closedOn: optDate,
    notes: z.string().max(1000).nullish(),
  })
  .refine((l) => !l.schedule?.length || l.schedule.every((r, i) => r.n === i + 1), {
    message: 'The schedule must number its instalments 1, 2, 3…',
    path: ['schedule'],
  })
  .refine((l) => l.currency !== 'KHR' || Number.isInteger(l.principal), { message: 'Riel amounts are whole numbers', path: ['principal'] });
export type Loan = z.infer<typeof loanSchema>;

export const loanPaymentSchema = z.object({
  id,
  loanId: id,
  /** Which instalment of the schedule this pays; empty for an extra payment of principal. */
  installmentNo: z.number().int().min(1).max(720).nullish(),
  dueDate: optDate,
  /** The day it was paid. Empty when it is not known (the old tracker only recorded "paid"). */
  paidOn: optDate,
  principal: money,
  interest: money,
  fees: money,
  note: z.string().max(300).nullish(),
});
export type LoanPayment = z.infer<typeof loanPaymentSchema>;

export const paymentTotal = (p: Pick<LoanPayment, 'principal' | 'interest' | 'fees'>, currency: LoanCurrency): number =>
  round(p.principal + p.interest + p.fees, currency);

// ---------- money and dates ----------

/** USD to the cent, riel to the whole riel. */
export const round = (n: number, currency: LoanCurrency): number => (currency === 'KHR' ? Math.round(n) : Math.round(n * 100) / 100);

const EPSILON = 0.005;

/** The date `k` months after `start`, on the same day of the month (or the last day, in a shorter month). */
export const onMonth = (start: string, k: number): string => {
  const base = parseISODate(start);
  const first = new Date(base.getFullYear(), base.getMonth() + k, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return toISODate(new Date(first.getFullYear(), first.getMonth(), Math.min(base.getDate(), last)));
};

export const daysBetween = (from: string, to: string): number => Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / 86_400_000);

// ---------- schedules ----------

/** The regular instalment of a loan repaid in equal parts: principal, yearly rate in percent, number of months. */
export const regularPayment = (principal: number, annualRate: number, months: number): number => {
  const r = annualRate / 12 / 100;
  return r === 0 ? principal / months : (principal * r * (1 + r) ** months) / ((1 + r) ** months - 1);
};

/**
 * A repayment schedule worked out from the loan's own figures: interest each month on what is still owed, the rest of the
 * instalment pays principal, and the last instalment clears whatever is left. `payment` is the bank's regular instalment when known.
 */
export const buildSchedule = (input: {
  principal: number;
  annualRate: number;
  termMonths: number;
  startDate: string;
  currency: LoanCurrency;
  payment?: number | null;
}): ScheduleRow[] => {
  const { principal, annualRate, termMonths, startDate, currency } = input;
  const r = annualRate / 12 / 100;
  const regular = round(input.payment ?? regularPayment(principal, annualRate, termMonths), currency);
  const rows: ScheduleRow[] = [];
  let balance = principal;
  for (let n = 1; n <= termMonths && balance > EPSILON; n++) {
    const interest = round(balance * r, currency);
    const last = n === termMonths || regular - interest >= balance - EPSILON;
    const payment = last ? round(balance + interest, currency) : regular;
    const paid = round(payment - interest, currency);
    balance = last ? 0 : round(balance - paid, currency);
    rows.push({ n, date: onMonth(startDate, n - 1), payment, principal: paid, interest, balance });
  }
  return rows;
};

/** The schedule of a loan: the bank's own when it has one, otherwise worked out from rate and term, otherwise none. */
export const planOf = (loan: Loan): ScheduleRow[] => {
  if (loan.schedule?.length) return loan.schedule;
  if (loan.annualRate !== null && loan.annualRate !== undefined && loan.termMonths)
    return buildSchedule({
      principal: loan.principal,
      annualRate: loan.annualRate,
      termMonths: loan.termMonths,
      startDate: loan.startDate,
      currency: loan.currency,
      payment: loan.paymentAmount,
    });
  return [];
};

/** The payment a paid instalment is recorded with: the scheduled split, so the totals follow the bank's figures. */
export const paymentFor = (row: ScheduleRow, loanId: string, paidOn: string | null = null): LoanPayment => ({
  id: `${loanId}-${row.n}`,
  loanId,
  installmentNo: row.n,
  dueDate: row.date,
  paidOn,
  principal: row.principal,
  interest: row.interest,
  fees: 0,
});

// ---------- where a loan stands ----------

interface Due {
  n: number;
  date: string;
  payment: number;
}

interface LoanState {
  plan: ScheduleRow[];
  /** Instalments paid, and how many there are in all (null for a loan without a known term). */
  paidCount: number;
  totalCount: number | null;
  principalPaid: number;
  interestPaid: number;
  feesPaid: number;
  totalPaid: number;
  /** What is still owed (principal), never below zero. */
  balance: number;
  /** Share of the principal repaid, 0-100. */
  progress: number;
  /** The first instalment not yet paid, with the days until it is due (negative when late). */
  next: (Due & { days: number }) | null;
  /** Instalments past their date and not paid. */
  overdue: (Due & { daysLate: number })[];
  /** The regular instalment, when there is one. */
  monthly: number | null;
  /** The date the last instalment falls on, by the schedule. */
  payoffDate: string | null;
  /** Everything the whole schedule would cost in interest (null without a schedule). */
  totalInterest: number | null;
  closed: boolean;
}

/** The instalments up to and including the first one beyond `horizon`, for a loan with a regular amount but no schedule. */
const openRows = (loan: Loan, upTo: string): ScheduleRow[] => {
  const amount = loan.paymentAmount ?? 0;
  if (!amount) return [];
  const rows: ScheduleRow[] = [];
  for (let n = 1; n <= 720; n++) {
    const d = onMonth(loan.startDate, n - 1);
    rows.push({ n, date: d, payment: amount, principal: 0, interest: 0, balance: 0 });
    if (d > upTo) break;
  }
  return rows;
};

export const loanState = (loan: Loan, payments: readonly LoanPayment[], today: string): LoanState => {
  const plan = planOf(loan);
  const own = payments.filter((p) => p.loanId === loan.id);
  const sum = (pick: (p: LoanPayment) => number) =>
    round(
      own.reduce((s, p) => s + pick(p), 0),
      loan.currency,
    );
  const principalPaid = sum((p) => p.principal);
  const interestPaid = sum((p) => p.interest);
  const feesPaid = sum((p) => p.fees);
  const balance = Math.max(0, round(loan.principal - principalPaid, loan.currency));
  const paidNos = new Set(own.filter((p) => p.installmentNo).map((p) => p.installmentNo as number));

  const rows = plan.length ? plan : openRows(loan, today);
  const due = (r: ScheduleRow): Due => ({ n: r.n, date: r.date, payment: r.payment });
  const unpaid = rows.filter((r) => !paidNos.has(r.n));
  const overdue = unpaid.filter((r) => r.date < today).map((r) => ({ ...due(r), daysLate: daysBetween(r.date, today) }));
  const first = unpaid[0];
  const closed = !!loan.closedOn || (balance <= EPSILON && own.length > 0) || (plan.length > 0 && unpaid.length === 0);

  return {
    plan,
    paidCount: paidNos.size,
    totalCount: plan.length || loan.termMonths || null,
    principalPaid,
    interestPaid,
    feesPaid,
    totalPaid: round(principalPaid + interestPaid + feesPaid, loan.currency),
    balance,
    progress: Math.min(100, Math.max(0, (principalPaid / loan.principal) * 100)),
    next: first && !closed ? { ...due(first), days: daysBetween(today, first.date) } : null,
    overdue: closed ? [] : overdue,
    monthly: loan.paymentAmount ?? (plan.length ? (plan[Math.min(1, plan.length - 1)]?.payment ?? null) : null),
    payoffDate: plan.length ? plan[plan.length - 1].date : null,
    totalInterest: plan.length
      ? round(
          plan.reduce((s, r) => s + r.interest, 0),
          loan.currency,
        )
      : null,
    closed,
  };
};

/** The instalments of a loan that fall between two dates (both included) and are not paid yet; a closed loan has none. */
export const dueBetween = (loan: Loan, payments: readonly LoanPayment[], from: string, to: string): Due[] => {
  if (loan.closedOn) return [];
  const plan = planOf(loan);
  const rows = plan.length ? plan : openRows(loan, to);
  const paid = new Set(payments.filter((p) => p.loanId === loan.id && p.installmentNo).map((p) => p.installmentNo));
  return rows.filter((r) => !paid.has(r.n) && r.date >= from && r.date <= to).map((r) => ({ n: r.n, date: r.date, payment: r.payment }));
};

// ---------- all the loans together ----------

interface CurrencyTotals {
  currency: LoanCurrency;
  /** The regular instalments of the loans still being repaid, added up. */
  monthly: number;
  balance: number;
  paid: number;
  loans: number;
}

/** Totals per currency, because riel and dollars are never added together. Loans that are closed are left out. */
export const portfolio = (loans: readonly Loan[], payments: readonly LoanPayment[], today: string): CurrencyTotals[] => {
  const out = new Map<LoanCurrency, CurrencyTotals>();
  for (const loan of loans) {
    const s = loanState(loan, payments, today);
    if (s.closed) continue;
    const row = out.get(loan.currency) ?? { currency: loan.currency, monthly: 0, balance: 0, paid: 0, loans: 0 };
    row.monthly = round(row.monthly + (s.monthly ?? 0), loan.currency);
    row.balance = round(row.balance + s.balance, loan.currency);
    row.paid = round(row.paid + s.totalPaid, loan.currency);
    row.loans++;
    out.set(loan.currency, row);
  }
  return [...out.values()].sort((a, b) => a.currency.localeCompare(b.currency));
};

/** The soonest unpaid instalment across all open loans (an overdue one comes first). */
export const nextDue = (loans: readonly Loan[], payments: readonly LoanPayment[], today: string): { loan: Loan; due: Due & { days: number } } | null => {
  let best: { loan: Loan; due: Due & { days: number } } | null = null;
  for (const loan of loans) {
    const s = loanState(loan, payments, today);
    if (s.next && (!best || s.next.date < best.due.date)) best = { loan, due: s.next };
  }
  return best;
};

// ---------- reminders ----------

interface LoanReminder {
  /** Part of the dedupe key. */
  stage: string;
  /** Days until it is due (0 today), or how many days late. */
  days: number;
  late: boolean;
  due: Due;
}

/** How long a late instalment keeps being reminded about. */
const LATE_NAG_DAYS = 30;

/**
 * The reminder for today about a loan's next instalment: at each lead time the family chose (the nearest one reached, so a missed
 * day is made up), and while it is late after 1, 3 and 7 days and then each week. Nothing for a closed loan.
 */
export const loanReminder = (loan: Loan, payments: readonly LoanPayment[], today: string): LoanReminder | null => {
  const s = loanState(loan, payments, today);
  if (s.closed) return null;
  const late = s.overdue[0];
  if (late) {
    if (late.daysLate > LATE_NAG_DAYS) return null;
    const stage = late.daysLate >= 7 ? `late${Math.floor(late.daysLate / 7) * 7}` : late.daysLate >= 3 ? 'late3' : 'late1';
    return { stage, days: late.daysLate, late: true, due: late };
  }
  if (!s.next) return null;
  const reached = [...new Set(loan.remindDays)].filter((d) => s.next && s.next.days <= d).sort((a, b) => a - b);
  return reached.length ? { stage: `d${reached[0]}`, days: s.next.days, late: false, due: s.next } : null;
};

/** When the family has not chosen otherwise: three days before and on the day. */
export const DEFAULT_LOAN_REMIND_DAYS = [3, 0];
