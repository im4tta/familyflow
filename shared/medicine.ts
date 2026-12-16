import { z } from 'zod';
import { addDays, isRealDate } from './dates.js';

/**
 * A course of medicine from a doctor's prescription, and the doses given from it.
 *
 * A course belongs to one family member and holds the drugs on the prescription. A drug is either *scheduled* (given at set times
 * each day, like twice a day for 5 days) or *as needed* (like a fever reducer, given only when it is wanted but never too often).
 * Every dose that is given is a log entry, and the rules about spacing are worked out from those entries:
 *
 *  - the fewest hours between two doses of the same drug (the prescription's "every 6 hours"),
 *  - the fewest hours between two *different* drugs (ibuprofen and paracetamol taken in turn),
 *  - the most doses in 24 hours.
 *
 * Nothing here knows a drug's dose or how often it should be given: every number comes from the prescription as the family entered
 * it. All times are Phnom Penh time (UTC+7, no daylight saving), stored as instants.
 */

const id = z.string().min(1).max(80);
const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => z.string().trim().max(max).nullish();
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30');

const PP_MS = 7 * 3600_000;
const HOUR_MS = 3600_000;
const MIN_MS = 60_000;

/** The Phnom Penh calendar day of an instant ("2026-11-02"). */
export const dayOf = (at: Date): string => new Date(at.getTime() + PP_MS).toISOString().slice(0, 10);
/** The Phnom Penh clock time of an instant ("19:30"). */
export const clockOf = (at: Date): string => new Date(at.getTime() + PP_MS).toISOString().slice(11, 16);
/** The instant of a Phnom Penh clock time ("19:30") on a day. */
export const instantAt = (day: string, time: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi) - PP_MS);
};
const daysBetween = (from: string, to: string): number => Math.round((instantAt(to, '00:00').getTime() - instantAt(from, '00:00').getTime()) / 86_400_000);

const DRUG_KINDS = ['scheduled', 'asNeeded'] as const;

export const drugSchema = z.object({
  id,
  /** The name on the bottle, e.g. "FLUVIR". */
  name: text(80).min(1),
  /** The active ingredient, e.g. "Oseltamivir". */
  generic: opt(80),
  /** What the bottle contains, e.g. "75 mg capsule (dissolved in 3 mL water)". */
  strength: opt(200),
  /** How much to give each time, as the prescription says it, e.g. "1.0 mL (approx. 25 mg)". */
  dose: text(160).min(1),
  kind: z.enum(DRUG_KINDS),
  /** Scheduled drugs: the times of day it is given ("07:30", "19:30"). */
  times: z.array(clock).max(8),
  /** Scheduled drugs: hours between doses as the prescription says it (12 for twice a day). */
  everyHours: z.number().min(1).max(168).nullish(),
  /** The fewest hours that should pass between two doses of this drug. */
  minGapHours: z.number().min(0.5).max(168).nullish(),
  /** The most doses in any 24 hours. */
  maxPerDay: z.number().int().min(1).max(12).nullish(),
  /** How many days it is given for (scheduled: that many days of doses; as needed: for that many days). */
  days: z.number().int().min(1).max(365),
  instructions: opt(500),
  /** As needed: when to give it, e.g. "fever above 38 °C". */
  useWhen: opt(200),
  withFood: z.boolean().nullish(),
});

export const medCourseSchema = z
  .object({
    id,
    /** The family member it is for. */
    memberId: id,
    /** The name as it is written on the prescription. */
    patientName: opt(80),
    diagnosis: opt(200),
    prescribedOn: date,
    /** The first day it is taken. */
    startOn: date,
    prescriber: opt(160),
    notes: opt(800),
    drugs: z.array(drugSchema).min(1).max(12),
    /** "These two drugs must be at least this many hours apart" (ibuprofen and paracetamol, for example). */
    gaps: z.array(z.object({ a: id, b: id, hours: z.number().min(0.5).max(72) })).max(30),
    /** Finished or stopped: it no longer shows as the current course. */
    stopped: z.boolean().nullish(),
    /** The illness in the Health records (e.g. "Flu A") this course treats, so each shows the other. */
    illnessId: id.nullish(),
    /** Medicine given at home without a prescription (a fever syrup): its spacing comes from the children's dose guide, not a doctor. */
    home: z.boolean().nullish(),
  })
  .superRefine((c, ctx) => {
    const ids = new Set<string>();
    for (const [i, d] of c.drugs.entries()) {
      if (ids.has(d.id)) ctx.addIssue({ code: 'custom', message: 'Two drugs share an id', path: ['drugs', i, 'id'] });
      ids.add(d.id);
      if (d.kind === 'scheduled' && !d.times.length) ctx.addIssue({ code: 'custom', message: 'Say at what times it is given', path: ['drugs', i, 'times'] });
    }
    for (const [i, g] of c.gaps.entries())
      if (!ids.has(g.a) || !ids.has(g.b) || g.a === g.b)
        ctx.addIssue({ code: 'custom', message: 'A gap must name two drugs of this course', path: ['gaps', i] });
  });

export const doseLogSchema = z
  .object({
    id,
    memberId: id,
    courseId: id,
    drugId: id,
    /** When it was given (an instant). */
    givenAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use a real time'),
    /** The Phnom Penh day it was given (so doses can be listed by day). */
    day: date,
    /** How much was given, when it is not the usual dose. */
    dose: opt(160),
    note: opt(300),
    /** Who gave it. */
    by: opt(80),
    /** The planned time ("07:30") this dose answers, so the reminder for it stops. */
    slot: clock.nullish(),
    /** Marked as not given (asleep, vomited…), so the reminder stops and the dose is not counted. */
    skipped: z.boolean().nullish(),
  })
  .refine((l) => dayOf(new Date(l.givenAt)) === l.day, { message: 'The day does not match the time', path: ['day'] });

export type Drug = z.infer<typeof drugSchema>;
export type MedCourse = z.infer<typeof medCourseSchema>;
export type DoseLog = z.infer<typeof doseLogSchema>;

/** "2.5 ml" and "2.5ML" as "2.5 mL", the unit with its own capitals, so one amount is written one way. Anything else stays as typed. */
export const tidyAmount = (amount: string): string => amount.trim().replace(/(\d)\s*(?:ml|mL|ML|Ml)(?![a-zA-Z])/g, '$1 mL');

/** Whether a prescription's dose names an amount to fill in ("2.5 mL"), as opposed to "as directed by weight", which has none. */
export const hasAmount = (dose: string): boolean => /\d/.test(dose);

/**
 * The amount to fill in for a dose of `drug` when none is typed: the prescription's own, or else (for "as directed by weight", which
 * has no number) the amount of the last dose given of that medicine, as the family wrote it. Empty when there is neither: the app
 * never makes an amount up.
 */
export const usualAmount = (drug: Pick<Drug, 'id' | 'dose'>, logs: readonly DoseLog[]): string => {
  if (hasAmount(drug.dose)) return drug.dose;
  let last: DoseLog | undefined;
  for (const l of logs) {
    if (l.drugId !== drug.id || l.skipped || !l.dose || !hasAmount(l.dose)) continue;
    if (!last || Date.parse(l.givenAt) > Date.parse(last.givenAt)) last = l;
  }
  return last?.dose ?? '';
};

/**
 * Where "🕐 Other time" under a medicine notification goes: the medicine plan, with the dose sheet open for that medicine and planned
 * time, so the time it was really given can be picked.
 */
export const giveLink = (give: { courseId: string; drugId: string; slot: string | null }): string => {
  const q = new URLSearchParams({ open: 'medicine', give: give.courseId, drug: give.drugId });
  if (give.slot) q.set('slot', give.slot);
  return `/health?${q}`;
};

/** A dose log entry for `drug` given at `at`. */
export const doseLogFor = (
  course: Pick<MedCourse, 'id' | 'memberId'>,
  drug: Pick<Drug, 'id'>,
  at: Date,
  extra: Partial<DoseLog> & { id: string },
): DoseLog => ({
  ...extra,
  // Last, so a dose being changed (passed whole in `extra`) takes the new time and day, not the ones it had.
  memberId: course.memberId,
  courseId: course.id,
  drugId: drug.id,
  givenAt: at.toISOString(),
  day: dayOf(at),
});

// ---------- history and illness ----------

/** Doses grouped by Phnom Penh day, the newest day first and each day's doses in the order they were given. */
export const dosesByDay = (logs: readonly DoseLog[]): { day: string; doses: DoseLog[] }[] => {
  const days = new Map<string, DoseLog[]>();
  for (const log of logs) days.set(log.day, [...(days.get(log.day) ?? []), log]);
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, doses]) => ({ day, doses: [...doses].sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt) || a.id.localeCompare(b.id)) }));
};

interface IllnessLike {
  id: string;
  type: string;
  memberId?: string | null;
  date: string;
  status?: string;
}

/** An illness written down this many days either side of a prescription is taken to be the one it is for. */
const ILLNESS_WINDOW_DAYS = 7;

/**
 * Closing a course because the person has recovered also marks the illness it treats as recovered, so Home stops listing it. It does
 * not when the illness is already over, or when another course for the same illness is still running (`current`: the courses that
 * are not over), because then the illness is still being treated.
 */
export const recoveryClosesIllness = (
  course: Pick<MedCourse, 'id' | 'illnessId'>,
  illness: { status?: string } | undefined,
  current: readonly Pick<MedCourse, 'id' | 'illnessId'>[],
): boolean =>
  !!illness &&
  !!course.illnessId &&
  (illness.status === 'Active' || illness.status === 'Recovering') &&
  !current.some((c) => c.id !== course.id && c.illnessId === course.illnessId);

/**
 * The Health illness record a prescription is most likely for: the same person's illness recorded within a week of the day it was
 * written, the nearest day first (a current illness before a recovered one on a tie). Null when there is none, so nothing is linked
 * by guesswork; the person can always choose.
 */
export const illnessFor = <T extends IllnessLike>(illnesses: readonly T[], course: Pick<MedCourse, 'memberId' | 'prescribedOn'>): T | null => {
  const current = (i: T) => (i.status === 'Active' || i.status === 'Recovering' ? 0 : 1);
  const near = illnesses
    .filter((i) => i.type === 'Illness' && i.memberId === course.memberId)
    .map((i) => ({ i, away: Math.abs(daysBetween(course.prescribedOn, i.date)) }))
    .filter((x) => x.away <= ILLNESS_WINDOW_DAYS)
    .sort((a, b) => a.away - b.away || current(a.i) - current(b.i) || b.i.date.localeCompare(a.i.date));
  return near[0]?.i ?? null;
};

// ---------- spacing ----------

/** A scheduled drug with no stated minimum is warned about when a dose comes sooner than this share of its interval. */
const DERIVED_GAP_SHARE = 0.75;
/** How long before a planned time a dose still counts as answering it, in minutes. */
const EARLY_MIN = 150;
/**
 * How long after a planned time a dose still counts as answering it, in minutes: half the time to the next planned dose (6 hours for
 * twice a day, 12 for once a day), and never less than the early window. A dose given four hours late is still that evening's dose,
 * not an extra one beside a planned dose that has been "skipped".
 */
const lateLimitMin = (d: Pick<Drug, 'everyHours' | 'times'>): number =>
  Math.max(EARLY_MIN, ((d.everyHours ?? (d.times.length ? 24 / d.times.length : 24)) * 60) / 2);
/** A planned dose that has to wait longer than this for the spacing rules is skipped for the day, in minutes. */
const SLOT_GRACE_MIN = 90;
/** A planned dose that is still not given this long after it was due is "late" (minutes), and after MISSED it is missed. */
const LATE_AFTER_MIN = 45;
const MISSED_AFTER_MIN = 180;

/** The fewest hours between two doses of the drug: the one written, or for a scheduled drug a share of its interval. */
const gapHours = (d: Pick<Drug, 'minGapHours' | 'everyHours' | 'kind'>): number | null => {
  if (d.minGapHours) return d.minGapHours;
  if (d.kind === 'scheduled' && d.everyHours) return Math.floor(d.everyHours * DERIVED_GAP_SHARE * 10) / 10;
  return null;
};

/** The doses that were given (not skipped) of one drug, oldest first. */
const givenDoses = (logs: readonly DoseLog[], courseId: string, drugId: string): DoseLog[] =>
  logs
    .filter((l) => l.courseId === courseId && l.drugId === drugId && !l.skipped)
    .sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt) || a.id.localeCompare(b.id));

/** Why a dose should wait. `until` is the first moment that rule is satisfied. */
export type Block =
  | { kind: 'gap'; until: Date; lastAt: Date }
  | { kind: 'pair'; until: Date; lastAt: Date; otherId: string; hours: number }
  | { kind: 'max'; until: Date; count: number; max: number }
  | { kind: 'ended' };

/** The doses of a drug that are in the way of one at `at`: given less than `hours` before it, or less than `hours` after it. */
const nearby = (given: readonly DoseLog[], at: Date, hours: number) =>
  given.filter((l) => Math.abs(Date.parse(l.givenAt) - at.getTime()) < hours * HOUR_MS - 1000);

/** Whether the course has run its length for this drug (all doses given, or an as-needed drug past its days). */
export const drugEnded = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], at: Date): boolean => {
  const given = givenDoses(logs, course.id, drug.id);
  if (drug.kind === 'scheduled') return given.length >= drugTotal(drug);
  return dayOf(at) > addDays(course.startOn, drug.days - 1);
};

/** How many doses a scheduled drug is given in all (its days times its doses a day). */
const drugTotal = (d: Pick<Drug, 'days' | 'times'>): number => d.days * Math.max(1, d.times.length);

/** What stands in the way of giving `drug` at `at`. Empty means it may be given. */
export const giveBlocks = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], at: Date): Block[] => {
  const blocks: Block[] = [];
  if (drugEnded(course, drug, logs, at)) return [{ kind: 'ended' }];
  const given = givenDoses(logs, course.id, drug.id);

  const gap = gapHours(drug);
  if (gap) {
    const near = nearby(given, at, gap);
    if (near.length) {
      const last = near.reduce((a, b) => (Date.parse(b.givenAt) > Date.parse(a.givenAt) ? b : a));
      blocks.push({ kind: 'gap', lastAt: new Date(last.givenAt), until: new Date(Date.parse(last.givenAt) + gap * HOUR_MS) });
    }
  }
  for (const g of course.gaps) {
    if (g.a !== drug.id && g.b !== drug.id) continue;
    const otherId = g.a === drug.id ? g.b : g.a;
    const near = nearby(givenDoses(logs, course.id, otherId), at, g.hours);
    if (!near.length) continue;
    const last = near.reduce((a, b) => (Date.parse(b.givenAt) > Date.parse(a.givenAt) ? b : a));
    blocks.push({ kind: 'pair', otherId, hours: g.hours, lastAt: new Date(last.givenAt), until: new Date(Date.parse(last.givenAt) + g.hours * HOUR_MS) });
  }
  if (drug.maxPerDay) {
    const windowStart = at.getTime() - 24 * HOUR_MS;
    const inWindow = given.filter((l) => Date.parse(l.givenAt) > windowStart && Date.parse(l.givenAt) <= at.getTime());
    if (inWindow.length >= drug.maxPerDay) {
      const oldest = Date.parse(inWindow[inWindow.length - drug.maxPerDay].givenAt);
      blocks.push({ kind: 'max', count: inWindow.length, max: drug.maxPerDay, until: new Date(oldest + 24 * HOUR_MS) });
    }
  }
  return blocks;
};

/** The first moment at or after `from` when `drug` may be given, or null when the course is over. */
export const okFrom = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], from: Date): Date | null => {
  let at = from;
  for (let i = 0; i < 12; i++) {
    const blocks = giveBlocks(course, drug, logs, at);
    if (!blocks.length) return at;
    if (blocks.some((b) => b.kind === 'ended')) return null;
    const next = Math.max(...blocks.map((b) => ('until' in b ? b.until.getTime() : 0)));
    // The rules look both ways around a dose; step just past the latest one that is in the way.
    at = new Date(Math.max(next, at.getTime() + MIN_MS));
  }
  return at;
};

/**
 * The doses that were given sooner than the plan's spacing rules allow, each with the rule it broke (judged against the doses given
 * before it, so of two doses too close together only the later one is flagged). A dose written down after the fact never stops anyone,
 * but the history can say which ones to look at twice.
 */
export const doseWarnings = (courses: readonly MedCourse[], logs: readonly DoseLog[]): Map<string, Block[]> => {
  const out = new Map<string, Block[]>();
  for (const course of courses) {
    const mine = logs
      .filter((l) => l.courseId === course.id && !l.skipped)
      .sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt) || a.id.localeCompare(b.id));
    mine.forEach((dose, i) => {
      const drug = course.drugs.find((d) => d.id === dose.drugId);
      if (!drug) return;
      const blocks = giveBlocks(course, drug, mine.slice(0, i), new Date(dose.givenAt)).filter((b) => b.kind !== 'ended');
      if (blocks.length) out.set(dose.id, blocks);
    });
  }
  return out;
};

// ---------- the plan for a day ----------

export type SlotState = 'given' | 'skipped' | 'upcoming' | 'due' | 'late' | 'missed' | 'dropped';

/** One planned dose of a scheduled drug. */
export interface Slot {
  drugId: string;
  /** The planned clock time. */
  slot: string;
  day: string;
  /** The planned instant. */
  at: Date;
  /** When it is actually due: the planned time, or later if the spacing rules make it wait. */
  dueAt: Date;
  state: SlotState;
  /** The log that answers it, once there is one. */
  log?: DoseLog;
}

const sortedTimes = (d: Drug) => [...new Set(d.times)].sort();

/** The first day doses were given for a drug, or the course's start. */
const startDayOf = (course: MedCourse, given: readonly DoseLog[]) => (given.length ? given[0].day : course.startOn);

/**
 * The planned doses of a scheduled drug from the start of its course through `lastDay`, with where each one stands at `now`. A planned
 * dose that was given (or skipped) shows as such; one before the course really started is left out; one that would have to wait too
 * long for the spacing rules is dropped; the rest are upcoming, due, late or missed. A course lasts until all its doses are given, so a
 * missed dose is made up at the end rather than lost (never more than 2 days past the planned length).
 */
export const planSlots = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], now: Date, lastDay: string): Slot[] => {
  if (drug.kind !== 'scheduled') return [];
  const all = logs.filter((l) => l.courseId === course.id && l.drugId === drug.id);
  const given = givenDoses(logs, course.id, drug.id);
  const total = drugTotal(drug);
  const startDay = startDayOf(course, given);
  const startAt = given.length ? new Date(given[0].givenAt) : new Date(Math.max(instantAt(course.startOn, '00:00').getTime(), now.getTime()));
  const capDay = addDays(startDay, drug.days + 1);
  const out: Slot[] = [];
  let remaining = total - given.length;
  const claimed = new Set<string>();

  for (let day = startDay; day <= lastDay && day <= capDay; day = addDays(day, 1)) {
    for (const slot of sortedTimes(drug)) {
      const at = instantAt(day, slot);
      const base = { drugId: drug.id, slot, day, at };
      const tagged = all.find((l) => l.slot === slot && l.day === day && !claimed.has(l.id));
      // A dose with no planned time of its own answers the nearest one it is close enough to (a bit early, or late by up to half an interval).
      const near = tagged
        ? undefined
        : all
            .filter((l) => {
              const off = Date.parse(l.givenAt) - at.getTime();
              return !l.slot && !claimed.has(l.id) && !l.skipped && off >= -EARLY_MIN * MIN_MS && off <= lateLimitMin(drug) * MIN_MS;
            })
            .sort((a, b) => Math.abs(Date.parse(a.givenAt) - at.getTime()) - Math.abs(Date.parse(b.givenAt) - at.getTime()))[0];
      const answer = tagged ?? near;
      if (answer) {
        claimed.add(answer.id);
        out.push({ ...base, dueAt: at, state: answer.skipped ? 'skipped' : 'given', log: answer });
        continue;
      }
      if (at < startAt) continue;
      const free = okFrom(course, drug, logs, at);
      if (!free || free.getTime() - at.getTime() > SLOT_GRACE_MIN * MIN_MS) {
        // Too soon after a dose that was given: this planned dose is skipped for the day (the next one carries on). It keeps its planned
        // time: it is not due later, and the moment the rules would allow it is not a time anyone planned.
        out.push({ ...base, dueAt: at, state: 'dropped' });
        continue;
      }
      const lateMs = now.getTime() - free.getTime();
      const state: SlotState = lateMs < 0 ? 'upcoming' : lateMs < LATE_AFTER_MIN * MIN_MS ? 'due' : lateMs < MISSED_AFTER_MIN * MIN_MS ? 'late' : 'missed';
      if (state !== 'missed') {
        if (remaining <= 0) continue;
        remaining--;
      }
      out.push({ ...base, dueAt: free, state });
    }
  }
  return out;
};

/** What stands where, for one drug, at `now`. */
export interface DrugStatus {
  drugId: string;
  /** The last dose given. */
  lastAt: Date | null;
  /** Doses given in all, and how many a scheduled drug is given in all. */
  given: number;
  total: number | null;
  /** Doses given in the last 24 hours. */
  last24h: number;
  /** What would stop a dose right now. */
  blocks: Block[];
  /** The first moment it may be given again (null when the course is over). */
  okFrom: Date | null;
  ended: boolean;
  /** The day the last dose is (planned) given, or the last day an as-needed drug may be used. */
  endsOn: string | null;
  /** The next planned dose that has not been given yet. */
  next: Slot | null;
}

export const drugStatus = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], now: Date): DrugStatus => {
  const given = givenDoses(logs, course.id, drug.id);
  const ended = drugEnded(course, drug, logs, now);
  const slots = drug.kind === 'scheduled' ? planSlots(course, drug, logs, now, addDays(dayOf(now), drug.days + 2)) : [];
  const pending = slots.filter((s) => ['upcoming', 'due', 'late'].includes(s.state));
  return {
    drugId: drug.id,
    lastAt: given.length ? new Date(given[given.length - 1].givenAt) : null,
    given: given.length,
    total: drug.kind === 'scheduled' ? drugTotal(drug) : null,
    last24h: given.filter((l) => Date.parse(l.givenAt) > now.getTime() - 24 * HOUR_MS && Date.parse(l.givenAt) <= now.getTime()).length,
    blocks: giveBlocks(course, drug, logs, now),
    okFrom: okFrom(course, drug, logs, now),
    ended,
    endsOn:
      drug.kind === 'scheduled' ? (pending.length ? pending[pending.length - 1].day : (slots.at(-1)?.day ?? null)) : addDays(course.startOn, drug.days - 1),
    next: pending[0] ?? null,
  };
};

/** What a shortcut to the medicine plan shows: whose, and the soonest planned dose (or null when only as-needed medicines are going). */
export interface Glance {
  memberId: string;
  drug: string | null;
  at: Date | null;
  /** The dose is due now, or already late. */
  due: boolean;
}

/**
 * The one line Home and Explore show about the medicine plans: the soonest planned dose across the current courses (one that is due now
 * comes first), or just that a plan is going when only as-needed medicines are. Null when there is no current course.
 */
export const medicineGlance = (courses: readonly MedCourse[], logs: readonly DoseLog[], now: Date): Glance | null => {
  let best: Glance | null = null;
  let plain: Glance | null = null;
  for (const course of courses) {
    if (course.stopped || course.drugs.every((d) => drugEnded(course, d, logs, now))) continue;
    plain ??= { memberId: course.memberId, drug: null, at: null, due: false };
    for (const drug of course.drugs) {
      if (drug.kind !== 'scheduled') continue;
      const next = drugStatus(course, drug, logs, now).next;
      if (!next) continue;
      const g: Glance = { memberId: course.memberId, drug: drug.name, at: next.dueAt, due: next.state === 'due' || next.state === 'late' };
      if (!best || (g.due && !best.due) || (g.due === best.due && g.at !== null && best.at !== null && g.at < best.at)) best = g;
    }
  }
  return best ?? plain;
};

/** The first day of a course counts as day 1. For a scheduled drug "day 2 of 5", for an as-needed drug the same. */
export const courseDay = (course: Pick<MedCourse, 'startOn'>, today: string): number => daysBetween(course.startOn, today) + 1;

/**
 * Which planned dose a dose given at `at` answers: the nearest one of that day not yet answered, up to 2.5 hours before its time or
 * (see `lateLimitMin`) up to half an interval after it.
 */
export const answeringSlot = (course: MedCourse, drug: Drug, logs: readonly DoseLog[], at: Date): string | null => {
  const day = dayOf(at);
  const answered = new Set(logs.filter((l) => l.courseId === course.id && l.drugId === drug.id && l.day === day && l.slot).map((l) => l.slot));
  const near = sortedTimes(drug)
    .filter((slot) => !answered.has(slot))
    .map((slot) => ({ slot, off: at.getTime() - instantAt(day, slot).getTime() }))
    .filter((x) => x.off >= -EARLY_MIN * MIN_MS && x.off <= lateLimitMin(drug) * MIN_MS)
    .map((x) => ({ slot: x.slot, off: Math.abs(x.off) }))
    .sort((a, b) => a.off - b.off);
  return near[0]?.slot ?? null;
};

/** The reminders due at `now` across the courses: a planned dose that is due, or is late and not yet nudged about. */
interface DoseReminder {
  /** One key per planned dose and stage, so running the job again sends nothing twice. */
  key: string;
  stage: 'due' | 'late';
  course: MedCourse;
  drug: Drug;
  slot: Slot;
}

export const doseReminders = (courses: readonly MedCourse[], logs: readonly DoseLog[], now: Date): DoseReminder[] => {
  const out: DoseReminder[] = [];
  for (const course of courses) {
    if (course.stopped) continue;
    for (const drug of course.drugs) {
      for (const s of planSlots(course, drug, logs, now, dayOf(now))) {
        if (s.state !== 'due' && s.state !== 'late') continue;
        out.push({ key: `med:${course.id}:${drug.id}:${s.day}:${s.slot}:${s.state}`, stage: s.state, course, drug, slot: s });
      }
    }
  }
  return out;
};

/** The default times of day for a number of doses a day (the family changes them to suit the child's day). */
export const defaultTimes = (perDay: number, window?: 'morning' | 'afternoon' | 'evening' | 'night'): string[] => {
  if (perDay <= 1) return [window === 'evening' ? '18:00' : window === 'night' ? '20:30' : window === 'afternoon' ? '14:00' : '08:00'];
  if (perDay === 2) return ['07:30', '19:30'];
  if (perDay === 3) return ['07:00', '13:00', '19:00'];
  const n = Math.min(perDay, 8);
  const span = (22 - 6) * 60;
  return Array.from({ length: n }, (_, i) => {
    const mins = 6 * 60 + Math.round((span / (n - 1)) * i);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  });
};

/** "7:30 AM" (in Khmer, with ព្រឹក or ល្ងាច) for a clock time like "07:30". */
export const clockText = (time: string, lang: 'en' | 'km'): string => {
  const [h, m] = time.split(':').map(Number);
  const suffix = lang === 'en' ? (h < 12 ? 'AM' : 'PM') : h < 12 ? 'ព្រឹក' : 'ល្ងាច';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
};
