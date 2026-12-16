import { describe, expect, it } from 'vitest';
import { type SymptomLog, symptomLogSchema } from '../shared/illness';
import { parseIllnessImport, planImport } from '../shared/illnessImport';
import { doseLogSchema, instantAt, type MedCourse, medCourseSchema } from '../shared/medicine';

// The shape an assistant writes a sick child's log in (made-up numbers).
const LOG = JSON.stringify({
  patient: { age_months: 20, weight_kg: 12.5 },
  logs: [
    {
      date: '2026-11-10',
      time: null,
      temperature_c: 37.4,
      medication: null,
      dose: null,
      symptoms: ['warm head', 'mild cough', 'reduced solid appetite'],
      notes: 'Low-grade warmth',
    },
    {
      date: '2026-11-11',
      time: '02:15',
      temperature_c: 38.5,
      medication: 'Pediacetamol (Paracetamol)',
      dose: '1.8 mL',
      symptoms: ['fever', 'hot head'],
      notes: 'First fever',
    },
    { date: '2026-11-11', time: '03:15', temperature_c: 36.3, medication: null, dose: null, symptoms: ['sweaty head'], notes: 'Fever broke' },
    {
      date: '2026-11-11',
      time: '09:00',
      temperature_c: 38.2,
      temperature_range_c: '38.1-38.3',
      medication: 'Pediacetamol (Paracetamol)',
      dose: '1.8 mL',
      symptoms: ['fever', 'runny nose', 'cough'],
    },
    {
      date: '2026-11-11',
      time: '16:00',
      temperature_c: null,
      medication: 'Pediacetamol (Paracetamol)',
      dose: '1.8 mL',
      symptoms: ['fever'],
      notes: 'Afternoon fever',
    },
    { date: 'yesterday', time: '10:00', temperature_c: 38 },
  ],
  dosing_status: { doses_in_last_24h: 3, next_safe_dose_window: '20:00-22:00', precautions: 'Avoid Ibuprofen (Pediaprofen) until dengue is ruled out.' },
});

const at = (day: string, time: string) => instantAt(day, time);

describe('reading a pasted illness log', () => {
  const draft = parseIllnessImport(`Here is the log:\n\`\`\`json\n${LOG}\n\`\`\``);

  it('reads each entry, maps the symptoms it knows and keeps the rest in the note', () => {
    expect(draft).not.toBeNull();
    if (!draft) return;
    expect(draft.weightKg).toBe(12.5);
    expect(draft.ageMonths).toBe(20);
    expect(draft.unreadable).toBe(1);
    expect(draft.precautions).toEqual(['Avoid Ibuprofen (Pediaprofen) until dengue is ruled out.']);
    expect(draft.entries).toHaveLength(5);
    expect(draft.entries[0]).toEqual({
      day: '2026-11-10',
      time: '12:00',
      timeKnown: false,
      celsius: 37.4,
      symptoms: ['cough', 'notEating'],
      note: 'Warm head, mild cough, reduced solid appetite. Low-grade warmth. Time not noted',
      medicine: null,
      generic: null,
      amount: null,
    });
    expect(draft.entries[1]).toMatchObject({
      time: '02:15',
      celsius: 38.5,
      symptoms: ['fever'],
      note: 'Hot head. First fever',
      medicine: 'Pediacetamol',
      generic: 'Paracetamol',
      amount: '1.8 mL',
    });
    expect(draft.entries[3]).toMatchObject({ symptoms: ['fever', 'runnyNose', 'cough'], note: '38.1–38.3 °C' });
    expect(draft.entries[4]).toMatchObject({ celsius: null, symptoms: ['fever'], note: 'Afternoon fever', medicine: 'Pediacetamol' });
  });

  it('reads a bare list and other times, and refuses what is not a log', () => {
    expect(parseIllnessImport('[{"date":"2026-11-11","time":"1:30 PM","temp":"38.1"}]')?.entries[0]).toMatchObject({ time: '13:30', celsius: 38.1 });
    expect(parseIllnessImport('{"patient":{}}')).toBeNull();
    expect(parseIllnessImport('nothing here')).toBeNull();
  });
});

describe('planning what to save', () => {
  const draft = parseIllnessImport(LOG)!;
  let n = 0;
  const makeId = () => `i${++n}`;
  const base = {
    memberId: 'kid',
    illnessId: 'ill',
    illnessTitle: 'Fever',
    by: 'Mom',
    courses: [],
    logs: [],
    checks: [],
    strengths: { Pediacetamol: '100 mg/mL' },
    makeId,
  };

  it('adds a temperature entry and a dose for each entry, on the illness’s home medicine', () => {
    const plan = planImport(draft, base);
    expect(plan.checks).toHaveLength(5);
    expect(plan.doses).toHaveLength(3);
    expect(plan.courses).toHaveLength(1);
    const course = plan.courses[0];
    expect(medCourseSchema.safeParse(course).success).toBe(true);
    expect(course).toMatchObject({ home: true, illnessId: 'ill', memberId: 'kid', startOn: '2026-11-11' });
    expect(course.drugs).toHaveLength(1);
    expect(course.drugs[0]).toMatchObject({
      name: 'Pediacetamol',
      generic: 'Paracetamol',
      strength: '100 mg/mL',
      minGapHours: 4,
      maxPerDay: 4,
      dose: '1.8 mL',
    });
    for (const d of plan.doses) expect(doseLogSchema.safeParse(d).success).toBe(true);
    for (const c of plan.checks) expect(symptomLogSchema.safeParse(c).success).toBe(true);
    expect(plan.doses.map((d) => d.givenAt)).toEqual(
      [at('2026-11-11', '02:15'), at('2026-11-11', '09:00'), at('2026-11-11', '16:00')].map((d) => d.toISOString()),
    );
    expect(plan.rows.map((r) => [r.check, r.dose, r.warning])).toEqual([
      ['new', null, false],
      ['new', 'new', false],
      ['new', null, false],
      ['new', 'new', false],
      ['new', 'new', false],
    ]);
  });

  it('pasting the same log again adds nothing, and a longer one only what is new', () => {
    const first = planImport(draft, base);
    const saved = { ...base, courses: first.courses, logs: first.doses, checks: first.checks };
    const again = planImport(draft, saved);
    expect(again.checks).toEqual([]);
    expect(again.doses).toEqual([]);
    expect(again.courses).toEqual([]);
    expect(again.rows.every((r) => (r.check ?? 'saved') === 'saved' && (r.dose ?? 'saved') === 'saved')).toBe(true);

    const longer = parseIllnessImport(
      JSON.stringify({
        logs: [...JSON.parse(LOG).logs, { date: '2026-11-11', time: '21:00', temperature_c: 38.4, medication: 'Pediacetamol (Paracetamol)', dose: '1.8 mL' }],
      }),
    )!;
    const more = planImport(longer, saved);
    expect(more.checks.map((c) => c.celsius)).toEqual([38.4]);
    expect(more.doses).toHaveLength(1);
    expect(more.doses[0].courseId).toBe(first.courses[0].id);
  });

  it('points out a dose that came too soon', () => {
    const close = parseIllnessImport(
      JSON.stringify({
        logs: [
          { date: '2026-11-11', time: '08:00', medication: 'Paracetamol', dose: '5 mL' },
          { date: '2026-11-11', time: '10:00', medication: 'Paracetamol', dose: '5 mL' },
        ],
      }),
    )!;
    expect(planImport(close, base).rows.map((r) => r.warning)).toEqual([false, true]);
  });

  it('a dose of a medicine on a prescription that is still going goes on the prescription', () => {
    const rx: MedCourse = {
      id: 'rx',
      memberId: 'kid',
      prescribedOn: '2026-11-10',
      startOn: '2026-11-10',
      drugs: [
        {
          id: 'p',
          name: 'PEDIACETAMOL',
          generic: 'Paracetamol',
          dose: 'As directed',
          kind: 'asNeeded',
          times: [],
          minGapHours: 4,
          days: 5,
        },
      ],
      gaps: [],
    };
    const plan = planImport(draft, { ...base, courses: [rx] });
    expect(plan.doses.every((d) => d.courseId === 'rx')).toBe(true);
    expect(plan.courses).toEqual([]);
  });

  it('keeps the temperature entries even when the person already has some on file at other times', () => {
    const other: SymptomLog = { id: 'x', memberId: 'kid', at: at('2026-11-11', '05:00').toISOString(), day: '2026-11-11', celsius: 37, symptoms: [] };
    expect(planImport(draft, { ...base, checks: [other] }).checks).toHaveLength(5);
  });
});

describe('what the code review found', () => {
  let n = 100;
  const makeId = () => `r${++n}`;
  const base = { memberId: 'kid', illnessId: 'ill', illnessTitle: 'Fever', by: 'Mom', courses: [], logs: [], checks: [], strengths: {}, makeId };

  it('keeps two untimed doses of one day, and the same log pasted again matches each to its own copy', () => {
    const two = parseIllnessImport(
      JSON.stringify({
        logs: [
          { date: '2026-11-10', time: null, medication: 'Paracetamol', dose: '5 mL' },
          { date: '2026-11-10', time: null, medication: 'Paracetamol', dose: '5 mL' },
        ],
      }),
    )!;
    const first = planImport(two, base);
    expect(first.doses).toHaveLength(2);
    const again = planImport(two, { ...base, courses: first.courses, logs: first.doses });
    expect(again.doses).toEqual([]);
    expect(again.rows.map((r) => r.dose)).toEqual(['saved', 'saved']);
  });

  it('flags a home dose too soon after the same medicine on another list, on its own row', () => {
    const earlier = parseIllnessImport(JSON.stringify({ logs: [{ date: '2026-11-11', time: '08:00', medication: 'Paracetamol', dose: '5 mL' }] }))!;
    const cold = planImport(earlier, { ...base, illnessId: 'cold' });
    const both = parseIllnessImport(
      JSON.stringify({
        logs: [
          { date: '2026-11-11', time: '10:00', medication: 'Panadol', dose: '5 mL' },
          { date: '2026-11-11', time: '10:00', medication: 'Ibuprofen', dose: '5 mL' },
        ],
      }),
    )!;
    const plan = planImport(both, { ...base, courses: cold.courses, logs: cold.doses });
    expect(plan.rows.map((r) => [r.entry.medicine, r.warning])).toEqual([
      ['Panadol', true],
      ['Ibuprofen', false],
    ]);
    expect(plan.rows.map((r) => r.logId)).toEqual(plan.doses.map((d) => d.id));
  });
});
