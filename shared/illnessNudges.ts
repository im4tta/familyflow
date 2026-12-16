import { type IllnessRecord, isCurrentIllness, type SymptomLog, sameMedicineLogs } from './illness.js';
import { type DoseLog, type Drug, drugEnded, type MedCourse, okFrom } from './medicine.js';

/**
 * What the app nudges the family about while someone is ill, worked out from the records alone (the server sends them, once each):
 *
 *  - `doseOk`: a medicine given as needed for this illness may be given again now, while the fever is still there (the newest
 *    temperature, taken in the last 6 hours, is 38 °C or more). Once per dose given, and only in the first 3 hours it is allowed.
 *  - `tempCheck`: the newest temperature was a fever and nothing has been written down for 4 hours (until 12 hours: after that the
 *    moment has passed). Once per temperature.
 *  - `better`: no fever for 48 hours (every temperature in that time under 37.5 °C: at least two, 12 hours apart, one of them in the
 *    last 24 hours), no
 *    home medicine in the last 24 hours, and no prescription still running for it: perhaps they are better. Once per illness.
 *
 * None of them comes at night: `daytime` says whether it is a time to send them.
 */

export type Nudge =
  | { kind: 'doseOk'; key: string; illness: IllnessRecord; course: MedCourse; drug: Drug; index: number }
  | { kind: 'tempCheck'; key: string; illness: IllnessRecord; last: SymptomLog }
  | { kind: 'better'; key: string; illness: IllnessRecord };

const HOUR = 3_600_000;
const FEVER = 38;
const NORMAL = 37.5;

export const illnessNudges = (input: {
  illnesses: readonly IllnessRecord[];
  courses: readonly MedCourse[];
  logs: readonly DoseLog[];
  checks: readonly SymptomLog[];
  now: Date;
}): Nudge[] => {
  const { courses, logs, checks, now } = input;
  const t = now.getTime();
  const out: Nudge[] = [];
  for (const illness of input.illnesses) {
    if (!isCurrentIllness(illness)) continue;
    const mine = checks.filter((c) => c.illnessId === illness.id && Date.parse(c.at) <= t).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const temps = mine.filter((c) => c.celsius != null);
    const lastTemp = temps.at(-1);
    const lastEntry = mine.at(-1);
    const feverNow = !!lastTemp && (lastTemp.celsius as number) >= FEVER && t - Date.parse(lastTemp.at) <= 6 * HOUR;
    const linked = courses.filter((c) => c.illnessId === illness.id && !c.stopped);

    if (feverNow)
      for (const course of linked)
        for (const [index, drug] of course.drugs.entries()) {
          if (drug.kind !== 'asNeeded') continue;
          const seen = course.home ? sameMedicineLogs(course, drug, courses, logs) : logs;
          const given = seen.filter((l) => l.courseId === course.id && l.drugId === drug.id && !l.skipped && Date.parse(l.givenAt) <= t);
          const last = given.sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt)).at(-1);
          if (!last) continue;
          if (drugEnded(course, drug, seen, now) || !drug.minGapHours) continue;
          // The first moment after the last dose that every rule allowed the next one (a medicine with no spacing rule is not
          // nudged about): only in the 3 hours after that.
          const allowed = okFrom(course, drug, seen, new Date(Date.parse(last.givenAt) + 60_000));
          if (!allowed || allowed.getTime() > t || t - allowed.getTime() > 3 * HOUR) continue;
          out.push({ kind: 'doseOk', key: `ill:ok:${course.id}:${drug.id}:${last.id}`, illness, course, drug, index });
        }

    if (lastTemp && lastEntry && (lastTemp.celsius as number) >= FEVER && lastEntry.id === lastTemp.id) {
      const since = t - Date.parse(lastTemp.at);
      if (since >= 4 * HOUR && since <= 12 * HOUR) out.push({ kind: 'tempCheck', key: `ill:temp:${illness.id}:${lastTemp.id}`, illness, last: lastTemp });
    }

    const recent = temps.filter((c) => t - Date.parse(c.at) <= 48 * HOUR);
    const lastFever = [...temps].reverse().find((c) => (c.celsius as number) >= FEVER);
    const calm =
      // Two normal readings at least 12 hours apart: one reading says too little.
      recent.length >= 2 &&
      Date.parse(recent.at(-1)?.at ?? '') - Date.parse(recent[0].at) >= 12 * HOUR &&
      recent.every((c) => (c.celsius as number) < NORMAL) &&
      recent.some((c) => t - Date.parse(c.at) <= 24 * HOUR) &&
      (!lastFever || t - Date.parse(lastFever.at) >= 48 * HOUR) &&
      t - Date.parse(`${illness.date}T00:00:00+07:00`) >= 48 * HOUR;
    const homeLately = linked.some((c) => c.home && logs.some((l) => l.courseId === c.id && !l.skipped && t - Date.parse(l.givenAt) < 24 * HOUR));
    const prescribed = linked.some((c) => !c.home && c.drugs.some((d) => !drugEnded(c, d, logs, now)));
    if (calm && !homeLately && !prescribed) out.push({ kind: 'better', key: `ill:better:${illness.id}`, illness });
  }
  return out;
};

/** Whether a nudge may be sent at this Phnom Penh time of day (minutes after midnight): not at night. */
export const nudgeHours = (minutes: number, kind: Nudge['kind']): boolean =>
  kind === 'better' ? minutes >= 8 * 60 && minutes <= 20 * 60 : minutes >= 6 * 60 + 30 && minutes <= 22 * 60;
