import { assigneeFor, type ChoreRun, dueDate, fallsOn, isDueOn, minutesOf } from '../../shared/chores.js';
import { addDays, phnomPenhDate, phnomPenhMinutes, toISODate } from '../../shared/dates.js';
import { sendRunReminder } from './botChores.js';
import { loadChores, toRun } from './chores.js';
import type { Db } from './db.js';
import { notify } from './push.js';
import { randomToken } from './token.js';

/**
 * The job that turns recurring tasks into reminders. Safe to run as often as you like (every minute, every 10 minutes, once a day):
 * what it did before is remembered, so nothing is made or sent twice.
 *
 *  - A task that falls due today gets a run, and its person is asked (push, the inbox, and a Telegram message with buttons).
 *  - A heads-up goes out a few days before, if the task asks for one.
 *  - An open task is asked about again after 1 and after 3 days.
 *  - A snoozed task comes back once its time has passed.
 *
 * Tasks have a time of day. When the job runs often, a task is made at that time; when it runs once a day (Vercel's free plan) there is
 * no later run to wait for, so the whole day's tasks are made at the one run instead of never.
 */

/** A gap this long between two runs means the job only runs now and then. */
const SPARSE_MINUTES = 180;
const LATE_DAYS = [1, 3];

interface TickResult {
  created: string[];
  headsUp: string[];
  late: string[];
  snoozed: string[];
}

/** Remembers this run and says how long ago the last one was (null the first time). */
const markTick = async (db: Db, now: Date): Promise<number | null> => {
  const [prev] = await db.query<{ value: string }>(`SELECT value FROM schema_meta WHERE key = 'chore_tick'`);
  await db.query(`INSERT INTO schema_meta (key, value) VALUES ('chore_tick', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [now.toISOString()]);
  const gap = prev ? Math.max(0, Math.round((now.getTime() - Date.parse(prev.value)) / 60_000)) : null;
  // The last gap is kept so the bot can say honestly when a snooze will come back.
  if (gap !== null)
    await db.query(`INSERT INTO schema_meta (key, value) VALUES ('chore_tick_gap', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [String(gap)]);
  return gap;
};

export const runChoreTick = async (db: Db, now: Date = new Date()): Promise<TickResult> => {
  const today = toISODate(phnomPenhDate(now));
  const minutes = phnomPenhMinutes(now);
  const gap = await markTick(db, now);
  const sparse = gap === null || gap > SPARSE_MINUTES;
  const out: TickResult = { created: [], headsUp: [], late: [], snoozed: [] };

  const chores = (await loadChores(db)).filter((c) => c.active);
  const counts = new Map(
    (await db.query<{ chore_id: string; n: number }>(`SELECT chore_id, count(*)::int AS n FROM chore_runs GROUP BY chore_id`)).map((r) => [
      r.chore_id,
      Number(r.n),
    ]),
  );
  const open = (await db.query(`SELECT * FROM chore_runs WHERE status = 'open'`)).map(toRun);
  const byId = new Map(chores.map((c) => [c.id, c]));

  for (const c of chores) {
    const turn = counts.get(c.id) ?? 0;
    const assignee = assigneeFor(c, turn);

    // Falls due today: make the run and ask.
    const waiting = open.some((r) => r.choreId === c.id && (c.recurrence.type === 'afterDone' || r.dueDate === today));
    if (isDueOn(c, today) && !waiting && (sparse || minutesOf(c.time) <= minutes)) {
      const [row] = await db.query(
        `INSERT INTO chore_runs (id, chore_id, due_date, assignee) VALUES ($1,$2,$3,$4) ON CONFLICT (chore_id, due_date) DO NOTHING RETURNING *`,
        [randomToken(10), c.id, today, assignee],
      );
      if (row) {
        const run = toRun(row);
        open.push(run);
        out.created.push(run.id);
        await notify(db, {
          kind: 'choreDue',
          params: { title: c.title, module: 'Chores' },
          url: '/chores',
          audience: assignee,
          dedupeKey: `chore:${run.id}`,
          telegram: false,
        });
        await sendRunReminder(db, run, c);
      }
    }

    // A heads-up some days before.
    if (c.remindBefore > 0) {
      const day = addDays(today, c.remindBefore);
      const due = c.recurrence.type === 'afterDone' ? dueDate(c) : fallsOn(c, day) ? day : null;
      if (due === day) {
        const id = await notify(db, {
          kind: 'choreSoon',
          params: { title: c.title, days: c.remindBefore, module: 'Chores' },
          url: '/chores',
          audience: assignee,
          dedupeKey: `chore-soon:${c.id}:${day}`,
        });
        if (id) out.headsUp.push(`${c.id}:${day}`);
      }
    }
  }

  // Still open from an earlier day: asked again after 1 and after 3 days.
  for (const run of open) {
    const chore = byId.get(run.choreId);
    if (!chore || run.dueDate >= today) continue;
    const days = Math.round((Date.parse(today) - Date.parse(run.dueDate)) / 86_400_000);
    if (!LATE_DAYS.includes(days)) continue;
    const id = await notify(db, {
      kind: 'choreOverdue',
      params: { title: chore.title, days, module: 'Chores' },
      url: '/chores',
      audience: run.assignee,
      dedupeKey: `chore-late:${run.id}:${days}`,
      telegram: false,
    });
    if (id) {
      out.late.push(`${run.id}:${days}`);
      await sendRunReminder(db, run, chore, { late: days });
    }
  }

  // Snoozed: back once the time has passed. Claimed in the same statement, so two overlapping runs do not both send it.
  const back = (
    await db.query(`UPDATE chore_runs SET snooze_until = NULL WHERE status = 'open' AND snooze_until IS NOT NULL AND snooze_until <= $1 RETURNING *`, [
      now.toISOString(),
    ])
  ).map(toRun);
  for (const run of back) {
    const chore = byId.get(run.choreId);
    if (!chore) continue;
    out.snoozed.push(run.id);
    await sendRunReminder(db, run as ChoreRun, chore);
  }
  return out;
};
