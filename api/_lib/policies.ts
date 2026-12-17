import { randomUUID } from 'node:crypto';
import { isDueDate, isRealDate } from '../../shared/policy.js';
import {
  type AttachmentMeta,
  attachmentInputSchema,
  type Policy,
  type PolicyPayment,
  type PolicyWithPayments,
  policyPaymentInputSchema,
  policySchema,
} from '../../shared/schemas.js';
import type { Expense } from '../../shared/types.js';
import { checkBudget } from './budget.js';
import type { Db, Row } from './db.js';
import { storeFile } from './fileStore.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { upsert } from './models.js';
import { notify } from './push.js';
import { requireUser } from './session.js';

/**
 * Insurance policies that pay into a child's future (Family Board → Plan): the policy, and one row per premium paid.
 * Which premiums are due and when to remind is worked out from these by shared/policy.ts, so nothing here has to be
 * kept in step with the calendar.
 */

const text = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const num = (v: unknown): number | null => (v == null ? null : Number(v));

const toPolicy = (r: Row): Policy => ({
  id: r.id,
  title: r.title,
  provider: text(r.provider),
  policyNumber: text(r.policy_number),
  childId: text(r.child_id),
  premium: Number(r.premium),
  intervalMonths: Number(r.interval_months) as Policy['intervalMonths'],
  firstDueDate: r.first_due_date,
  lastDueDate: text(r.last_due_date),
  payoutAmount: num(r.payout_amount),
  payoutAge: num(r.payout_age),
  payoutDate: text(r.payout_date),
  remind: !!r.remind,
  notes: text(r.notes),
  callNotes: text(r.call_notes),
  payerUsername: text(r.payer_username),
  backupAfterDays: num(r.backup_after_days),
  completedOn: text(r.completed_on),
});

const toAttachment = (r: Row): AttachmentMeta => ({ id: r.id, name: r.name, mime: r.mime, size: Number(r.size) });

const toPayment = (r: Row): PolicyPayment => ({
  dueDate: r.due_date,
  paidOn: text(r.paid_on),
  amount: Number(r.amount),
  paidBy: text(r.paid_by),
  note: text(r.note),
  expenseId: text(r.expense_id),
});

/** Every policy with the premiums paid on it. */
export const loadPolicies = async (db: Db): Promise<PolicyWithPayments[]> => {
  const [policies, payments, files] = await db.batch([
    { text: `SELECT * FROM policies ORDER BY created_at, id` },
    { text: `SELECT * FROM policy_payments ORDER BY due_date` },
    { text: `SELECT id, owner_id, name, mime, size FROM attachments WHERE owner_kind = 'policy' ORDER BY created_at` },
  ]);
  return policies.map((p) => ({
    ...toPolicy(p),
    payments: payments.filter((x) => x.policy_id === p.id).map(toPayment),
    attachments: files.filter((f) => f.owner_id === p.id).map(toAttachment),
  }));
};

const send = async (db: Db, res: Res) => sendJson(res, 200, { policies: await loadPolicies(db) });

/** The signed-in person. */
const start = async (_db: Db, req: Req) => requireUser(req);

const requirePolicy = async (db: Db, id: string): Promise<Policy> => {
  const rows = await db.query(`SELECT * FROM policies WHERE id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'That policy no longer exists', 'unknown_policy');
  return toPolicy(rows[0]);
};

export const getPolicies = async (db: Db, req: Req, res: Res) => {
  await start(db, req);
  await send(db, res);
};

export const putPolicy = async (db: Db, req: Req, res: Res, id: string) => {
  await start(db, req);
  const p = policySchema.parse(req.body);
  if (p.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  for (const [field, value] of [
    ['first due date', p.firstDueDate],
    ['last due date', p.lastDueDate],
    ['payout date', p.payoutDate],
    ['done date', p.completedOn],
  ] as const)
    if (value && !isRealDate(value)) throw new HttpError(400, `The ${field} is not a real date`, 'invalid');
  if (p.lastDueDate && p.lastDueDate < p.firstDueDate) throw new HttpError(400, 'The last premium date is before the first', 'invalid');
  if (p.childId && !(await db.query(`SELECT 1 FROM caregivers WHERE id = $1 AND role = 'Child'`, [p.childId])).length)
    throw new HttpError(400, 'Unknown child', 'unknown_child');
  if (p.payerUsername && !(await db.query(`SELECT 1 FROM users WHERE username = $1`, [p.payerUsername])).length)
    throw new HttpError(400, 'Unknown account', 'unknown_user');
  await db.query(
    `INSERT INTO policies (id, title, provider, policy_number, child_id, premium, interval_months, first_due_date, last_due_date, payout_amount,
       payout_age, payout_date, remind, notes, call_notes, payer_username, backup_after_days, completed_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, provider=EXCLUDED.provider, policy_number=EXCLUDED.policy_number, child_id=EXCLUDED.child_id,
       premium=EXCLUDED.premium, interval_months=EXCLUDED.interval_months, first_due_date=EXCLUDED.first_due_date, last_due_date=EXCLUDED.last_due_date,
       payout_amount=EXCLUDED.payout_amount, payout_age=EXCLUDED.payout_age, payout_date=EXCLUDED.payout_date, remind=EXCLUDED.remind, notes=EXCLUDED.notes, call_notes=EXCLUDED.call_notes,
       payer_username=EXCLUDED.payer_username, backup_after_days=EXCLUDED.backup_after_days, completed_on=EXCLUDED.completed_on`,
    [
      p.id,
      p.title,
      p.provider ?? null,
      p.policyNumber ?? null,
      p.childId ?? null,
      p.premium,
      p.intervalMonths,
      p.firstDueDate,
      p.lastDueDate ?? null,
      p.payoutAmount ?? null,
      p.payoutAge ?? null,
      p.payoutDate ?? null,
      p.remind,
      p.notes ?? null,
      p.callNotes ?? null,
      p.payerUsername ?? null,
      p.backupAfterDays ?? null,
      p.completedOn ?? null,
    ],
  );
  await send(db, res);
};

export const deletePolicy = async (db: Db, req: Req, res: Res, id: string) => {
  await start(db, req);
  await db.query(`DELETE FROM policies WHERE id = $1`, [id]);
  await send(db, res);
};

/**
 * Records a premium as paid. It can be repeated safely (a retry, or both parents tapping at once): there is one row per
 * premium date, and the family is told only the first time.
 */
export const putPayment = async (db: Db, req: Req, res: Res, policyId: string, dueDate: string) => {
  const session = await start(db, req);
  const policy = await requirePolicy(db, policyId);
  const input = policyPaymentInputSchema.parse(req.body);
  if (!isDueDate(policy, dueDate)) throw new HttpError(400, 'That is not a premium date of this policy', 'not_a_due_date');
  if (input.paidOn && !isRealDate(input.paidOn)) throw new HttpError(400, 'The payment date is not a real date', 'invalid');

  const expenseId = input.alsoExpense ? `pol-${policyId}-${dueDate}` : null;
  const rows = await db.query<{ inserted: boolean }>(
    `INSERT INTO policy_payments (policy_id, due_date, paid_on, amount, paid_by, note, expense_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (policy_id, due_date) DO UPDATE SET paid_on = EXCLUDED.paid_on, amount = EXCLUDED.amount, note = EXCLUDED.note,
       expense_id = COALESCE(policy_payments.expense_id, EXCLUDED.expense_id)
     RETURNING (xmax = 0) AS inserted`,
    [policyId, dueDate, input.paidOn ?? null, input.amount, session.name, input.note ?? null, expenseId],
  );

  if (rows[0]?.inserted) {
    if (expenseId) {
      const expense: Expense = {
        id: expenseId,
        title: policy.title,
        amount: input.amount,
        category: 'Bills',
        date: input.paidOn ?? dueDate,
        isSubscription: false,
        currency: 'USD',
      };
      await upsert(db, 'expenses', expense);
      await checkBudget(db);
    }
    await notify(db, {
      kind: 'familyAdded',
      params: { actor: session.name, what: 'payment', title: policy.title, module: 'Board' },
      url: '/board?tab=plan',
      actor: session.username,
      dedupeKey: `policy-paid:${policyId}:${dueDate}`,
    });
  }
  await send(db, res);
};

/** Takes a payment back (recorded against the wrong date, or by mistake), together with the expense it added. */
export const deletePayment = async (db: Db, req: Req, res: Res, policyId: string, dueDate: string) => {
  await start(db, req);
  const rows = await db.query<{ expense_id: string | null }>(`DELETE FROM policy_payments WHERE policy_id = $1 AND due_date = $2 RETURNING expense_id`, [
    policyId,
    dueDate,
  ]);
  if (rows[0]?.expense_id) await db.query(`DELETE FROM expenses WHERE id = $1`, [rows[0].expense_id]);
  await send(db, res);
};

const MAX_FILES = 10;

/** Keeps a file with a policy: its card, the schedule, the contract. */
export const postPolicyAttachment = async (db: Db, req: Req, res: Res, policyId: string) => {
  await start(db, req);
  await requirePolicy(db, policyId);
  const file = attachmentInputSchema.parse(req.body);
  const have = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM attachments WHERE owner_kind = 'policy' AND owner_id = $1`, [policyId]);
  if (Number(have[0]?.n) >= MAX_FILES) throw new HttpError(400, 'Too many files for this policy', 'too_many');
  const mime = /^data:([^;]+);base64,/.exec(file.dataUrl)?.[1] ?? 'application/octet-stream';
  const bytes = Buffer.byteLength(file.dataUrl.slice(file.dataUrl.indexOf(',') + 1), 'base64');
  const id = `att-${randomUUID()}`;
  await db.query(`INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ($1,'policy',$2,$3,$4,$5,$6)`, [
    id,
    policyId,
    file.name,
    mime,
    bytes,
    await storeFile(id, mime, file.dataUrl),
  ]);
  await send(db, res);
};

export const deletePolicyAttachment = async (db: Db, req: Req, res: Res, policyId: string, attachmentId: string) => {
  await start(db, req);
  await db.query(`DELETE FROM attachments WHERE id = $1 AND owner_kind = 'policy' AND owner_id = $2`, [attachmentId, policyId]);
  await send(db, res);
};
