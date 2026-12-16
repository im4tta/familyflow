import { randomUUID } from 'node:crypto';
import { allergyHit } from '../../shared/allergy.js';
import { homeCoursesOf, isCurrentIllness, planQuickGive, type SymptomLog, sameMedicineLogs, symptomLogSchema } from '../../shared/illness.js';
import { type IllnessImport, planImport } from '../../shared/illnessImport.js';
import type { ReportInput, ReportLang } from '../../shared/illnessReport.js';
import { type Block, type DoseLog, type Drug, dayOf, giveBlocks, type MedCourse, medCourseSchema, okFrom } from '../../shared/medicine.js';
import { amountMg, type GuideIssue, guideFor, guideIssues, latestWeight, monthsOld, parseStrength } from '../../shared/medicineGuide.js';
import type { Caregiver, GrowthRecord } from '../../shared/types.js';
import { tellOthers } from './careNews.js';
import type { Db } from './db.js';
import { loadAllDoses, loadCourses, saveCourse, saveDose } from './medicine.js';
import { upsert } from './models.js';

/**
 * Being ill, on the server: what the bot (and anything else that runs here) needs to do what the Illness tab does. Temperatures and
 * symptoms are `symptomLog` records; home medicine is planned and checked with the same shared rules as the app (shared/illness.ts,
 * shared/medicineGuide.ts), so a dose given from Telegram is held to exactly the spacing and dose guide a dose given in the app is.
 */

export interface IllnessRow {
  id: string;
  type: string;
  title: string;
  date: string;
  endDate?: string;
  status: string;
  memberId: string;
  notes?: string;
}

/** Every illness of one person in Health (going on or over), for the history. */
export const illnessesOfMember = (db: Db, memberId: string): Promise<IllnessRow[]> =>
  db.query<IllnessRow>(
    `SELECT id, type, title, date, enddate AS "endDate", status, memberid AS "memberId", notes FROM health_records
     WHERE type = 'Illness' AND memberid = $1 ORDER BY date DESC, id`,
    [memberId],
  );

/** The illnesses going on (Active or Recovering), newest first; for one person when `memberId` is given. */
export const currentIllnesses = async (db: Db, memberId?: string | null): Promise<IllnessRow[]> =>
  (
    await db.query<IllnessRow>(
      `SELECT id, type, title, date, enddate AS "endDate", status, memberid AS "memberId", notes FROM health_records
       WHERE type = 'Illness' AND status IN ('Active', 'Recovering') AND ($1::text IS NULL OR memberid = $1) ORDER BY date DESC, id`,
      [memberId ?? null],
    )
  ).filter(isCurrentIllness);

export const loadSymptoms = async (db: Db, memberId?: string | null): Promise<SymptomLog[]> =>
  (
    await db.query<{ data: SymptomLog }>(
      `SELECT data FROM family_records WHERE collection = 'symptomLog' AND ($1::text IS NULL OR member_id = $1) ORDER BY (data->>'at')::timestamptz, id`,
      [memberId ?? null],
    )
  ).map((r) => r.data);

export const saveSymptom = async (db: Db, log: SymptomLog, by: string, opts: { actor?: string | null; quiet?: boolean } = {}) => {
  await db.query(
    `INSERT INTO family_records (id, collection, member_id, date, data, updated_by) VALUES ($1, 'symptomLog', $2, $3, $4::jsonb, $5)
     ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [log.id, log.memberId, log.day, JSON.stringify(log), by],
  );
  if (!opts.quiet) await tellOthers(db, { kind: 'temp', log }, { actor: opts.actor });
};

/** The family's people (children first), with what the dose guide needs. */
export const loadPeople = async (db: Db): Promise<Pick<Caregiver, 'id' | 'name' | 'role' | 'dateOfBirth'>[]> => {
  const rows = await db.query<{ id: string; name: string; role: Caregiver['role']; dob: string | null }>(
    `SELECT id, name, role, dateofbirth AS dob FROM caregivers ORDER BY (role = 'Child') DESC, name`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, dateOfBirth: r.dob ?? undefined }));
};

const loadGrowth = async (db: Db): Promise<GrowthRecord[]> =>
  (
    await db.query<{ id: string; date: string; weightkg: number; child_id: string | null }>(
      `SELECT id, date, weightkg, child_id FROM growth_records WHERE weightkg > 0`,
    )
  ).map((r) => ({ id: r.id, date: r.date, ageMonths: 0, heightCm: 0, weightKg: Number(r.weightkg), headCircumferenceCm: 0, childId: r.child_id ?? undefined }));

/** A person's weight for the dose guide (newest in Growth) and age in months. */
export const guideFacts = async (db: Db, memberId: string, today: string) => {
  const people = await loadPeople(db);
  const children = people.filter((p) => p.role === 'Child');
  const weight = latestWeight(await loadGrowth(db), memberId, children);
  const person = people.find((p) => p.id === memberId);
  return { weight, ageMonths: monthsOld(person?.dateOfBirth, today), person };
};

/** Everything the summary of one illness for the doctor needs (shared/illnessReport.ts), or null when there is no such illness. */
export const reportInputOf = async (db: Db, illnessId: string, lang: ReportLang, now: Date): Promise<ReportInput | null> => {
  const [illness] = await db.query<IllnessRow>(
    `SELECT id, type, title, date, enddate AS "endDate", status, memberid AS "memberId", notes FROM health_records WHERE id = $1 AND type = 'Illness'`,
    [illnessId],
  );
  if (!illness) return null;
  const [courses, logs, checks, facts] = await Promise.all([
    loadCourses(db),
    loadAllDoses(db),
    loadSymptoms(db, illness.memberId),
    guideFacts(db, illness.memberId, dayOf(now)),
  ]);
  const who = (facts.person?.name ?? '').replace(/\s*\(.*\)$/, '').trim();
  return { lang, illness, who, ageMonths: facts.ageMonths, weightKg: facts.weight?.kg ?? null, courses, logs, checks, now };
};

/** Adds an illness to Health (active from `date`), with notes when given, and returns it. */
const startIllness = async (db: Db, v: { title: string; date: string; memberId: string; notes?: string }): Promise<IllnessRow> => {
  const record = {
    id: randomUUID(),
    type: 'Illness',
    title: v.title.slice(0, 200),
    date: v.date,
    status: 'Active',
    memberId: v.memberId,
    medications: [],
    ...(v.notes ? { notes: v.notes } : {}),
  };
  await upsert(db, 'health', record);
  return record;
};

/** "Better now": the illness is recovered today and its home medicine stops (a doctor's prescription goes on until it is closed). */
export const recoverIllness = async (db: Db, illness: IllnessRow, by: string) => {
  const full = (await db.query(`SELECT * FROM health_records WHERE id = $1`, [illness.id]))[0];
  if (!full) return;
  await db.query(`UPDATE health_records SET status = 'Recovered', enddate = $2 WHERE id = $1`, [illness.id, dayOf(new Date())]);
  for (const c of homeCoursesOf(await loadCourses(db), illness.id)) await saveCourse(db, { ...c, stopped: true }, by);
};

export type HomeGive =
  | { status: 'blocked'; course: MedCourse; drug: Drug; blocks: Block[]; issues: GuideIssue[]; okFrom: Date | null; allergy?: string | null }
  | { status: 'logged'; course: MedCourse; drug: Drug; log: DoseLog; issues: GuideIssue[]; illness: IllnessRow | null; started: boolean };

/**
 * Gives a medicine by name, as the app's Give sheet does: on a prescription still going for it, or else as home medicine on the
 * person's current illness (one is started when there is none). Too soon, too many in 24 hours, or more than the children's dose
 * guide allows for their weight holds it back, unless `force` (a dose that really was given).
 */
export const giveByName = async (
  db: Db,
  input: {
    memberId: string;
    name: string;
    generic?: string | null;
    amount: string;
    strength?: string | null;
    at: Date;
    by: string;
    /** The account of the person giving it (they are not told about their own dose). */
    actor?: string | null;
    force?: boolean;
    illnessTitle: string;
  },
): Promise<HomeGive> => {
  const courses = await loadCourses(db);
  const logs = await loadAllDoses(db);
  const current = (await currentIllnesses(db, input.memberId))[0] ?? null;
  const NEW = '__new__';
  const plan = planQuickGive(
    {
      memberId: input.memberId,
      illnessId: current?.id ?? NEW,
      illnessTitle: current?.title ?? input.illnessTitle,
      name: input.name,
      generic: input.generic,
      amount: input.amount,
      strength: input.strength ?? null,
      at: input.at,
      by: input.by,
    },
    courses,
    () => `tg-${randomUUID().slice(0, 18)}`,
    logs,
  );
  const seen = plan.course.home ? sameMedicineLogs(plan.course, plan.drug, courses, logs) : logs.filter((l) => l.courseId === plan.course.id);
  const blocks = giveBlocks(plan.course, plan.drug, seen, input.at).filter((b) => b.kind !== 'ended');
  const guide = plan.course.home ? guideFor(plan.drug.name, plan.drug.generic) : null;
  let issues: GuideIssue[] = [];
  if (guide) {
    const facts = await guideFacts(db, input.memberId, dayOf(input.at));
    const strength = parseStrength(plan.drug.strength);
    const day = seen.filter(
      (l) => l.drugId === plan.drug.id && !l.skipped && Date.parse(l.givenAt) > input.at.getTime() - 86_400_000 && Date.parse(l.givenAt) < input.at.getTime(),
    );
    const mgs = day.map((l) => amountMg(l.dose || plan.drug.dose, strength));
    issues = guideIssues(guide, {
      weight: facts.weight,
      ageMonths: facts.ageMonths,
      today: dayOf(input.at),
      amount: plan.log.dose,
      strength,
      givenMg: mgs.every((m) => m != null) ? (mgs as number[]).reduce((a, b) => a + b, 0) : 0,
    });
  }
  const serious = issues.filter((i) => ['tooYoung', 'tooLight', 'overDose', 'overDay'].includes(i.kind));
  // A medicine on the person's allergy list (their profile) is held back too, until "Give anyway".
  const allergies = (await db.query<{ allergies: string | null }>(`SELECT allergies FROM caregivers WHERE id = $1`, [input.memberId]))[0]?.allergies;
  // A brand is checked by its ingredient too, when the dose guide knows it ("Calpol" is paracetamol).
  const allergy = allergyHit(allergies, plan.drug.name, plan.drug.generic ?? guideFor(plan.drug.name, null)?.name);
  if ((blocks.length || serious.length || allergy) && !input.force)
    return {
      status: 'blocked',
      course: plan.course,
      drug: plan.drug,
      blocks,
      issues,
      okFrom: blocks.length ? okFrom(plan.course, plan.drug, seen, input.at) : null,
      allergy,
    };

  let illness = current;
  let started = false;
  let course = plan.course;
  if (course.home && !illness) {
    illness = await startIllness(db, { title: input.illnessTitle, date: dayOf(input.at), memberId: input.memberId });
    started = true;
  }
  if (course.illnessId === NEW && illness) course = { ...course, illnessId: illness.id };
  if (plan.changed) await saveCourse(db, medCourseSchema.parse(course), input.by);
  await saveDose(db, plan.log, input.by, { actor: input.actor });
  return { status: 'logged', course, drug: plan.drug, log: plan.log, issues, illness: course.home ? illness : null, started };
};

/** Writes down a temperature or symptoms on the person's current illness (one is started when there is none and it is a fever). */
export const recordSymptoms = async (
  db: Db,
  input: {
    memberId: string;
    at: Date;
    celsius: number | null;
    symptoms: SymptomLog['symptoms'];
    note?: string | null;
    by: string;
    actor?: string | null;
    illnessTitle: string;
  },
): Promise<{ log: SymptomLog; illness: IllnessRow; started: boolean }> => {
  let illness = (await currentIllnesses(db, input.memberId))[0] ?? null;
  let started = false;
  if (!illness) {
    illness = await startIllness(db, { title: input.illnessTitle, date: dayOf(input.at), memberId: input.memberId });
    started = true;
  }
  const log = symptomLogSchema.parse({
    id: `tg-${randomUUID().slice(0, 18)}`,
    memberId: input.memberId,
    illnessId: illness.id,
    at: input.at.toISOString(),
    day: dayOf(input.at),
    celsius: input.celsius,
    symptoms: input.symptoms,
    note: input.note?.trim() || null,
    by: input.by,
  });
  await saveSymptom(db, log, input.by, { actor: input.actor });
  return { log, illness, started };
};

/**
 * What saving a pasted illness log would add (see shared/illnessImport.ts), for one person: on their current illness, or a new one
 * from the log's first day. The bottle strengths are the ones already known for each medicine.
 */
export const planLogImport = async (db: Db, draft: IllnessImport, memberId: string, by: string, newTitle: string) => {
  const courses = await loadCourses(db);
  const logs = await loadAllDoses(db);
  const checks = await loadSymptoms(db, memberId);
  const illness = (await currentIllnesses(db, memberId))[0] ?? null;
  const strengths: Record<string, string> = {};
  for (const e of draft.entries)
    if (e.medicine) {
      const known = courses
        .flatMap((c) => c.drugs)
        .find((d) => d.strength && (d.name.toLowerCase() === e.medicine?.toLowerCase() || d.generic?.toLowerCase() === e.generic?.toLowerCase()));
      if (known?.strength) strengths[e.medicine] = known.strength;
    }
  const plan = planImport(draft, {
    memberId,
    illnessId: illness?.id ?? '__new__',
    illnessTitle: illness?.title ?? newTitle,
    by,
    courses,
    logs,
    checks,
    strengths,
    makeId: () => `tg-${randomUUID().slice(0, 18)}`,
  });
  return { plan, illness };
};

/** Saves a pasted log as planned: the illness first when it is new (with the log's precautions in its notes), then the rest. */
export const saveLogImport = async (db: Db, draft: IllnessImport, memberId: string, by: string, newTitle: string) => {
  const { plan, illness: current } = await planLogImport(db, draft, memberId, by, newTitle);
  if (!plan.doses.length && !plan.checks.length) return { saved: 0, illness: current, started: false };
  // Everything is checked before anything is written.
  for (const c of plan.courses) medCourseSchema.parse({ ...c, illnessId: c.illnessId === '__new__' ? 'check' : c.illnessId });
  for (const c of plan.checks) symptomLogSchema.parse({ ...c, illnessId: c.illnessId === '__new__' ? 'check' : c.illnessId });
  const caution = draft.precautions.join(' ');
  let illness = current;
  let started = false;
  if (!illness) {
    illness = await startIllness(db, { title: newTitle, date: draft.entries[0].day, memberId, notes: caution || undefined });
    started = true;
  } else if (caution && !(illness.notes ?? '').includes(caution)) {
    await db.query(`UPDATE health_records SET notes = $2 WHERE id = $1`, [illness.id, [illness.notes, caution].filter(Boolean).join('\n')]);
  }
  const id = illness.id;
  for (const c of plan.courses) await saveCourse(db, c.illnessId === '__new__' ? { ...c, illnessId: id } : c, by);
  // A pasted log is not news.
  for (const d of plan.doses) await saveDose(db, d, by, { quiet: true });
  for (const c of plan.checks) await saveSymptom(db, c.illnessId === '__new__' ? { ...c, illnessId: id } : c, by, { quiet: true });
  return { saved: plan.doses.length + plan.checks.length, illness, started };
};
