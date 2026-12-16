import { describe, expect, it } from 'vitest';
import { type IllnessRecord, planQuickGive, type SymptomLog } from '../shared/illness';
import { instantAt } from '../shared/medicine';
import { missedDoseQuestions } from '../shared/missedDoses';

const pp = (day: string, time: string) => instantAt(day, time);
let n = 0;
const makeId = () => `m${++n}`;
const fever: IllnessRecord = { id: 'fever', type: 'Illness', title: 'Fever', date: '2026-11-30', status: 'Active', memberId: 'son' };
const temp = (time: string, celsius: number, extra: Partial<SymptomLog> = {}): SymptomLog => ({
  id: `t-${time}`,
  memberId: 'son',
  illnessId: 'fever',
  at: pp('2026-11-30', time).toISOString(),
  day: '2026-11-30',
  celsius,
  symptoms: [],
  ...extra,
});
const dose = (time: string, courses = [] as ReturnType<typeof planQuickGive>['course'][]) =>
  planQuickGive(
    {
      memberId: 'son',
      illnessId: 'fever',
      illnessTitle: 'Fever',
      name: 'Pediacetamol',
      generic: 'Paracetamol',
      amount: '2.0 mL',
      strength: '100 mg/mL',
      at: pp('2026-11-30', time),
      by: 'Mom',
    },
    courses,
    makeId,
  );
const ask = (checks: SymptomLog[], logs: ReturnType<typeof dose>[], time: string) =>
  missedDoseQuestions({
    illnesses: [fever],
    courses: logs.length ? [logs[logs.length - 1].course] : [],
    logs: logs.map((d) => d.log),
    checks,
    now: pp('2026-11-30', time),
  });

describe('doses that may not have been written down', () => {
  const first = dose('01:30');

  it('asks about a fever reading with no medicine near it, once an hour and a half has passed, suggesting the medicine given last', () => {
    const checks = [temp('01:30', 38.4), temp('08:00', 38.2)];
    expect(ask(checks, [first], '09:20')).toEqual([]); // not yet
    const q = ask(checks, [first], '09:35');
    expect(q.map((x) => x.check.id)).toEqual(['t-08:00']); // 1:30 has its dose
    expect(q[0].key).toBe('ill:miss:t-08:00');
    expect(q[0].suggestion).toMatchObject({ amount: '2.0 mL', drug: { name: 'Pediacetamol' } });
  });

  it('is answered by a dose written down near the reading, or by "no"', () => {
    const second = dose('08:10', [first.course]);
    expect(ask([temp('08:00', 38.2)], [first, second], '10:00')).toEqual([]);
    expect(ask([temp('08:00', 38.2, { noMedicine: true })], [first], '10:00')).toEqual([]);
  });

  it('asks only about the newest of readings close together, not about normal ones or day-old ones', () => {
    expect(ask([temp('08:00', 38.6), temp('09:00', 38.3)], [first], '10:40').map((x) => x.check.id)).toEqual(['t-09:00']);
    expect(ask([temp('08:00', 37.4)], [first], '10:00')).toEqual([]);
    expect(
      missedDoseQuestions({ illnesses: [fever], courses: [first.course], logs: [first.log], checks: [temp('08:00', 38.6)], now: pp('2026-12-01', '09:00') }),
    ).toEqual([]);
  });

  it('suggests the fever medicine, not a cough syrup given since', () => {
    const syrup = planQuickGive(
      {
        memberId: 'son',
        illnessId: 'fever',
        illnessTitle: 'Fever',
        name: 'Salbutamol',
        amount: '2.5 mL',
        strength: null,
        at: pp('2026-11-30', '06:00'),
        by: 'Mom',
      },
      [first.course],
      makeId,
    );
    const q = missedDoseQuestions({
      illnesses: [fever],
      courses: [syrup.course],
      logs: [first.log, syrup.log],
      checks: [temp('09:00', 38.9)],
      now: pp('2026-11-30', '10:40'),
    });
    expect(q[0].suggestion?.drug.name).toBe('Pediacetamol');
  });

  it('suggests nothing when no medicine was ever given, and leaves an illness that is over alone', () => {
    expect(ask([temp('08:00', 38.6)], [], '09:40')[0].suggestion).toBeNull();
    expect(
      missedDoseQuestions({
        illnesses: [{ ...fever, status: 'Recovered' }],
        courses: [],
        logs: [],
        checks: [temp('08:00', 38.6)],
        now: pp('2026-11-30', '09:40'),
      }),
    ).toEqual([]);
  });
});
