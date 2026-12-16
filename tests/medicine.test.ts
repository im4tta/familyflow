import { describe, expect, it } from 'vitest';
import {
  answeringSlot,
  type DoseLog,
  dayOf,
  doseLogFor,
  doseLogSchema,
  doseReminders,
  dosesByDay,
  doseWarnings,
  drugStatus,
  giveBlocks,
  giveLink,
  hasAmount,
  illnessFor,
  instantAt,
  type MedCourse,
  medCourseSchema,
  medicineGlance,
  okFrom,
  planSlots,
  recoveryClosesIllness,
  tidyAmount,
  usualAmount,
} from '../shared/medicine';
import {
  ageInMonths,
  courseFromDraft,
  extractJson,
  logsFromDraft,
  matchMember,
  parseDoseLog,
  parseFrequency,
  parseLongDate,
  parsePrescriptionText,
  parseWhen,
} from '../shared/medicineParse';

/** The summary a parent pastes: the prescription, what was already given, a table of planned times and the spacing rules. */
const PASTE = `Patient & Prescription Summary Data
{
  "patient": {
    "name": "SOK VICHEA",
    "age": "1Y 6M",
    "gender": "Male",
    "diagnosis": "Influenza A",
    "prescription_date": "2026-11-02"
  },
  "medications": [
    {
      "name": "FLUVIR (Oseltamivir)",
      "strength": "75 mg capsule (dissolved in 3 mL water)",
      "dose": "1.0 mL (approx. 25 mg)",
      "frequency": "Twice daily (every 12 hours)",
      "total_days": 5,
      "instructions": "Give with milk or food to prevent nausea. Must complete all 5 days.",
      "type": "Scheduled Antiviral"
    },
    {
      "name": "PEDIARIUS (Desloratadine)",
      "strength": "0.5 mg/mL oral solution",
      "dose": "2.0 mL (1.0 mg)",
      "frequency": "Once daily (Evening)",
      "total_days": 5,
      "instructions": "Administer in the evening for nasal/airway symptoms.",
      "type": "Scheduled Antihistamine"
    },
    {
      "name": "PEDIAPROFEN (Ibuprofen)",
      "strength": "50 mg / 1.25 mL (100 mg / 2.5 mL)",
      "dose": "2.5 mL (100 mg)",
      "frequency": "Every 6 to 8 hours as needed (Max 3 doses/day)",
      "total_days": 3,
      "instructions": "Give with or after food. Alternate with Pediacetamol if fever > 38°C.",
      "min_interval_same_drug": "6 hours",
      "type": "As-needed Fever Reducer"
    },
    {
      "name": "PEDIACETAMOL (Paracetamol)",
      "strength": "Pediatric oral drops / suspension",
      "dose": "As directed by weight/package",
      "frequency": "Every 4 to 6 hours as needed",
      "total_days": 3,
      "instructions": "Use when fever > 38°C between ibuprofen intervals.",
      "min_interval_same_drug": "4 to 6 hours",
      "type": "As-needed Fever Reducer"
    }
  ]
}

Medication Log (November 2, 2026)
 * 12:40 PM: Pediacetamol
 * 3:00 PM: Fluvir (1.0 mL)
 * 5:00 PM: Pediaprofen (2.5 mL) + Pediarius (2.0 mL)
 * 9:00 PM: Pediacetamol
Recommended 24-Hour Schedule (November 3, 2026)
| Target Time | Medication / Action | Type | Notes |
|---|---|---|---|
| 07:00 AM – 08:00 AM | FLUVIR (1.0 mL) | Scheduled | Give with breakfast, formula, or milk. |
| As needed (Fever > 38°C) | PEDIAPROFEN (2.5 mL) | PRN (Fever) | Only if awake and uncomfortable. |
| As needed (Fever > 38°C) | PEDIACETAMOL | PRN (Fever) | Minimum 4 hrs after last paracetamol, or 3+ hrs after ibuprofen. |
| 05:00 PM – 07:00 PM | PEDIARIUS (2.0 mL) | Scheduled | Once-daily evening dose. |
| 07:00 PM – 08:00 PM | FLUVIR (1.0 mL) | Scheduled | ~12 hours after morning Fluvir; give with dinner/milk. |
Spacing Rules for Medication Reminders
 * Between any two Pediaprofen doses: Minimum 6 hours.
 * Between any two Pediacetamol doses: Minimum 4 to 6 hours.
 * Between alternating Pediaprofen and Pediacetamol: Minimum 3 hours apart if fever spikes and he is uncomfortable.
`;

const TODAY = '2026-11-02';
const pp = (day: string, time: string) => instantAt(day, time);

const draft = parsePrescriptionText(PASTE, TODAY);
if (!draft) throw new Error('the pasted summary should parse');

const course: MedCourse = {
  id: 'c1',
  memberId: 'kid',
  patientName: draft.patient.name,
  diagnosis: draft.diagnosis,
  prescribedOn: draft.prescribedOn,
  startOn: '2026-11-02',
  drugs: draft.drugs,
  gaps: draft.gaps,
};
const [fluvir, pediarius, pediaprofen, pediacetamol] = course.drugs;
const log = (n: number, drugId: string, at: Date, extra: Partial<DoseLog> = {}): DoseLog => ({
  id: `l${n}`,
  memberId: 'kid',
  courseId: 'c1',
  drugId,
  givenAt: at.toISOString(),
  day: dayOf(at),
  ...extra,
});
/** What the family logged on 2 November. */
const logs: DoseLog[] = draft.doses.map((d, i) => log(i, d.drugId, new Date(d.givenAt)));

describe('reading a pasted prescription summary', () => {
  it('finds the patient, the diagnosis and the date', () => {
    expect(draft.patient).toEqual({ name: 'SOK VICHEA', age: '1Y 6M', gender: 'Male' });
    expect(draft.diagnosis).toBe('Influenza A');
    expect(draft.prescribedOn).toBe('2026-11-02');
    expect(draft.warnings).toEqual([]);
  });

  it('reads each medicine as the prescription says it, and nothing it does not say', () => {
    expect(draft.drugs.map((d) => [d.name, d.generic, d.kind])).toEqual([
      ['Fluvir', 'Oseltamivir', 'scheduled'],
      ['Pediarius', 'Desloratadine', 'scheduled'],
      ['Pediaprofen', 'Ibuprofen', 'asNeeded'],
      ['Pediacetamol', 'Paracetamol', 'asNeeded'],
    ]);
    expect(fluvir).toMatchObject({
      strength: '75 mg capsule (dissolved in 3 mL water)',
      dose: '1.0 mL (approx. 25 mg)',
      times: ['07:30', '19:30'],
      everyHours: 12,
      days: 5,
      withFood: true,
      minGapHours: null,
      maxPerDay: null,
    });
    expect(pediarius).toMatchObject({ times: ['18:00'], everyHours: 24, days: 5, dose: '2.0 mL (1.0 mg)' });
    expect(pediaprofen).toMatchObject({ times: [], minGapHours: 6, maxPerDay: 3, days: 3, dose: '2.5 mL (100 mg)', withFood: true });
    expect(pediaprofen.useWhen).toBe('fever > 38°C');
    // paracetamol is "as directed by weight/package": the app does not make up a dose
    expect(pediacetamol).toMatchObject({ minGapHours: 4, maxPerDay: null, days: 3, dose: 'As directed by weight/package' });
  });

  it('takes the spacing rules from the text: the same drug, and one drug after the other', () => {
    expect(draft.gaps).toEqual([{ a: pediaprofen.id, b: pediacetamol.id, hours: 3 }]);
  });

  it('finds the doses already given, in Phnom Penh time, and does not repeat the usual dose on them', () => {
    expect(draft.doses.map((d) => [d.drugId, d.givenAt, d.dose])).toEqual([
      [pediacetamol.id, '2026-11-02T05:40:00.000Z', ''],
      [fluvir.id, '2026-11-02T08:00:00.000Z', ''],
      [pediaprofen.id, '2026-11-02T10:00:00.000Z', ''],
      [pediarius.id, '2026-11-02T10:00:00.000Z', ''],
      [pediacetamol.id, '2026-11-02T14:00:00.000Z', ''],
    ]);
  });

  it('makes a course the server accepts', () => {
    expect(medCourseSchema.safeParse(course).success).toBe(true);
    for (const l of logs) expect(doseLogSchema.safeParse(l).success).toBe(true);
  });

  it('asks about what it could not know: alternating drugs with no gap written, a missing number of days', () => {
    const bare = parsePrescriptionText(
      JSON.stringify({
        patient: { name: 'Sok' },
        medications: [
          { name: 'Aaa', dose: '1 mL', frequency: 'Every 6 hours as needed', instructions: 'Alternate with Bbb', type: 'As-needed' },
          { name: 'Bbb', dose: '2 mL', frequency: 'Twice daily', total_days: 3 },
        ],
      }),
      TODAY,
    );
    expect(bare?.warnings).toEqual([
      { code: 'noDays', drug: 'Aaa' },
      { code: 'pairGap', drug: 'Aaa', other: 'Bbb' },
    ]);
    expect(bare?.gaps).toEqual([]);
    expect(bare?.prescribedOn).toBe('');
  });

  it('says so when a line of the log names a medicine that is not on the prescription', () => {
    const withUnknown = parsePrescriptionText(
      `${PASTE}\n`.replace('Medication Log (November 2, 2026)\n', 'Medication Log (November 2, 2026)\n * 1:00 PM: Zinc syrup\n'),
      TODAY,
    );
    expect(withUnknown?.warnings).toEqual([{ code: 'logDrug', text: 'Zinc syrup' }]);
    expect(withUnknown?.doses).toHaveLength(5);
  });

  it('returns nothing for text with no prescription in it (then the AI reads it)', () => {
    expect(parsePrescriptionText('Fluvir 1 mL twice a day for 5 days', TODAY)).toBeNull();
    expect(parsePrescriptionText('{"patient": {"name": "x"}}', TODAY)).toBeNull();
    expect(parsePrescriptionText('{ not json', TODAY)).toBeNull();
  });
});

describe('the smaller readers', () => {
  it('reads how often a medicine is given', () => {
    expect(parseFrequency('Twice daily (every 12 hours)', 'Scheduled Antiviral')).toMatchObject({ kind: 'scheduled', perDay: 2, everyHours: 12 });
    expect(parseFrequency('Once daily (Evening)')).toMatchObject({ kind: 'scheduled', perDay: 1, window: 'evening' });
    expect(parseFrequency('3 times a day')).toMatchObject({ perDay: 3, everyHours: 8 });
    expect(parseFrequency('every 8 hours')).toMatchObject({ kind: 'scheduled', perDay: 3, everyHours: 8 });
    expect(parseFrequency('Every 6 to 8 hours as needed (Max 3 doses/day)')).toMatchObject({ kind: 'asNeeded', minGapHours: 6, maxPerDay: 3, perDay: null });
    expect(parseFrequency('Every 4 to 6 hours as needed')).toMatchObject({ kind: 'asNeeded', minGapHours: 4 });
    expect(parseFrequency('PRN')).toMatchObject({ kind: 'asNeeded' });
    expect(parseFrequency('as directed')).toMatchObject({ kind: 'scheduled', perDay: null });
  });

  it('reads dates, ages and a pasted log on its own', () => {
    expect(parseLongDate('Medication Log (November 2, 2026)')).toBe('2026-11-02');
    expect(parseLongDate('2 Nov 2026')).toBe('2026-11-02');
    expect(parseLongDate('on 2026-11-02')).toBe('2026-11-02');
    expect(parseLongDate('February 30, 2026')).toBeNull();
    expect(ageInMonths('1Y 6M')).toBe(18);
    expect(ageInMonths('2 years')).toBe(24);
    expect(ageInMonths('7 months')).toBe(7);
    expect(ageInMonths('baby')).toBeNull();
    const only = parseDoseLog('17:30 - fluvir\n8 AM: Pediarius (3 mL)\nnothing here', draft.drugs, '2026-11-05');
    expect(only.day).toBe('2026-11-05');
    expect(only.doses.map((d) => [d.drugId, d.givenAt, d.dose])).toEqual([
      [fluvir.id, '2026-11-05T10:30:00.000Z', ''],
      [pediarius.id, '2026-11-05T01:00:00.000Z', '3 mL'],
    ]);
  });

  it('finds the JSON in a message, with words and code fences around it', () => {
    expect(extractJson('Here you go:\n```json\n{"a": {"b": "}"}}\n```\nthanks')?.value).toEqual({ a: { b: '}' } });
    expect(extractJson('no braces')).toBeNull();
  });

  it('matches the patient to the family member, by name and then by age', () => {
    const kids = [
      { id: 'a', name: 'Sok Vichea (Baby)', dateOfBirth: '2025-05-02' },
      { id: 'b', name: 'Sophea', dateOfBirth: '2018-01-01' },
    ];
    expect(matchMember({ name: 'SOK VICHEA', age: '1Y 6M' }, kids, '2026-11-02')).toBe('a');
    expect(matchMember({ name: 'Nobody Here' }, kids, '2026-11-02')).toBeNull();
    const twins = [
      { id: 'x', name: 'Chan Sok', dateOfBirth: '2010-01-01' },
      { id: 'y', name: 'Chan Sok', dateOfBirth: '2025-05-02' },
    ];
    expect(matchMember({ name: 'Chan Sok', age: '1Y 6M' }, twins, '2026-11-02')).toBe('y');
  });
});

describe('the spacing rules, on the real evening of 2 November', () => {
  const night = pp('2026-11-02', '21:05');

  it('keeps the fever reducers apart: each from itself and from the other', () => {
    // ibuprofen 5 PM -> not before 11 PM; paracetamol 9 PM -> 3 h after it is midnight
    const blocks = giveBlocks(course, pediaprofen, logs, pp('2026-11-02', '22:00'));
    expect(blocks.map((b) => b.kind).sort()).toEqual(['gap', 'pair']);
    expect(okFrom(course, pediaprofen, logs, night)).toEqual(pp('2026-11-03', '00:00'));
    // paracetamol 9 PM -> 4 h is 1 AM; ibuprofen at 5 PM was 3 h before 8 PM, long past
    expect(okFrom(course, pediacetamol, logs, night)).toEqual(pp('2026-11-03', '01:00'));
    expect(giveBlocks(course, pediacetamol, logs, pp('2026-11-03', '01:00'))).toEqual([]);
  });

  it('counts the doses in the last 24 hours against the most allowed', () => {
    const three = [
      log(10, pediaprofen.id, pp('2026-11-03', '00:00')),
      log(11, pediaprofen.id, pp('2026-11-03', '07:00')),
      log(12, pediaprofen.id, pp('2026-11-03', '13:30')),
    ];
    const blocks = giveBlocks(course, pediaprofen, three, pp('2026-11-03', '20:00'));
    expect(blocks).toEqual([{ kind: 'max', count: 3, max: 3, until: pp('2026-11-04', '00:00') }]);
    expect(okFrom(course, pediaprofen, three, pp('2026-11-03', '20:00'))).toEqual(pp('2026-11-04', '00:00'));
  });

  it('does not count a skipped dose, and looks both ways when a dose is added after the fact', () => {
    const skipped = [log(20, pediaprofen.id, pp('2026-11-03', '10:00'), { skipped: true })];
    expect(giveBlocks(course, pediaprofen, skipped, pp('2026-11-03', '11:00'))).toEqual([]);
    // 5 PM is already logged: a dose entered for 3 PM the same day is too close to it
    expect(giveBlocks(course, pediaprofen, logs, pp('2026-11-02', '15:00')).map((b) => b.kind)).toContain('gap');
  });

  it('ends an as-needed drug after its days, and a scheduled one after its last dose', () => {
    expect(giveBlocks(course, pediaprofen, [], pp('2026-11-05', '10:00'))).toEqual([{ kind: 'ended' }]);
    expect(okFrom(course, pediaprofen, [], pp('2026-11-05', '10:00'))).toBeNull();
    const all = Array.from({ length: 10 }, (_, i) => log(100 + i, fluvir.id, pp('2026-11-02', '08:00') && new Date(Date.UTC(2026, 10, 2 + i, 0, 0))));
    expect(giveBlocks(course, fluvir, all, pp('2026-11-09', '08:00'))).toEqual([{ kind: 'ended' }]);
  });
});

describe('the plan for 2 and 3 November', () => {
  it('skips the evening Fluvir on the first day: it was started at 3 PM and the next dose is 12 hours on', () => {
    const slots = planSlots(course, fluvir, logs, pp('2026-11-02', '21:05'), '2026-11-03');
    expect(slots.map((s) => [s.day, s.slot, s.state])).toEqual([
      ['2026-11-02', '19:30', 'dropped'],
      ['2026-11-03', '07:30', 'upcoming'],
      ['2026-11-03', '19:30', 'upcoming'],
    ]);
    // the 7:30 AM slot before the first dose is not a missed dose: the course had not started
    expect(slots.some((s) => s.slot === '07:30' && s.day === '2026-11-02')).toBe(false);
  });

  it('counts the 5 PM Pediarius as the evening dose, and plans the next one for the following evening', () => {
    const slots = planSlots(course, pediarius, logs, pp('2026-11-02', '21:05'), '2026-11-03');
    expect(slots.map((s) => [s.day, s.slot, s.state])).toEqual([
      ['2026-11-02', '18:00', 'given'],
      ['2026-11-03', '18:00', 'upcoming'],
    ]);
  });

  it('shows what each medicine is waiting for, at 9:05 PM', () => {
    const now = pp('2026-11-02', '21:05');
    const profen = drugStatus(course, pediaprofen, logs, now);
    expect(profen.okFrom).toEqual(pp('2026-11-03', '00:00'));
    expect(profen.last24h).toBe(1);
    expect(profen.endsOn).toBe('2026-11-04');
    const flu = drugStatus(course, fluvir, logs, now);
    expect(flu).toMatchObject({ given: 1, total: 10 });
    expect(flu.next).toMatchObject({ day: '2026-11-03', slot: '07:30' });
    // 10 doses starting with the 3 PM one: the 10th is the morning of 7 November
    expect(flu.endsOn).toBe('2026-11-07');
  });

  it('turns a planned dose due, then late, then missed, and a missed dose is made up at the end', () => {
    const state = (time: string) =>
      planSlots(course, fluvir, logs, pp('2026-11-03', time), '2026-11-03').find((s) => s.slot === '07:30' && s.day === '2026-11-03')?.state;
    expect(state('07:00')).toBe('upcoming');
    expect(state('07:35')).toBe('due');
    expect(state('08:20')).toBe('late');
    expect(state('10:45')).toBe('missed');
    const flu = drugStatus(course, fluvir, logs, pp('2026-11-03', '12:00'));
    // one dose given and one missed: nine still to give, so it runs a little past the planned five days
    expect(flu.given).toBe(1);
    expect(flu.endsOn).toBe('2026-11-07');
  });

  it('stops the reminder once the dose is logged against its planned time, even when it is given late', () => {
    const given = [...logs, log(30, fluvir.id, pp('2026-11-03', '08:10'), { slot: '07:30' })];
    const slots = planSlots(course, fluvir, given, pp('2026-11-03', '08:15'), '2026-11-03');
    expect(slots.find((s) => s.day === '2026-11-03' && s.slot === '07:30')?.state).toBe('given');
    // 12 hours after 8:10 AM is 8:10 PM; the 7:30 PM slot is 11 h 20 min on, past the 9 h minimum, so it stays planned
    expect(slots.find((s) => s.day === '2026-11-03' && s.slot === '19:30')?.state).toBe('upcoming');
  });

  it('marks a skipped dose as skipped and gives no reminder for it', () => {
    const skipped = [...logs, log(31, fluvir.id, pp('2026-11-03', '08:00'), { slot: '07:30', skipped: true })];
    const slots = planSlots(course, fluvir, skipped, pp('2026-11-03', '08:15'), '2026-11-03');
    expect(slots.find((s) => s.day === '2026-11-03' && s.slot === '07:30')?.state).toBe('skipped');
    expect(doseReminders([course], skipped, pp('2026-11-03', '08:15'))).toEqual([]);
  });
});

describe('the reminders', () => {
  it('asks for the 7:30 dose at 7:30, with one key per dose and stage', () => {
    expect(doseReminders([course], logs, pp('2026-11-03', '07:00'))).toEqual([]);
    const due = doseReminders([course], logs, pp('2026-11-03', '07:40'));
    expect(due.map((r) => [r.key, r.stage, r.drug.name])).toEqual([[`med:c1:${fluvir.id}:2026-11-03:07:30:due`, 'due', 'Fluvir']]);
    // the same moment again asks for the same thing (the job's dedupe key stops a repeat)
    expect(doseReminders([course], logs, pp('2026-11-03', '07:40')).map((r) => r.key)).toEqual(due.map((r) => r.key));
    const late = doseReminders([course], logs, pp('2026-11-03', '08:30'));
    expect(late.map((r) => [r.key, r.stage])).toEqual([[`med:c1:${fluvir.id}:2026-11-03:07:30:late`, 'late']]);
    // long after, nothing is nagged about
    expect(doseReminders([course], logs, pp('2026-11-03', '11:00'))).toEqual([]);
  });

  it('does not remind for a dose that is not due because it would be too soon after the last one', () => {
    // 7:30 PM on the first day is 4.5 hours after the 3 PM dose
    expect(doseReminders([course], logs, pp('2026-11-02', '19:40'))).toEqual([]);
  });

  it('is quiet for a stopped course and for as-needed medicines', () => {
    expect(doseReminders([{ ...course, stopped: true }], logs, pp('2026-11-03', '07:40'))).toEqual([]);
    expect(doseReminders([course], logs, pp('2026-11-03', '03:00'))).toEqual([]);
  });
});

describe('the records', () => {
  it('refuses a dose whose day does not match its time, and a course whose gap names a drug that is not in it', () => {
    expect(doseLogSchema.safeParse({ ...logs[0], day: '2026-11-03' }).success).toBe(false);
    expect(medCourseSchema.safeParse({ ...course, gaps: [{ a: pediaprofen.id, b: 'nope', hours: 3 }] }).success).toBe(false);
    expect(medCourseSchema.safeParse({ ...course, drugs: [{ ...fluvir, times: [] }] }).success).toBe(false);
  });
});

describe('the shortcut line (Home and Explore)', () => {
  it('shows the soonest planned dose, and puts one that is due now first', () => {
    const night = medicineGlance([course], logs, pp('2026-11-02', '21:05'));
    expect(night).toMatchObject({ memberId: 'kid', drug: 'Fluvir', due: false });
    expect(night?.at).toEqual(pp('2026-11-03', '07:30'));
    const due = medicineGlance([course], logs, pp('2026-11-03', '07:40'));
    expect(due).toMatchObject({ drug: 'Fluvir', due: true });
  });

  it('says only that a plan is going when only as-needed medicines are', () => {
    const asNeeded = { ...course, drugs: course.drugs.filter((d) => d.kind === 'asNeeded'), gaps: [] };
    expect(medicineGlance([asNeeded], logs, pp('2026-11-03', '07:40'))).toEqual({ memberId: 'kid', drug: null, at: null, due: false });
  });

  it('shows nothing when there is no current course', () => {
    expect(medicineGlance([], logs, pp('2026-11-03', '07:40'))).toBeNull();
    expect(medicineGlance([{ ...course, stopped: true }], logs, pp('2026-11-03', '07:40'))).toBeNull();
  });
});

describe('the amount of a dose', () => {
  it('knows whether the plan names an amount to fill in', () => {
    expect(hasAmount('1.0 mL (approx. 25 mg)')).toBe(true);
    expect(hasAmount('2 tablets')).toBe(true);
    expect(hasAmount('As directed by weight/package')).toBe(false);
    expect(hasAmount('')).toBe(false);
  });

  it('fills in the plan amount, or else the amount of the dose given last, and never makes one up', () => {
    const profen = { id: 'pediaprofen', dose: '2.5 mL (100 mg)' };
    const paracetamol = { id: 'pediacetamol', dose: 'As directed by weight/package' };
    const dose = (n: number, drugId: string, time: string, extra: Partial<DoseLog> = {}) => log(n, drugId, pp('2026-11-03', time), extra);
    // the plan's own amount wins over whatever was given before
    expect(usualAmount(profen, [dose(1, 'pediaprofen', '08:00', { dose: '2 mL' })])).toBe('2.5 mL (100 mg)');
    // "as directed" with nothing given before has nothing to fill in
    expect(usualAmount(paracetamol, [])).toBe('');
    expect(usualAmount(paracetamol, [dose(2, 'pediaprofen', '08:00', { dose: '2.5 mL' }), dose(3, 'pediacetamol', '09:00')])).toBe('');
    // the last dose with an amount of that medicine, whatever order the list is in; a skipped one or one without a number does not count
    const given = [
      dose(4, 'pediacetamol', '14:00', { dose: '3 mL' }),
      dose(5, 'pediacetamol', '09:00', { dose: '2.5 mL' }),
      dose(6, 'pediacetamol', '20:00', { skipped: true, dose: '9 mL' }),
      dose(7, 'pediacetamol', '21:00', { dose: 'a little' }),
      dose(8, 'pediaprofen', '22:00', { dose: '5 mL' }),
    ];
    expect(usualAmount(paracetamol, given)).toBe('3 mL');
  });
});

describe('the dose history', () => {
  const night = log(90, 'pediaprofen', pp('2026-11-03', '02:00'));
  const morning = log(91, 'fluvir', pp('2026-11-03', '07:33'));

  it('lists every dose of 2 November in the order given, and the newest day first', () => {
    const days = dosesByDay([...logs, morning, night]);
    expect(days.map((d) => d.day)).toEqual(['2026-11-03', '2026-11-02']);
    // the five doses of 2 November, from the pasted log
    const nov2 = days[1].doses;
    expect(nov2).toHaveLength(5);
    expect(nov2.map((d) => d.drugId)).toEqual(['pediacetamol', 'fluvir', expect.any(String), expect.any(String), 'pediacetamol']);
    expect(nov2.map((d) => Date.parse(d.givenAt))).toEqual([...nov2.map((d) => Date.parse(d.givenAt))].sort((a, b) => a - b));
    expect(days[0].doses.map((d) => d.id)).toEqual(['l90', 'l91']);
  });

  it('files a dose after midnight under the next day, as the Phnom Penh clock does', () => {
    const [only] = dosesByDay([night]);
    expect(only.day).toBe('2026-11-03');
  });

  it('is empty when nothing was given', () => {
    expect(dosesByDay([])).toEqual([]);
  });
});

describe('linking a prescription to the illness in Health', () => {
  const illness = (id: string, date: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'Illness',
    memberId: 'kid',
    date,
    status: 'Active',
    ...extra,
  });

  it('finds the illness written down on the day of the prescription', () => {
    const flu = illness('flu-a', '2026-11-02');
    expect(illnessFor([flu], course)?.id).toBe('flu-a');
  });

  it('takes the nearest day when there are two, so a cold from two days earlier does not win', () => {
    const cold = illness('cold', '2026-10-31');
    const flu = illness('flu-a', '2026-11-02');
    expect(illnessFor([cold, flu], course)?.id).toBe('flu-a');
    expect(illnessFor([flu, cold], course)?.id).toBe('flu-a');
  });

  it('prefers the current illness when two are the same distance away', () => {
    const recovered = illness('old', '2026-11-01', { status: 'Recovered' });
    const current = illness('new', '2026-11-03');
    expect(illnessFor([recovered, current], course)?.id).toBe('new');
  });

  it('never picks another person’s illness, a record that is not an illness, or one from long ago', () => {
    expect(illnessFor([illness('x', '2026-11-02', { memberId: 'other' })], course)).toBeNull();
    expect(illnessFor([illness('v', '2026-11-02', { type: 'Vaccine' })], course)).toBeNull();
    expect(illnessFor([illness('old', '2026-09-01')], course)).toBeNull();
    expect(illnessFor([], course)).toBeNull();
  });

  it('keeps the link on a course the server accepts', () => {
    expect(medCourseSchema.safeParse({ ...course, illnessId: 'flu-a' }).data?.illnessId).toBe('flu-a');
    expect(medCourseSchema.safeParse({ ...course, illnessId: null }).success).toBe(true);
  });
});

describe('a time typed in a message', () => {
  const now = pp('2026-11-03', '10:00'); // 10 AM on 3 November
  const when = (text: string, day?: string) => parseWhen(text, { now, day });

  it('reads clock times in the usual ways', () => {
    expect(when('7:30')).toEqual({ day: '2026-11-03', time: '07:30' });
    expect(when('7:30 PM', '2026-11-02')).toEqual({ day: '2026-11-02', time: '19:30' });
    expect(when('7.30pm', '2026-11-02')).toEqual({ day: '2026-11-02', time: '19:30' });
    expect(when('19:30', '2026-11-02')).toEqual({ day: '2026-11-02', time: '19:30' });
    expect(when('9 am')).toEqual({ day: '2026-11-03', time: '09:00' });
    expect(when('12 am', '2026-11-02')).toEqual({ day: '2026-11-02', time: '00:00' });
    expect(when('12 pm', '2026-11-02')).toEqual({ day: '2026-11-02', time: '12:00' });
    expect(when('730pm', '2026-11-02')).toEqual({ day: '2026-11-02', time: '19:30' });
  });

  it('reads Khmer digits and words', () => {
    expect(when('ម៉ោង ៧:៣០ ល្ងាច', '2026-11-02')).toEqual({ day: '2026-11-02', time: '19:30' });
    expect(when('៧:៣០ ព្រឹក')).toEqual({ day: '2026-11-03', time: '07:30' });
    expect(when('២ យប់', '2026-11-03')).toEqual({ day: '2026-11-03', time: '02:00' });
    expect(when('៩ យប់', '2026-11-02')).toEqual({ day: '2026-11-02', time: '21:00' });
    expect(when('ម្សិលមិញ ៩ ល្ងាច')).toEqual({ day: '2026-11-02', time: '21:00' });
  });

  it('reads a day with the time', () => {
    expect(when('yesterday 9 PM')).toEqual({ day: '2026-11-02', time: '21:00' });
    expect(when('today 8:15')).toEqual({ day: '2026-11-03', time: '08:15' });
    expect(when('2 Nov 21:00')).toEqual({ day: '2026-11-02', time: '21:00' });
    expect(when('Nov 2 9pm')).toEqual({ day: '2026-11-02', time: '21:00' });
    expect(when('2026-11-02 12:40')).toEqual({ day: '2026-11-02', time: '12:40' });
  });

  it('puts a time that has not come yet on the day before, when no day is said', () => {
    expect(when('9 PM')).toEqual({ day: '2026-11-02', time: '21:00' });
    expect(when('9:55')).toEqual({ day: '2026-11-03', time: '09:55' });
  });

  it('says nothing when there is no time to read', () => {
    expect(when('')).toBeNull();
    expect(when('later')).toBeNull();
    expect(when('25:00')).toBeNull();
    expect(when('7:75')).toBeNull();
    expect(when('13 pm')).toBeNull();
  });
});

describe('a checked prescription becoming records', () => {
  it('makes a course the server accepts, with the drugs tidied', () => {
    const made = courseFromDraft(draft, { id: 'new', memberId: 'kid', today: '2026-11-03', illnessId: 'flu-a' });
    expect(medCourseSchema.safeParse(made).success).toBe(true);
    expect(made).toMatchObject({
      id: 'new',
      memberId: 'kid',
      diagnosis: 'Influenza A',
      prescribedOn: '2026-11-02',
      startOn: '2026-11-02',
      illnessId: 'flu-a',
      stopped: null,
    });
    expect(made.drugs.map((d) => d.name)).toEqual(['Fluvir', 'Pediarius', 'Pediaprofen', 'Pediacetamol']);
    expect(made.gaps).toHaveLength(1);
  });

  it('uses today when the prescription has no date', () => {
    const made = courseFromDraft({ ...draft, prescribedOn: '' }, { id: 'new', memberId: 'kid', today: '2026-11-03' });
    expect(made.prescribedOn).toBe('2026-11-03');
    expect(made.startOn).toBe('2026-11-03');
    expect(made.illnessId).toBeNull();
  });

  it('writes the doses of a pasted log in order, with the amount, each against the time it answers', () => {
    const made = courseFromDraft(draft, { id: 'new', memberId: 'kid', today: '2026-11-03' });
    let n = 0;
    const written = logsFromDraft(made, draft.doses, 'Dad', () => `d${n++}`);
    expect(written).toHaveLength(5);
    expect(written.map((l) => l.day)).toEqual(Array(5).fill('2026-11-02'));
    expect(written.map((l) => l.givenAt)).toEqual([...written.map((l) => l.givenAt)].sort());
    // the usual amount is filled in; "as directed by weight" has none to fill in
    expect(written.find((l) => l.drugId === 'fluvir')?.dose).toBe('1.0 mL (approx. 25 mg)');
    expect(written.find((l) => l.drugId === 'pediaprofen')?.dose).toBe('2.5 mL (100 mg)');
    expect(written.filter((l) => l.drugId === 'pediacetamol').every((l) => l.dose === undefined)).toBe(true);
  });

  it('repeats the amount of the dose before for a medicine that is "as directed by weight"', () => {
    const made = courseFromDraft(draft, { id: 'new', memberId: 'kid', today: '2026-11-03' });
    const firstParacetamol = draft.doses.filter((d) => d.drugId === 'pediacetamol').sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt))[0];
    const withAmount = draft.doses.map((d) => (d === firstParacetamol ? { ...d, dose: '2.5 mL' } : d));
    let n = 0;
    const written = logsFromDraft(made, withAmount, 'Dad', () => `d${n++}`);
    const paracetamol = written.filter((l) => l.drugId === 'pediacetamol');
    expect(paracetamol.length).toBeGreaterThan(1);
    expect(paracetamol.map((l) => l.dose)).toEqual(paracetamol.map(() => '2.5 mL'));
    // the 5 PM Pediarius answers the evening dose
    expect(written.find((l) => l.drugId === 'pediarius')?.slot).toBe('18:00');
    expect(written.every((l) => l.by === 'Dad' && doseLogSchema.safeParse(l).success)).toBe(true);
  });
});

describe('a dose given late, and a dose given twice', () => {
  const evening = (n: number, drugId: string, time: string, extra: Partial<DoseLog> = {}) => log(n, drugId, pp('2026-11-03', time), extra);
  const now = pp('2026-11-03', '22:10');

  it('counts the evening Pediarius given four hours late as that evening’s dose, not an extra beside a planned one that was "skipped"', () => {
    const all = [...logs, evening(70, 'pediarius', '22:09')];
    const slots = planSlots(course, pediarius, all, now, '2026-11-03');
    const tonight = slots.find((s) => s.day === '2026-11-03' && s.slot === '18:00');
    expect(tonight).toMatchObject({ state: 'given', log: { id: 'l70' } });
    expect(slots.some((s) => s.state === 'dropped' && s.day === '2026-11-03')).toBe(false);
    // and a dose logged now is tagged with the planned time it answers
    expect(answeringSlot(course, pediarius, logs, pp('2026-11-03', '22:09'))).toBe('18:00');
  });

  it('lets a late dose answer its planned time up to half an interval later, and no further', () => {
    // twice a day: 6 hours either side is the limit on the late side
    expect(answeringSlot(course, fluvir, [], pp('2026-11-03', '13:00'))).toBe('07:30'); // 5.5 h after 7:30
    expect(answeringSlot(course, fluvir, [], pp('2026-11-03', '14:00'))).toBeNull(); // 6.5 h after 7:30, 5.5 h before 7:30 PM: answers neither
    expect(answeringSlot(course, fluvir, [], pp('2026-11-03', '17:30'))).toBe('19:30'); // 2 h early
    expect(answeringSlot(course, fluvir, [], pp('2026-11-03', '22:01'))).toBe('19:30'); // 2.5 h late
    // an early dose is still only 2.5 hours early
    expect(answeringSlot(course, fluvir, [], pp('2026-11-03', '04:30'))).toBeNull();
  });

  it('gives the planned dose to the nearer of two doses, and leaves the other as an extra', () => {
    const all = [...logs, evening(71, 'fluvir', '07:33', { slot: '07:30' }), evening(72, 'fluvir', '18:01'), evening(73, 'fluvir', '22:01')];
    const slots = planSlots(course, fluvir, all, now, '2026-11-03');
    expect(slots.find((s) => s.day === '2026-11-03' && s.slot === '19:30')).toMatchObject({ state: 'given', log: { id: 'l72' } });
    // the second dose answers nothing: it still counts as given, so the course is shorter by one
    expect(drugStatus(course, fluvir, all, now).given).toBe(4);
  });

  it('keeps the planned time on a dose that was skipped for the spacing rules, not the moment it would be allowed', () => {
    const slots = planSlots(course, fluvir, [...logs, evening(74, 'fluvir', '22:01')], now, '2026-11-03');
    const dropped = slots.find((s) => s.day === '2026-11-02' && s.slot === '19:30');
    expect(dropped).toMatchObject({ state: 'dropped' });
    expect(dropped?.dueAt.toISOString()).toBe(dropped?.at.toISOString());
  });

  it('does not let a late dose steal the next planned time', () => {
    const slots = planSlots(course, fluvir, [log(75, 'fluvir', pp('2026-11-04', '06:00'))], pp('2026-11-04', '06:10'), '2026-11-04');
    expect(slots.find((s) => s.day === '2026-11-04' && s.slot === '07:30')).toMatchObject({ state: 'given', log: { id: 'l75' } });
  });
});

describe('writing an amount', () => {
  it('writes the unit of volume one way, and leaves anything else as typed', () => {
    expect(tidyAmount('2.5 ml')).toBe('2.5 mL');
    expect(tidyAmount('2.5ml')).toBe('2.5 mL');
    expect(tidyAmount(' 1.0 ML ')).toBe('1.0 mL');
    expect(tidyAmount('2.5 mL (100 mg)')).toBe('2.5 mL (100 mg)');
    expect(tidyAmount('1 ml, then 1 ml')).toBe('1 mL, then 1 mL');
    expect(tidyAmount('2 tablets')).toBe('2 tablets');
    expect(tidyAmount('mild')).toBe('mild');
    expect(tidyAmount('3 mlx')).toBe('3 mlx');
  });
});

describe('doses given sooner than the plan allows', () => {
  const at3 = (n: number, drugId: string, day: string, time: string, extra: Partial<DoseLog> = {}) => log(n, drugId, pp(day, time), extra);

  it('flags a second Fluvir four hours after the first, and only the later one', () => {
    const all = [at3(80, 'fluvir', '2026-11-03', '07:33'), at3(81, 'fluvir', '2026-11-03', '18:01'), at3(82, 'fluvir', '2026-11-03', '22:01')];
    const warned = doseWarnings([course], all);
    expect([...warned.keys()]).toEqual(['l82']);
    expect(warned.get('l82')?.[0]).toMatchObject({ kind: 'gap', lastAt: pp('2026-11-03', '18:01') });
  });

  it('flags ibuprofen half an hour after paracetamol (the rule between the two), and not a dose given when it was allowed', () => {
    const warned = doseWarnings(
      [course],
      [at3(83, 'pediacetamol', '2026-11-03', '21:00'), at3(84, 'pediaprofen', '2026-11-03', '21:30'), at3(85, 'pediacetamol', '2026-11-04', '01:00')],
    );
    expect(warned.get('l84')?.[0]).toMatchObject({ kind: 'pair', otherId: 'pediacetamol', hours: 3 });
    // paracetamol again 4 hours after its own last dose and 3.5 hours after the ibuprofen: allowed
    expect(warned.has('l85')).toBe(false);
  });

  it('ignores a skipped dose, and says nothing for the real evening of 2 November', () => {
    expect(doseWarnings([course], [...logs, at3(86, 'fluvir', '2026-11-02', '15:30', { skipped: true })]).size).toBe(0);
  });
});

describe('closing a course because the person has recovered', () => {
  const flu = { status: 'Active' };
  const mine = { id: 'a', illnessId: 'flu-a' };

  it('marks the illness it treats as recovered', () => {
    expect(recoveryClosesIllness(mine, flu, [mine])).toBe(true);
    expect(recoveryClosesIllness(mine, { status: 'Recovering' }, [mine])).toBe(true);
  });

  it('leaves the illness alone when another course for it is still running, so it is still being treated', () => {
    expect(recoveryClosesIllness(mine, flu, [mine, { id: 'b', illnessId: 'flu-a' }])).toBe(false);
    // a course for a different illness does not matter
    expect(recoveryClosesIllness(mine, flu, [mine, { id: 'c', illnessId: 'cold' }])).toBe(true);
  });

  it('has no illness to mark when the course is not linked to one, or the illness is already over', () => {
    expect(recoveryClosesIllness({ id: 'a', illnessId: null }, flu, [])).toBe(false);
    expect(recoveryClosesIllness(mine, undefined, [mine])).toBe(false);
    expect(recoveryClosesIllness(mine, { status: 'Recovered' }, [mine])).toBe(false);
    expect(recoveryClosesIllness(mine, { status: 'Completed' }, [mine])).toBe(false);
  });
});

describe('changing the time of a dose that was written down', () => {
  it('saves the new time and day, keeping everything else the dose had', () => {
    const course = { id: 'c1', memberId: 'm1' };
    const drug = { id: 'd1' };
    const before = doseLogFor(course, drug, instantAt('2026-12-03', '19:30'), { id: 'dose-1', by: 'Mom', dose: '5 mL', slot: '19:30' });
    const after = doseLogFor(course, drug, instantAt('2026-12-04', '07:15'), { ...before, note: 'after breakfast' });
    expect(after.givenAt).toBe(instantAt('2026-12-04', '07:15').toISOString());
    expect(after.day).toBe('2026-12-04');
    expect(after).toMatchObject({ id: 'dose-1', by: 'Mom', dose: '5 mL', slot: '19:30', note: 'after breakfast', memberId: 'm1', courseId: 'c1' });
    expect(doseLogSchema.safeParse(after).success).toBe(true);
  });
});

describe('"Other time" under a medicine notification', () => {
  it('opens the medicine plan with the dose sheet for that medicine and planned time', () => {
    const url = new URL(giveLink({ courseId: 'c 1', drugId: 'd&2', slot: '07:30' }), 'https://app.example');
    expect(url.pathname).toBe('/health');
    expect(Object.fromEntries(url.searchParams)).toEqual({ open: 'medicine', give: 'c 1', drug: 'd&2', slot: '07:30' });
    expect(new URL(giveLink({ courseId: 'c1', drugId: 'd2', slot: null }), 'https://app.example').searchParams.has('slot')).toBe(false);
  });
});
