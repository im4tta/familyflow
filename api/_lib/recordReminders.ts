import { addDays } from '../../shared/dates.js';
import { documentReminder } from '../../shared/documents.js';
import { nextOccurrence } from '../../shared/events.js';
import { leadReminder } from '../../shared/leadTimes.js';
import type { FamilyDocument, FamilyEvent, Goal } from '../../shared/records.js';
import type { Db } from './db.js';
import { notify } from './push.js';

/** When the family has not chosen otherwise, a goal with a target date is reminded about a month ahead, a week ahead and on the day. */
const GOAL_LEADS = [30, 7, 0];

const firstName = (name: string) => name.replace(/\s*\(.*\)$/, '');

/**
 * Daily reminders about documents that are about to expire (or just did) and goals that are coming due, for the parents. Each has a
 * dedupe key (the item, its date and the stage), so running the job again never repeats one.
 */
export const remindRecords = async (db: Db, today: string): Promise<string[]> => {
  const sent: string[] = [];
  const [documents, goals, members] = await Promise.all([
    db.query<{ data: FamilyDocument }>(`SELECT data FROM family_records WHERE collection = 'document' AND date IS NOT NULL AND date >= $1`, [
      addDays(today, -30),
    ]),
    db.query<{ data: Goal }>(`SELECT data FROM family_records WHERE collection = 'goal' AND date IS NOT NULL AND date >= $1`, [today]),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers`),
  ]);

  for (const { data: d } of documents) {
    const r = documentReminder(d, today);
    if (!r) continue;
    const key = `doc:${d.id}:${d.expiry}:${r.stage}`;
    const name = firstName(members.find((m) => m.id === d.memberId)?.name ?? '');
    if (
      await notify(db, {
        kind: r.expired ? 'documentExpired' : 'documentExpiring',
        params: { title: d.title, name, days: r.days, module: 'Documents' },
        url: '/documents',
        dedupeKey: key,
      })
    )
      sent.push(key);
  }
  for (const { data: g } of goals) {
    if (g.status !== 'active' || !g.targetDate) continue;
    const r = leadReminder(g.targetDate, GOAL_LEADS, today);
    if (!r) continue;
    const key = `goal:${g.id}:${g.targetDate}:${r.stage}`;
    if (await notify(db, { kind: 'goalDue', params: { title: g.title, days: r.days, module: 'Goals' }, url: '/goals', dedupeKey: key })) sent.push(key);
  }
  // Family events: at the lead times chosen for each (the day before and the day, unless it says otherwise). One that repeats is
  // reminded about its next time, and each time has its own reminders.
  const events = await db.query<{ data: FamilyEvent }>(
    `SELECT data FROM family_records WHERE collection = 'familyEvent' AND date IS NOT NULL AND (date >= $1 OR coalesce(data->>'repeat', '') <> '')`,
    [today],
  );
  for (const { data: e } of events) {
    const next = nextOccurrence(e, today);
    const r = next && leadReminder(next.date, e.remindDays, today);
    if (!next || !r) continue;
    const key = `event:${e.id}:${next.date}:${r.stage}`;
    if (
      await notify(db, {
        kind: 'eventDue',
        params: { title: e.title, time: e.time || undefined, days: r.days, module: 'Calendar' },
        url: '/calendar',
        dedupeKey: key,
      })
    )
      sent.push(key);
  }
  return sent;
};
