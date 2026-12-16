import { describe, expect, it } from 'vitest';
import { type IllnessRecord, planQuickGive, type SymptomLog } from '../shared/illness';
import { illnessNudges, nudgeHours } from '../shared/illnessNudges';
import { type DoseLog, dayOf, instantAt, type MedCourse } from '../shared/medicine';

const pp = (day: string, time: string) => instantAt(day, time);
let n = 0;
const makeId = () => `n${++n}`;
const fever: IllnessRecord = { id: 'fever', type: 'Illness', title: 'Fever', date: '2026-11-28', status: 'Active', memberId: 'son' };
const temp = (day: string, time: string, celsius: number): SymptomLog => ({
  id: `t-${day}-${time}`,
  memberId: 'son',
  illnessId: 'fever',
  at: pp(day, time).toISOString(),
  day,
  celsius,
  symptoms: [],
});
const give = (courses: MedCourse[], day: string, time: string) =>
  planQuickGive(
    { memberId: 'son', illnessId: 'fever', illnessTitle: 'Fever', name: 'Paracetamol', amount: '2 mL', strength: '100 mg/mL', at: pp(day, time), by: 'Mom' },
    courses,
    makeId,
  );
const run = (courses: MedCourse[], logs: DoseLog[], checks: SymptomLog[], day: string, time: string, illnesses = [fever]) =>
  illnessNudges({ illnesses, courses, logs, checks, now: pp(day, time) }).map((x) => x.kind);

describe('illness nudges', () => {
  const dose = give([], '2026-11-30', '08:00');
  const courses = [dose.course];
  const logs = [dose.log];

  it('says a fever medicine may be given again once it is allowed, while the fever is still there, once per dose', () => {
    const hot = [temp('2026-11-30', '08:00', 38.6), temp('2026-11-30', '11:30', 38.4)];
    expect(run(courses, logs, hot, '2026-11-30', '11:45')).toEqual([]); // not yet: 4 hours from 8:00
    expect(run(courses, logs, hot, '2026-11-30', '12:05')).toEqual(['doseOk']);
    const all = illnessNudges({ illnesses: [fever], courses, logs, checks: hot, now: pp('2026-11-30', '12:05') });
    expect(all[0].key).toBe(`ill:ok:${dose.course.id}:${dose.drug.id}:${dose.log.id}`);
    // Three hours after it was allowed, the moment has passed.
    expect(run(courses, logs, hot, '2026-11-30', '15:30')).not.toContain('doseOk');
    // No fever any more: nothing to say.
    expect(run(courses, logs, [...hot, temp('2026-11-30', '11:50', 37.1)], '2026-11-30', '12:05')).toEqual([]);
  });

  it('asks for a temperature 4 hours after a fever reading with nothing since, until 12 hours', () => {
    const hot = [temp('2026-11-30', '08:00', 38.6)];
    expect(run([], [], hot, '2026-11-30', '11:30')).toEqual([]);
    expect(run([], [], hot, '2026-11-30', '12:15')).toEqual(['tempCheck']);
    expect(run([], [], hot, '2026-11-30', '21:00')).toEqual([]);
    // A normal reading needs no nudge.
    expect(run([], [], [temp('2026-11-30', '08:00', 37.2)], '2026-11-30', '12:15')).toEqual([]);
  });

  it('suggests "better now" after 48 hours without fever, no home medicine for a day, and no prescription still running', () => {
    const calm = [temp('2026-11-30', '20:00', 38.5), temp('2026-12-01', '09:00', 36.9), temp('2026-12-01', '22:00', 36.8)];
    expect(run([], [], calm, '2026-12-01', '22:30')).toEqual([]); // the last fever was only a day ago
    expect(run([], [], calm, '2026-12-02', '21:00')).toEqual(['better']);
    // One normal reading says too little.
    expect(run([], [], [temp('2026-12-01', '09:00', 36.9)], '2026-12-02', '09:00')).toEqual([]);
    // Home medicine given in the last 24 hours: not yet.
    const late = give([], '2026-12-02', '08:00');
    expect(run([late.course], [late.log], calm, '2026-12-02', '21:00')).toEqual([]);
    // A prescription still running for the illness: not yet.
    const rx: MedCourse = {
      id: 'rx',
      memberId: 'son',
      prescribedOn: '2026-11-29',
      startOn: '2026-11-29',
      drugs: [{ id: 'amox', name: 'Amoxicillin', dose: '5 mL', kind: 'scheduled', times: ['08:00', '20:00'], days: 7 }],
      gaps: [],
      illnessId: 'fever',
    };
    expect(run([rx], [], calm, '2026-12-02', '21:00')).toEqual([]);
    // Over illnesses are left alone.
    expect(run([], [], calm, '2026-12-02', '21:00', [{ ...fever, status: 'Recovered' }])).toEqual([]);
  });

  it('never at night', () => {
    expect(nudgeHours(2 * 60, 'tempCheck')).toBe(false);
    expect(nudgeHours(7 * 60, 'doseOk')).toBe(true);
    expect(nudgeHours(7 * 60, 'better')).toBe(false);
    expect(nudgeHours(9 * 60, 'better')).toBe(true);
    expect(dayOf(pp('2026-11-30', '23:00'))).toBe('2026-11-30');
  });
});
