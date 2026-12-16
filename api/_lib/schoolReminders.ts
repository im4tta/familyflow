import { addDays } from '../../shared/dates.js';
import { eventReminder, homeworkReminder } from '../../shared/education.js';
import type { Assignment, SchoolEvent } from '../../shared/records.js';
import type { Db } from './db.js';
import { notify } from './push.js';

/**
 * Daily school reminders for the parents: homework due tomorrow or today and while it is late, and school events at the lead times
 * chosen for them. Each reminder has a dedupe key (the item, its date and the stage), so running the job again never repeats one.
 */
export const remindSchool = async (db: Db, today: string): Promise<string[]> => {
  const sent: string[] = [];
  const [assignments, events, kids] = await Promise.all([
    db.query<{ data: Assignment }>(`SELECT data FROM family_records WHERE collection = 'assignment' AND date IS NOT NULL AND date >= $1 AND date <= $2`, [
      addDays(today, -14),
      addDays(today, 1),
    ]),
    // an event can ask to be reminded up to two months ahead (remindDays <= 60)
    db.query<{ data: SchoolEvent }>(`SELECT data FROM family_records WHERE collection = 'schoolEvent' AND date >= $1 AND date <= $2`, [
      today,
      addDays(today, 60),
    ]),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers WHERE role = 'Child'`),
  ]);
  const nameOf = (id: string) => (kids.find((k) => k.id === id)?.name ?? '').replace(/\s*\(.*\)$/, '');

  for (const { data: a } of assignments) {
    const r = homeworkReminder(a, today);
    if (!r) continue;
    const key = `hw:${a.id}:${a.dueDate}:${r.stage}`;
    if (
      await notify(db, {
        kind: r.late ? 'homeworkOverdue' : 'homeworkDue',
        params: { name: nameOf(a.childId), title: a.title, days: r.days, module: 'Education' },
        url: '/education?type=homework',
        dedupeKey: key,
      })
    )
      sent.push(key);
  }
  for (const { data: e } of events) {
    const r = eventReminder(e, today);
    if (!r) continue;
    const key = `sev:${e.id}:${e.date}:${r.stage}`;
    if (
      await notify(db, {
        kind: 'schoolEvent',
        params: { name: nameOf(e.childId), title: e.title, days: r.days, module: 'Education' },
        url: '/education?type=school',
        dedupeKey: key,
      })
    )
      sent.push(key);
  }
  return sent;
};
