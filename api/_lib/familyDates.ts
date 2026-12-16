import {
  type Birthday,
  cleanRemindDays,
  DEFAULT_REMIND_DAYS,
  type FamilyDate,
  type Occurrence,
  reminderStage,
  upcomingOccurrences,
} from '../../shared/familyDates.js';
import { dateSettingsSchema, familyDateSchema } from '../../shared/schemas.js';
import type { Db, Row } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireUser } from './session.js';

/** The wedding anniversary, other anniversaries and yearly dates the family saved, with reminders. Members' birthdays come from their profile. */

const FAMILY = '__family__';

const toDate = (r: Row): FamilyDate => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  date: String(r.date),
  yearly: r.yearly !== false,
  remindDays: cleanRemindDays((r.remind_days ?? []).map(Number)),
  note: r.note || undefined,
});

interface DatesDoc {
  dates: FamilyDate[];
  /** How many days before a member's birthday the family is reminded. */
  birthdayRemindDays: number[];
}

const loadFamilyDates = async (db: Db): Promise<DatesDoc> => {
  const [dates, settings] = await db.batch([
    { text: `SELECT * FROM family_dates ORDER BY created_at, id` },
    { text: `SELECT birthday_remind_days FROM app_settings WHERE user_id = '${FAMILY}'` },
  ]);
  const custom = settings[0]?.birthday_remind_days as number[] | null | undefined;
  return { dates: dates.map(toDate), birthdayRemindDays: custom?.length ? cleanRemindDays(custom.map(Number)) : DEFAULT_REMIND_DAYS.birthday };
};

/** The birthdays of everyone in the family profile who has a date of birth. */
const loadBirthdays = async (db: Db): Promise<Birthday[]> =>
  (await db.query(`SELECT id, name, dateofbirth FROM caregivers WHERE coalesce(dateofbirth, '') <> ''`)).map((r) => ({
    memberId: r.id,
    name: r.name,
    dateOfBirth: String(r.dateofbirth),
  }));

/** What is coming up (default: the next 60 days), for the daily digest and the bot. */
export const loadUpcoming = async (db: Db, today: string, horizonDays = 60): Promise<Occurrence[]> => {
  const [{ dates, birthdayRemindDays }, birthdays] = await Promise.all([loadFamilyDates(db), loadBirthdays(db)]);
  return upcomingOccurrences({ today, birthdays, dates, birthdayRemindDays, horizonDays });
};

export const getFamilyDates = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  sendJson(res, 200, await loadFamilyDates(db));
};

export const putFamilyDate = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  const d = familyDateSchema.parse(req.body);
  if (d.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  await db.query(
    `INSERT INTO family_dates (id, kind, title, date, yearly, remind_days, note) VALUES ($1,$2,$3,$4,$5,$6::int[],$7)
     ON CONFLICT (id) DO UPDATE SET kind=EXCLUDED.kind, title=EXCLUDED.title, date=EXCLUDED.date, yearly=EXCLUDED.yearly,
       remind_days=EXCLUDED.remind_days, note=EXCLUDED.note`,
    [d.id, d.kind, d.title, d.date, d.yearly, cleanRemindDays(d.remindDays), d.note || null],
  );
  sendJson(res, 200, await loadFamilyDates(db));
};

export const deleteFamilyDate = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  await db.query(`DELETE FROM family_dates WHERE id = $1`, [id]);
  sendJson(res, 200, await loadFamilyDates(db));
};

export const putDateSettings = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  const { birthdayRemindDays } = dateSettingsSchema.parse(req.body);
  await db.query(
    `INSERT INTO app_settings (user_id, birthday_remind_days) VALUES ('${FAMILY}', $1::int[])
     ON CONFLICT (user_id) DO UPDATE SET birthday_remind_days = EXCLUDED.birthday_remind_days`,
    [cleanRemindDays(birthdayRemindDays)],
  );
  sendJson(res, 200, await loadFamilyDates(db));
};

/**
 * Today's reminders for birthdays and saved dates. A reminder is due once the day reaches a chosen lead time (see
 * reminderStage), and each one is recorded under its own key, so a missed day is caught up and nothing is sent twice.
 */
export const remindFamilyDates = async (db: Db, today: string): Promise<string[]> => {
  const sent: string[] = [];
  for (const o of await loadUpcoming(db, today, 60)) {
    const stage = reminderStage(o.days, o.remindDays);
    if (stage === null) continue;
    const id = await notify(db, {
      kind: o.kind === 'birthday' ? 'birthday' : 'familyDate',
      params: { title: o.title, name: o.title, days: o.days, years: o.years, dateKind: o.kind, module: 'Dates' },
      url: '/dates',
      dedupeKey: `fd:${o.id}:${o.date}:${stage}`,
    });
    if (id) sent.push(`fd:${o.id}:${stage}`);
  }
  return sent;
};
