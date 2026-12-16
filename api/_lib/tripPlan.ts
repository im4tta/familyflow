import { randomUUID } from 'node:crypto';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { reminderStage } from '../../shared/familyDates.js';
import { daysBetween } from '../../shared/policy.js';
import { tripPlanSchema } from '../../shared/schemas.js';
import { defaultPlan, estimate, type TripPlan, taskDue } from '../../shared/tripPlan.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireUser } from './session.js';

/** The Italy trip plan: when to go, what it costs, the visas and the order to do things. One document per trip, saved with a revision number. */

const ID = 'italy';

const people = async (db: Db) =>
  (await db.query(`SELECT id, name, role, dateofbirth FROM caregivers ORDER BY name`)).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    role: r.role as string,
    dateOfBirth: (r.dateofbirth as string) || undefined,
  }));

interface TripPlanDoc {
  plan: TripPlan;
  /** The saved revision; 0 means nothing is saved yet and this is the starting plan. */
  rev: number;
}

const loadTripPlan = async (db: Db, today: string): Promise<TripPlanDoc> => {
  const [row] = await db.query(`SELECT doc, rev FROM trip_plans WHERE id = $1`, [ID]);
  if (row) return { plan: row.doc as TripPlan, rev: Number(row.rev) };
  return { plan: defaultPlan({ people: await people(db), today, newId: randomUUID }), rev: 0 };
};

const todayPP = () => toISODate(phnomPenhDate());

export const getTripPlan = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  sendJson(res, 200, await loadTripPlan(db, todayPP()));
};

export const putTripPlan = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const body = req.body as { plan?: unknown; rev?: unknown };
  const rev = Number(body?.rev);
  if (!Number.isInteger(rev) || rev < 0) throw new HttpError(400, 'Missing revision', 'invalid');
  const plan = tripPlanSchema.parse(body?.plan) as unknown as TripPlan;

  const travellers = new Set(plan.travellers.map((t) => t.id));
  if (plan.childId && !travellers.has(plan.childId)) throw new HttpError(400, 'The child is not one of the travellers', 'invalid');
  if (plan.docs.some((d) => d.travellerId && !travellers.has(d.travellerId)))
    throw new HttpError(400, 'A document belongs to someone who is not travelling', 'invalid');
  if (plan.savingsGoalId && !(await db.query(`SELECT 1 FROM savings_goals WHERE id = $1`, [plan.savingsGoalId])).length)
    throw new HttpError(400, 'Unknown savings goal', 'invalid');

  // Insert the first revision, or replace revision `rev` with `rev + 1`; anything else means someone saved in between.
  const saved =
    rev === 0
      ? await db.query(`INSERT INTO trip_plans (id, doc, rev, updated_by) VALUES ($1, $2::jsonb, 1, $3) ON CONFLICT (id) DO NOTHING RETURNING rev`, [
          ID,
          JSON.stringify(plan),
          user.username,
        ])
      : await db.query(`UPDATE trip_plans SET doc = $2::jsonb, rev = rev + 1, updated_at = now(), updated_by = $3 WHERE id = $1 AND rev = $4 RETURNING rev`, [
          ID,
          JSON.stringify(plan),
          user.username,
          rev,
        ]);
  if (!saved[0]) return sendJson(res, 409, { error: 'The plan was changed by someone else', code: 'conflict', ...(await loadTripPlan(db, todayPP())) });
  sendJson(res, 200, { plan, rev: Number(saved[0].rev) });
};

/**
 * Reminders for the plan's tasks: a week before a task is due and on the day, until the trip starts. Each is recorded under
 * its own key, and a missed day is caught up once (see reminderStage).
 */
export const remindTripTasks = async (db: Db, today: string): Promise<string[]> => {
  const [row] = await db.query(`SELECT doc FROM trip_plans WHERE id = $1`, [ID]);
  if (!row) return [];
  const plan = row.doc as TripPlan;
  const births = new Map((await people(db)).map((p) => [p.id, p.dateOfBirth]));
  const { departure } = estimate(plan, today, (id) => births.get(id));
  if (today > departure) return [];
  const sent: string[] = [];
  for (const task of plan.tasks) {
    if (task.done) continue;
    const due = taskDue(task, departure);
    const days = daysBetween(today, due);
    const stage = reminderStage(days, [7, 0]);
    if (stage === null) continue;
    const id = await notify(db, {
      kind: 'tripTask',
      params: { title: task.title, titleKey: task.key || undefined, days, module: 'Planning' },
      url: '/trip',
      dedupeKey: `trip:${task.id}:${due}:${stage}`,
    });
    if (id) sent.push(`trip:${task.id}:${stage}`);
  }
  return sent;
};
