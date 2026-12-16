import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { isRealDate } from '../../shared/policy.js';
import { balanceOf } from '../../shared/savings.js';
import { type SavingsEntry, type SavingsGoal, type SavingsGoalWithEntries, savingsEntryInputSchema, savingsGoalSchema } from '../../shared/schemas.js';
import type { Db, Row } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireUser } from './session.js';

/**
 * Savings goals (Family Board → Plan → Savings) and the money put in and taken out of each. How much a goal holds and
 * whether this month's saving is made are worked out from the entries by shared/savings.ts.
 */

const text = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const num = (v: unknown): number | null => (v == null ? null : Number(v));

const toGoal = (r: Row): SavingsGoal => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  childId: text(r.child_id),
  target: num(r.target),
  targetMonths: num(r.target_months),
  monthly: num(r.monthly),
  income: num(r.income),
  percent: num(r.percent),
  paydayDay: num(r.payday_day),
  dueDate: text(r.due_date),
  completedOn: text(r.completed_on),
  remind: !!r.remind,
  note: text(r.note),
});

const toEntry = (r: Row): SavingsEntry => ({ id: r.id, date: r.date, amount: Number(r.amount), by: text(r.added_by), note: text(r.note) });

/**
 * What the family spends in a month, from Finance: the average of the last three complete months that have any
 * expenses (transfers between accounts and the master rows of subscriptions are not spending). Null with no history.
 */
const monthlySpending = async (db: Db, now: Date = new Date()): Promise<number | null> => {
  const today = phnomPenhDate(now);
  const thisMonth = toISODate(new Date(today.getFullYear(), today.getMonth(), 1));
  const from = toISODate(new Date(today.getFullYear(), today.getMonth() - 3, 1));
  const rows = await db.query<{ total: string }>(
    `SELECT sum(amount)::float AS total FROM expenses
     WHERE date >= $1 AND date < $2 AND category <> 'Transfer' AND issubscription IS NOT TRUE
     GROUP BY substr(date, 1, 7)`,
    [from, thisMonth],
  );
  if (!rows.length) return null;
  return Math.round((rows.reduce((sum, r) => sum + Number(r.total), 0) / rows.length) * 100) / 100;
};

export const loadSavings = async (db: Db): Promise<SavingsGoalWithEntries[]> => {
  const [goals, entries] = await db.batch([
    { text: `SELECT * FROM savings_goals ORDER BY created_at, id` },
    { text: `SELECT * FROM savings_entries ORDER BY date, created_at` },
  ]);
  return goals.map((g) => ({ ...toGoal(g), entries: entries.filter((e) => e.goal_id === g.id).map(toEntry) }));
};

const send = async (db: Db, res: Res) => sendJson(res, 200, { goals: await loadSavings(db), monthlySpending: await monthlySpending(db) });

export const getSavings = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  await send(db, res);
};

export const putSavingsGoal = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  const g = savingsGoalSchema.parse(req.body);
  if (g.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  for (const [field, value] of [
    ['due date', g.dueDate],
    ['done date', g.completedOn],
  ] as const)
    if (value && !isRealDate(value)) throw new HttpError(400, `The ${field} is not a real date`, 'invalid');
  if (g.kind === 'pay_first' && !(g.income && g.percent)) throw new HttpError(400, 'Pay yourself first needs an income and a percentage', 'invalid');
  if (g.childId && !(await db.query(`SELECT 1 FROM caregivers WHERE id = $1 AND role = 'Child'`, [g.childId])).length)
    throw new HttpError(400, 'Unknown child', 'unknown_child');
  await db.query(
    `INSERT INTO savings_goals (id, kind, title, child_id, target, target_months, monthly, income, percent, payday_day, due_date, completed_on, remind, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (id) DO UPDATE SET kind=EXCLUDED.kind, title=EXCLUDED.title, child_id=EXCLUDED.child_id, target=EXCLUDED.target,
       target_months=EXCLUDED.target_months, monthly=EXCLUDED.monthly, income=EXCLUDED.income, percent=EXCLUDED.percent,
       payday_day=EXCLUDED.payday_day, due_date=EXCLUDED.due_date, completed_on=EXCLUDED.completed_on, remind=EXCLUDED.remind, note=EXCLUDED.note`,
    [
      g.id,
      g.kind,
      g.title,
      g.childId ?? null,
      g.target ?? null,
      g.targetMonths ?? null,
      g.monthly ?? null,
      g.income ?? null,
      g.percent ?? null,
      g.paydayDay ?? null,
      g.dueDate ?? null,
      g.completedOn ?? null,
      g.remind,
      g.note ?? null,
    ],
  );
  await send(db, res);
};

export const deleteSavingsGoal = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  await db.query(`DELETE FROM savings_goals WHERE id = $1`, [id]);
  await send(db, res);
};

/** Puts money in (or takes it out). Repeating the same entry id changes nothing more, and the family is told only the first time. */
export const putSavingsEntry = async (db: Db, req: Req, res: Res, goalId: string, entryId: string) => {
  const session = await requireUser(req);
  const goal = (await db.query(`SELECT * FROM savings_goals WHERE id = $1`, [goalId]))[0];
  if (!goal) throw new HttpError(404, 'That savings goal no longer exists', 'unknown_goal');
  const e = savingsEntryInputSchema.parse(req.body);
  if (!isRealDate(e.date)) throw new HttpError(400, 'The date is not a real date', 'invalid');
  if (e.date > addDays(toISODate(phnomPenhDate()), 1)) throw new HttpError(400, 'The date is in the future', 'invalid');

  const others = await db.query<{ amount: string }>(`SELECT amount FROM savings_entries WHERE goal_id = $1 AND id <> $2`, [goalId, entryId]);
  if (balanceOf(others.map((r) => ({ amount: Number(r.amount) }))) + e.amount < 0) throw new HttpError(409, 'There is not that much saved', 'insufficient');

  const rows = await db.query<{ inserted: boolean }>(
    `INSERT INTO savings_entries (id, goal_id, date, amount, added_by, note) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (goal_id, id) DO UPDATE SET date = EXCLUDED.date, amount = EXCLUDED.amount, note = EXCLUDED.note
     RETURNING (xmax = 0) AS inserted`,
    [entryId, goalId, e.date, e.amount, session.name, e.note ?? null],
  );
  if (rows[0]?.inserted && e.amount > 0)
    await notify(db, {
      kind: 'familyAdded',
      params: { actor: session.name, what: 'savings', title: goal.title, module: 'Board' },
      url: '/board?tab=plan&view=savings',
      actor: session.username,
      dedupeKey: `savings-added:${goalId}:${entryId}`,
    });
  await send(db, res);
};

export const deleteSavingsEntry = async (db: Db, req: Req, res: Res, goalId: string, entryId: string) => {
  await requireUser(req);
  await db.query(`DELETE FROM savings_entries WHERE goal_id = $1 AND id = $2`, [goalId, entryId]);
  await send(db, res);
};
