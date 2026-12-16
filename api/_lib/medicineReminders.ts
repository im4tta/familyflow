import { phnomPenhMinutes } from '../../shared/dates.js';
import { dayOf, doseReminders, drugStatus, planSlots } from '../../shared/medicine.js';
import { sendDoseReminder } from './botMedicine.js';
import type { Db } from './db.js';
import { loadCourses, loadDoses } from './medicine.js';
import { notify } from './push.js';

/** From this time (Phnom Penh) the last day of a course is mentioned, once. */
const ENDS_FROM_MINUTES = 7 * 60;

const firstName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim();

/**
 * Reminders for medicine, for the parents. Safe to run as often as you like (every few minutes, or once a day): each one has a key,
 * so nothing is sent twice.
 *
 *  - A planned dose gets a reminder when it is due (inbox, push and a Telegram message with ✅ Given / ⏭ Skip) and a second one if it
 *    is still not marked given 45 minutes later. A dose that the spacing rules put off is reminded about when it is allowed, not before;
 *    one that is skipped, or given, is never reminded about.
 *  - On the morning of the last day of a scheduled medicine, a reminder to give every dose.
 *
 * When the job only runs once a day there is no later run to wait for, so a dose can only be reminded about the day it is planned
 * for, up to 3 hours after it was due; the morning brief lists the day's doses so they are not missed.
 */
export const remindMedicine = async (db: Db, now: Date = new Date()): Promise<string[]> => {
  const courses = await loadCourses(db, { activeOnly: true });
  if (!courses.length) return [];
  const logs = await loadDoses(
    db,
    courses.map((c) => c.id),
  );
  const people = new Map((await db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers`)).map((m) => [m.id, firstName(m.name)]));
  const sent: string[] = [];

  for (const r of doseReminders(courses, logs, now)) {
    const name = people.get(r.course.memberId) ?? '';
    const id = await notify(db, {
      kind: r.stage === 'due' ? 'medDue' : 'medLate',
      params: { title: r.drug.name, name, amount: r.drug.dose, time: r.slot.slot, module: 'Medicine' },
      // A medicine for an illness is given from Home (the illness card); any other from the medicine plan.
      url: r.course.illnessId ? '/' : '/health?open=medicine',
      dedupeKey: r.key,
      // The Telegram message is sent here, with its buttons.
      telegram: false,
      give: { courseId: r.course.id, drugId: r.drug.id, slot: r.slot.slot },
    });
    if (id === null) continue;
    sent.push(r.key);
    await sendDoseReminder(db, { course: r.course, drug: r.drug, slot: r.slot, stage: r.stage, name });
  }

  if (phnomPenhMinutes(now) >= ENDS_FROM_MINUTES) {
    const today = dayOf(now);
    for (const course of courses) {
      for (const drug of course.drugs) {
        if (drug.kind !== 'scheduled') continue;
        const status = drugStatus(course, drug, logs, now);
        // The last day: the last planned dose is today, and at least one dose is still to be given.
        const lastToday = planSlots(course, drug, logs, now, today).some((s) => s.day === today && ['upcoming', 'due', 'late'].includes(s.state));
        if (status.ended || status.endsOn !== today || !lastToday) continue;
        const key = `med:${course.id}:${drug.id}:${today}:ends`;
        const id = await notify(db, {
          kind: 'medEnds',
          params: { title: drug.name, name: people.get(course.memberId) ?? '', module: 'Medicine' },
          url: '/health?open=medicine',
          dedupeKey: key,
        });
        if (id !== null) sent.push(key);
      }
    }
  }
  return sent;
};
