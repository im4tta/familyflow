import { DEFAULT_LOAN_REMIND_DAYS, type Loan, type LoanPayment, loanPaymentSchema, loanReminder, loanSchema, planOf, round } from '../../shared/loans.js';
import type { Db, Row } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireParent } from './session.js';

/**
 * Loans and their payments (shared/loans.ts). Parents only. Every change answers with the whole document, so the app replaces its copy.
 * Loans are not expenses: nothing here touches the expenses table.
 */

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

const toLoan = (r: Row): Loan => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  lender: text(r.lender),
  currency: r.currency,
  principal: Number(r.principal),
  annualRate: num(r.annual_rate),
  termMonths: num(r.term_months),
  startDate: r.start_date,
  paymentAmount: num(r.payment_amount),
  schedule: r.schedule ?? null,
  fees: r.fees ?? [],
  stage: num(r.stage),
  remindDays: (r.remind_days ?? []).map(Number),
  closedOn: text(r.closed_on),
  notes: text(r.notes),
});

const toPayment = (r: Row): LoanPayment => ({
  id: r.id,
  loanId: r.loan_id,
  installmentNo: num(r.installment_no),
  dueDate: text(r.due_date),
  paidOn: text(r.paid_on),
  principal: Number(r.principal),
  interest: Number(r.interest),
  fees: Number(r.fees),
  note: text(r.note),
});

export const loadLoans = async (db: Db): Promise<{ loans: Loan[]; payments: LoanPayment[] }> => {
  const [loans, payments] = await db.batch([
    { text: `SELECT * FROM loans ORDER BY created_at, id` },
    { text: `SELECT * FROM loan_payments ORDER BY loan_id, installment_no NULLS LAST, due_date NULLS LAST, created_at, id` },
  ]);
  return { loans: loans.map(toLoan), payments: payments.map(toPayment) };
};

const send = async (db: Db, res: Res) => sendJson(res, 200, await loadLoans(db));

export const getLoans = async (db: Db, req: Req, res: Res) => {
  await requireParent(req);
  await send(db, res);
};

const upsertLoan = (db: Db, l: Loan, by: string) =>
  db.query(
    `INSERT INTO loans (id, kind, name, lender, currency, principal, annual_rate, term_months, start_date, payment_amount, schedule, fees, stage, remind_days, closed_on, notes, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14::int[],$15,$16,$17)
     ON CONFLICT (id) DO UPDATE SET kind=EXCLUDED.kind, name=EXCLUDED.name, lender=EXCLUDED.lender, currency=EXCLUDED.currency, principal=EXCLUDED.principal,
       annual_rate=EXCLUDED.annual_rate, term_months=EXCLUDED.term_months, start_date=EXCLUDED.start_date, payment_amount=EXCLUDED.payment_amount,
       schedule=EXCLUDED.schedule, fees=EXCLUDED.fees, stage=EXCLUDED.stage, remind_days=EXCLUDED.remind_days, closed_on=EXCLUDED.closed_on,
       notes=EXCLUDED.notes, updated_at=now(), updated_by=EXCLUDED.updated_by`,
    [
      l.id,
      l.kind,
      l.name,
      l.lender || null,
      l.currency,
      l.principal,
      l.annualRate ?? null,
      l.termMonths ?? null,
      l.startDate,
      l.paymentAmount ?? null,
      l.schedule?.length ? JSON.stringify(l.schedule) : null,
      JSON.stringify(l.fees),
      l.stage ?? null,
      l.remindDays,
      l.closedOn || null,
      l.notes || null,
      by,
    ],
  );

export const putLoan = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireParent(req);
  const loan = loanSchema.parse(req.body);
  if (loan.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  // Shortening a loan below the instalments already paid would orphan them.
  const plan = planOf(loan);
  const [highest] = await db.query<{ n: number | null }>(`SELECT max(installment_no) AS n FROM loan_payments WHERE loan_id = $1`, [id]);
  if (plan.length && Number(highest?.n ?? 0) > plan.length) throw new HttpError(400, 'Payments are already recorded beyond that term', 'term_too_short');
  await upsertLoan(db, loan, user.username);
  await send(db, res);
};

export const deleteLoan = async (db: Db, req: Req, res: Res, id: string) => {
  await requireParent(req);
  await db.query(`DELETE FROM loans WHERE id = $1`, [id]);
  await send(db, res);
};

export const putLoanPayment = async (db: Db, req: Req, res: Res, loanId: string, id: string) => {
  const user = await requireParent(req);
  const p = loanPaymentSchema.parse(req.body);
  if (p.id !== id || p.loanId !== loanId) throw new HttpError(400, 'Record id does not match the URL');
  const { loans, payments } = await loadLoans(db);
  const loan = loans.find((l) => l.id === loanId);
  if (!loan) throw new HttpError(404, 'That loan no longer exists');
  const plan = planOf(loan);
  if (p.installmentNo && plan.length && p.installmentNo > plan.length)
    throw new HttpError(400, 'That instalment is not in the schedule', 'no_such_installment');
  const clash = p.installmentNo ? payments.find((x) => x.loanId === loanId && x.installmentNo === p.installmentNo && x.id !== id) : undefined;
  if (clash) throw new HttpError(409, 'That instalment is already recorded', 'conflict');
  // Principal cannot be repaid beyond what is owed (this payment's own earlier amount does not count against it).
  const others = payments.filter((x) => x.loanId === loanId && x.id !== id).reduce((s, x) => s + x.principal, 0);
  if (round(others + p.principal, loan.currency) > loan.principal + 0.005) throw new HttpError(400, 'That is more than is still owed', 'overpaid');
  await db.query(
    `INSERT INTO loan_payments (id, loan_id, installment_no, due_date, paid_on, principal, interest, fees, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (id) DO UPDATE SET installment_no=EXCLUDED.installment_no, due_date=EXCLUDED.due_date, paid_on=EXCLUDED.paid_on, principal=EXCLUDED.principal,
       interest=EXCLUDED.interest, fees=EXCLUDED.fees, note=EXCLUDED.note, updated_by=EXCLUDED.updated_by`,
    [p.id, loanId, p.installmentNo ?? null, p.dueDate || null, p.paidOn || null, p.principal, p.interest, p.fees, p.note || null, user.username],
  );
  await send(db, res);
};

export const deleteLoanPayment = async (db: Db, req: Req, res: Res, loanId: string, id: string) => {
  await requireParent(req);
  await db.query(`DELETE FROM loan_payments WHERE id = $1 AND loan_id = $2`, [id, loanId]);
  await send(db, res);
};

// ---------- reminders ----------

/**
 * Instalment reminders for the parents, for every loan still being repaid: at the lead times chosen for it, on the day, and while an
 * instalment is late. Each reminder has a dedupe key (loan, instalment, stage), so running the job again never repeats one.
 */
export const remindLoans = async (db: Db, today: string): Promise<string[]> => {
  const sent: string[] = [];
  const { loans, payments } = await loadLoans(db);
  for (const loan of loans) {
    const r = loanReminder({ ...loan, remindDays: loan.remindDays.length ? loan.remindDays : DEFAULT_LOAN_REMIND_DAYS }, payments, today);
    if (!r) continue;
    const key = `loan:${loan.id}:${r.due.n}:${r.stage}`;
    const amount = loan.currency === 'KHR' ? `${r.due.payment.toLocaleString('en-US')}៛` : `$${r.due.payment.toFixed(2)}`;
    const ok = await notify(db, {
      kind: r.late ? 'loanOverdue' : 'loanDue',
      params: { title: loan.name, amount, days: r.days, module: 'Loans' },
      url: '/loans',
      dedupeKey: key,
    });
    if (ok) sent.push(key);
  }
  return sent;
};
