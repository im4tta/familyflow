import { type IllnessRecord, isCurrentIllness, type SymptomLog } from './illness.js';
import type { DoseLog, Drug, MedCourse } from './medicine.js';
import { guideFor } from './medicineGuide.js';

/**
 * The doses the family may have given but not written down. A fever reading (38 °C or more) with no medicine written down from an
 * hour before it to an hour and a half after it is asked about once that hour and a half has passed (a dose given meanwhile answers it): "38.6 °C at 8:00: was medicine given?".
 * The answer is one tap: yes (the medicine and amount given last time, at the time of the reading), yes at another time, or no
 * (remembered on the reading, so it is not asked again). Of fever readings close together (within 2 hours), only the newest is
 * asked about; readings over a day old are left alone.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const FEVER = 38;

interface DoseQuestion {
  key: string;
  illness: IllnessRecord;
  check: SymptomLog;
  /** What was most likely given: the medicine for this illness given last, at the amount given last. */
  suggestion: { course: MedCourse; drug: Drug; index: number; amount: string } | null;
}

export const missedDoseQuestions = (input: {
  illnesses: readonly IllnessRecord[];
  courses: readonly MedCourse[];
  logs: readonly DoseLog[];
  checks: readonly SymptomLog[];
  now: Date;
}): DoseQuestion[] => {
  const t = input.now.getTime();
  const out: DoseQuestion[] = [];
  for (const illness of input.illnesses) {
    if (!isCurrentIllness(illness) || !illness.memberId) continue;
    const mineCourses = input.courses.filter((c) => c.memberId === illness.memberId);
    const ids = new Set(mineCourses.map((c) => c.id));
    const given = input.logs.filter((l) => ids.has(l.courseId) && !l.skipped);
    const fevers = input.checks
      .filter((c) => c.illnessId === illness.id && c.celsius != null && (c.celsius as number) >= FEVER)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    // The medicine most likely given for a fever: a fever medicine (one the dose guide knows: paracetamol, ibuprofen) given last for
    // this illness, else any of theirs; else a medicine given as needed for this illness. Never a cough syrup or an antibiotic.
    const linked = mineCourses.filter((c) => c.illnessId === illness.id && !c.stopped);
    const drugOf = (l: DoseLog) => mineCourses.find((c) => c.id === l.courseId)?.drugs.find((d) => d.id === l.drugId);
    const feverDoses = given.filter((l) => {
      const d = drugOf(l);
      return !!d && !!guideFor(d.name, d.generic);
    });
    const pool = feverDoses.filter((l) => linked.some((c) => c.id === l.courseId)).length
      ? feverDoses.filter((l) => linked.some((c) => c.id === l.courseId))
      : feverDoses;
    const lastGiven = [...pool].sort((a, b) => Date.parse(b.givenAt) - Date.parse(a.givenAt))[0];
    let suggestion: DoseQuestion['suggestion'] = null;
    if (lastGiven) {
      const course = mineCourses.find((c) => c.id === lastGiven.courseId);
      const index = course?.drugs.findIndex((d) => d.id === lastGiven.drugId) ?? -1;
      if (course && index >= 0) suggestion = { course, drug: course.drugs[index], index, amount: lastGiven.dose || course.drugs[index].dose };
    } else {
      const course = linked.find((c) => c.drugs.some((d) => d.kind === 'asNeeded' && guideFor(d.name, d.generic)));
      const index = course?.drugs.findIndex((d) => d.kind === 'asNeeded' && guideFor(d.name, d.generic)) ?? -1;
      if (course && index >= 0) suggestion = { course, drug: course.drugs[index], index, amount: course.drugs[index].dose };
    }

    for (const [i, check] of fevers.entries()) {
      const at = Date.parse(check.at);
      if (check.noMedicine || t - at < 90 * MIN || t - at > 24 * HOUR) continue;
      const next = fevers[i + 1];
      if (next && Date.parse(next.at) - at <= 2 * HOUR) continue;
      const answered = given.some((l) => {
        const g = Date.parse(l.givenAt);
        return g >= at - HOUR && g <= at + 90 * MIN;
      });
      if (answered) continue;
      out.push({ key: `ill:miss:${check.id}`, illness, check, suggestion });
    }
  }
  return out;
};
