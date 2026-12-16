import { type Chore, type ChoreRun, choreProblem, type Recurrence, type RunStatus, SNOOZE_MINUTES } from '../../shared/chores.js';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { CHILD_TASK_ACTIONS, isParent } from '../../shared/permissions.js';
import { choreRunActionSchema, choreSchema } from '../../shared/schemas.js';
import type { Db, Row } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { requireParent, requireUser } from './session.js';
import { randomToken } from './token.js';

/**
 * Recurring household tasks and each time one fell due. The schedule rules are in shared/chores.ts; this is where they are saved, where
 * a person marks one done, snoozes it, skips it or hands it to someone else, and what the app shows. The daily/frequent job that
 * creates the runs and sends the reminders is in choreTick.ts; the Telegram buttons are in botChores.ts.
 */

const text = (v: unknown): string | undefined => (v == null || v === '' ? undefined : String(v));
const iso = (v: unknown): string | undefined => (v ? new Date(v as string).toISOString() : undefined);

export const toChore = (r: Row): Chore => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  recurrence: r.recurrence as Recurrence,
  time: r.time,
  startDate: r.start_date,
  endDate: text(r.end_date) ?? null,
  assignees: (r.assignees ?? []) as string[],
  rotate: !!r.rotate,
  remindBefore: Number(r.remind_before),
  active: !!r.active,
  note: text(r.note) ?? null,
  lastDoneOn: text(r.last_done_on) ?? null,
});

export const toRun = (r: Row): ChoreRun => ({
  id: r.id,
  choreId: r.chore_id,
  dueDate: r.due_date,
  assignee: text(r.assignee) ?? null,
  status: r.status as RunStatus,
  doneBy: text(r.done_by) ?? null,
  doneAt: iso(r.done_at) ?? null,
  snoozeUntil: iso(r.snooze_until) ?? null,
});

export const loadChores = async (db: Db): Promise<Chore[]> => (await db.query(`SELECT * FROM chores ORDER BY created_at, id`)).map(toChore);

/** Everything open, and what happened in the last `days` days. */
const loadRuns = async (db: Db, today: string, days = 45): Promise<ChoreRun[]> =>
  (
    await db.query(
      `SELECT * FROM chore_runs WHERE status = 'open' OR due_date >= to_char($1::date - $2::int, 'YYYY-MM-DD') ORDER BY due_date DESC, created_at DESC`,
      [today, days],
    )
  ).map(toRun);

const loadAccounts = async (db: Db) =>
  (await db.query(`SELECT username, name FROM users ORDER BY name`)).map((r) => ({ username: String(r.username), name: String(r.name) }));

const todayOf = (now: Date = new Date()) => toISODate(phnomPenhDate(now));

const sendDoc = async (db: Db, res: Res) => {
  const today = todayOf();
  const [chores, runs, accounts] = await Promise.all([loadChores(db), loadRuns(db, today), loadAccounts(db)]);
  sendJson(res, 200, { today, chores, runs, accounts });
};

export const getChores = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  await sendDoc(db, res);
};

export const putChore = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireParent(req);
  const c = choreSchema.parse(req.body);
  if (c.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  const chore: Chore = { ...c, endDate: c.endDate || null, note: c.note || null, title: c.title.trim() };
  const problem = choreProblem(chore);
  if (problem) throw new HttpError(400, problem, 'invalid');
  const known = new Set((await loadAccounts(db)).map((a) => a.username));
  if (c.assignees.some((a) => !known.has(a))) throw new HttpError(400, 'Unknown person in the list', 'unknown_user');
  await db.query(
    `INSERT INTO chores (id, title, kind, recurrence, time, start_date, end_date, assignees, rotate, remind_before, active, note, created_by)
     VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8::text[],$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, kind=EXCLUDED.kind, recurrence=EXCLUDED.recurrence, time=EXCLUDED.time,
       start_date=EXCLUDED.start_date, end_date=EXCLUDED.end_date, assignees=EXCLUDED.assignees, rotate=EXCLUDED.rotate,
       remind_before=EXCLUDED.remind_before, active=EXCLUDED.active, note=EXCLUDED.note`,
    [
      chore.id,
      chore.title,
      chore.kind,
      JSON.stringify(chore.recurrence),
      chore.time,
      chore.startDate,
      chore.endDate || null,
      chore.assignees,
      chore.rotate,
      chore.remindBefore,
      chore.active,
      chore.note || null,
      user.username,
    ],
  );
  await sendDoc(db, res);
};

export const deleteChore = async (db: Db, req: Req, res: Res, id: string) => {
  await requireParent(req);
  await db.query(`DELETE FROM chores WHERE id = $1`, [id]);
  await sendDoc(db, res);
};

// ---------- what can be done with one time a chore fell due ----------

/** Marks a run done and remembers the day, which "after done" schedules count from. Null if it was not open (done already, or gone). */
export const completeRun = async (db: Db, runId: string, by: string, now: Date = new Date()): Promise<ChoreRun | null> => {
  const [row] = await db.query(
    `UPDATE chore_runs SET status = 'done', done_by = $2, done_at = now(), snooze_until = NULL WHERE id = $1 AND status = 'open' RETURNING *`,
    [runId, by],
  );
  if (!row) return null;
  await db.query(`UPDATE chores SET last_done_on = $2 WHERE id = $1`, [row.chore_id, todayOf(now)]);
  return toRun(row);
};

const skipRun = async (db: Db, runId: string): Promise<ChoreRun | null> => {
  const [row] = await db.query(`UPDATE chore_runs SET status = 'skipped', snooze_until = NULL WHERE id = $1 AND status = 'open' RETURNING *`, [runId]);
  return row ? toRun(row) : null;
};

/** Brings a run that was marked done or skipped back (a tap by mistake). */
const reopenRun = async (db: Db, runId: string): Promise<ChoreRun | null> => {
  const [row] = await db.query(`UPDATE chore_runs SET status = 'open', done_by = NULL, done_at = NULL WHERE id = $1 AND status <> 'open' RETURNING *`, [runId]);
  if (!row) return null;
  // The day it was last done goes back to the day of the one before it (or nothing).
  await db.query(
    `UPDATE chores SET last_done_on = (SELECT max(done_at AT TIME ZONE 'Asia/Phnom_Penh')::date::text FROM chore_runs WHERE chore_id = $1 AND status = 'done')
     WHERE id = $1`,
    [row.chore_id],
  );
  return toRun(row);
};

/** The reminder comes back after `minutes` (the next job run at or after that time sends it). */
export const snoozeRun = async (db: Db, runId: string, minutes = SNOOZE_MINUTES, now: Date = new Date()): Promise<ChoreRun | null> => {
  const [row] = await db.query(`UPDATE chore_runs SET snooze_until = $2 WHERE id = $1 AND status = 'open' RETURNING *`, [
    runId,
    new Date(now.getTime() + minutes * 60_000).toISOString(),
  ]);
  return row ? toRun(row) : null;
};

export const reassignRun = async (db: Db, runId: string, to: string): Promise<ChoreRun | null> => {
  if (!(await db.query(`SELECT 1 FROM users WHERE username = $1`, [to])).length) throw new HttpError(400, 'Unknown person', 'unknown_user');
  const [row] = await db.query(`UPDATE chore_runs SET assignee = $2, snooze_until = NULL WHERE id = $1 AND status = 'open' RETURNING *`, [runId, to]);
  return row ? toRun(row) : null;
};

/** The run for a chore on a day, made if there is none yet (marking a chore done before its reminder has come). */
const ensureRun = async (db: Db, chore: Chore, day: string, assignee: string | null): Promise<ChoreRun> => {
  const [made] = await db.query(
    `INSERT INTO chore_runs (id, chore_id, due_date, assignee) VALUES ($1,$2,$3,$4) ON CONFLICT (chore_id, due_date) DO NOTHING RETURNING *`,
    [randomToken(10), chore.id, day, assignee],
  );
  if (made) return toRun(made);
  const [row] = await db.query(`SELECT * FROM chore_runs WHERE chore_id = $1 AND due_date = $2`, [chore.id, day]);
  return toRun(row);
};

export const postRunAction = async (db: Db, req: Req, res: Res, runId: string) => {
  const user = await requireUser(req);
  const input = choreRunActionSchema.parse(req.body);
  if (!isParent(user.role) && !CHILD_TASK_ACTIONS.includes(input.action))
    throw new HttpError(403, 'This account can only tick a task off or ask to be reminded', 'forbidden');
  const result =
    input.action === 'done'
      ? await completeRun(db, runId, user.username)
      : input.action === 'skip'
        ? await skipRun(db, runId)
        : input.action === 'reopen'
          ? await reopenRun(db, runId)
          : input.action === 'snooze'
            ? await snoozeRun(db, runId, input.minutes)
            : await reassignRun(db, runId, input.to);
  if (!result) throw new HttpError(409, 'That task was already dealt with', 'conflict');
  await sendDoc(db, res);
};

/** "Done" for a chore that has not fallen due yet (or whose reminder has not come): makes today's run and completes it. */
export const postDoNow = async (db: Db, req: Req, res: Res, choreId: string) => {
  const user = await requireUser(req);
  const [row] = await db.query(`SELECT * FROM chores WHERE id = $1`, [choreId]);
  if (!row) throw new HttpError(404, 'Unknown task');
  const chore = toChore(row);
  const today = todayOf();
  // An open run already waiting (from today or an earlier day) is the one that gets done.
  const [open] = await db.query(`SELECT id FROM chore_runs WHERE chore_id = $1 AND status = 'open' ORDER BY due_date LIMIT 1`, [choreId]);
  const run = open ? { id: String(open.id) } : await ensureRun(db, chore, today, user.username);
  if (!(await completeRun(db, run.id, user.username))) throw new HttpError(409, 'That task was already dealt with', 'conflict');
  await sendDoc(db, res);
};
