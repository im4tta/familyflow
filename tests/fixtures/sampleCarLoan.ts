import { type LoanPayment, paymentFor, type ScheduleRow } from '../../shared/loans';

/**
 * A made-up car loan for tests: 8,000 borrowed on 2 Feb 2024 at 15% a year, 170 due on the 2nd of each month from March 2024.
 * Interest follows the rule banks print on such schedules: the balance at the yearly rate over 365 days for the days since the
 * last instalment, rounded up to the cent. The last instalment clears what is left.
 */
export const SAMPLE_LOAN_ID = 'car-sample';
export const SAMPLE_PRINCIPAL = 8000;
export const SAMPLE_RATE = 15;
export const SAMPLE_PAYMENT = 170;
const DISBURSED = '2024-02-02';

/** Instalments paid so far in the tests: to 2 Dec 2026, the last one paid a day early. */
export const SAMPLE_PAID_THROUGH = 34;

const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const cents = (n: number) => Math.round(n * 100) / 100;

export const sampleSchedule = (): ScheduleRow[] => {
  const rows: ScheduleRow[] = [];
  let balance = SAMPLE_PRINCIPAL;
  let since = DISBURSED;
  for (let n = 1; balance > 0; n++) {
    const m = 2 + n; // March 2024 is month 3
    const date = `${2024 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}-02`;
    const days = (day(date) - day(since)) / 86_400_000;
    const interest = Math.ceil(((balance * SAMPLE_RATE) / 100 / 365) * days * 100 - 1e-6) / 100;
    const principal = cents(Math.min(balance, SAMPLE_PAYMENT - interest));
    balance = cents(balance - principal);
    rows.push({ n, date, payment: cents(principal + interest), principal, interest, balance });
    since = date;
  }
  return rows;
};

export const samplePayments = (): LoanPayment[] =>
  sampleSchedule()
    .slice(0, SAMPLE_PAID_THROUGH)
    .map((r) => paymentFor(r, SAMPLE_LOAN_ID, r.n === SAMPLE_PAID_THROUGH ? '2026-12-01' : null));
