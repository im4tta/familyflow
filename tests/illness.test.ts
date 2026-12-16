import { describe, expect, it } from 'vitest';
import {
  homeCoursesOf,
  illnessDay,
  illnessTitleFrom,
  knownMedicines,
  parseQuickEntry,
  planQuickGive,
  type QuickGive,
  symptomLogSchema,
} from '../shared/illness';
import { type DoseLog, giveBlocks, instantAt, type MedCourse, medCourseSchema } from '../shared/medicine';

const pp = (day: string, time: string) => instantAt(day, time);
let n = 0;
const makeId = () => `id${++n}`;

const prescription: MedCourse = {
  id: 'rx',
  memberId: 'vichea',
  patientName: null,
  diagnosis: 'Flu A',
  prescribedOn: '2026-11-28',
  startOn: '2026-11-28',
  prescriber: null,
  notes: null,
  drugs: [
    {
      id: 'fluvir',
      name: 'FLUVIR',
      generic: 'Oseltamivir',
      strength: null,
      dose: '1 mL',
      kind: 'scheduled',
      times: ['07:30', '19:30'],
      everyHours: 12,
      minGapHours: null,
      maxPerDay: null,
      days: 5,
      instructions: null,
      useWhen: null,
      withFood: null,
    },
  ],
  gaps: [],
  stopped: null,
  illnessId: 'flu',
};

const give = (over: Partial<QuickGive> = {}): QuickGive => ({
  memberId: 'vichea',
  illnessId: 'fever',
  illnessTitle: 'Fever',
  name: 'Paracetamol',
  amount: '6 mL',
  strength: '120 mg/5 mL',
  at: pp('2026-11-30', '08:00'),
  by: 'Kosal',
  ...over,
});

describe('home medicine', () => {
  it('starts a home-medicine list for the illness, with the guide’s spacing for a medicine it knows', () => {
    const { course, changed, drug, log } = planQuickGive(give(), [prescription], makeId);
    expect(changed).toBe(true);
    expect(medCourseSchema.safeParse(course).success).toBe(true);
    expect(course).toMatchObject({ memberId: 'vichea', home: true, illnessId: 'fever', diagnosis: 'Fever', startOn: '2026-11-30' });
    expect(drug).toMatchObject({ name: 'Paracetamol', kind: 'asNeeded', minGapHours: 4, maxPerDay: 4, dose: '6 mL', strength: '120 mg/5 mL' });
    expect(log).toMatchObject({ courseId: course.id, drugId: drug.id, dose: '6 mL', by: 'Kosal', day: '2026-11-30' });
    // The spacing rules then apply as for any medicine.
    const blocks = giveBlocks(course, drug, [log], pp('2026-11-30', '10:00'));
    expect(blocks.map((b) => b.kind)).toEqual(['gap']);
  });

  it('a medicine the guide does not know has no spacing of its own, and the brand name keeps the generic', () => {
    expect(planQuickGive(give({ name: 'Smecta', amount: '1 sachet', strength: null }), [], makeId).drug).toMatchObject({
      minGapHours: null,
      maxPerDay: null,
      generic: null,
    });
    expect(planQuickGive(give({ name: 'Panadol' }), [], makeId).drug).toMatchObject({ generic: 'Paracetamol', minGapHours: 4 });
  });

  it('gives again from the same list, remembers the amount and keeps the medicine going past its first days', () => {
    const first = planQuickGive(give(), [], makeId);
    const again = planQuickGive(give({ name: 'paracetamol', amount: '7 mL', at: pp('2026-12-04', '09:00') }), [first.course], makeId);
    expect(again.course.id).toBe(first.course.id);
    expect(again.drug.id).toBe(first.drug.id);
    expect(again.drug).toMatchObject({ dose: '7 mL', days: 5 });
    expect(again.changed).toBe(true);
    // The same amount on the same day changes nothing.
    const same = planQuickGive(give({ at: pp('2026-11-30', '14:00') }), [first.course], makeId);
    expect(same.changed).toBe(false);
  });

  it('a dose given before the list began moves its start back', () => {
    const first = planQuickGive(give(), [], makeId);
    const earlier = planQuickGive(give({ at: pp('2026-11-29', '21:00') }), [first.course], makeId);
    expect(earlier.course).toMatchObject({ startOn: '2026-11-29', prescribedOn: '2026-11-29' });
    expect(earlier.course.drugs[0].days).toBe(4);
  });

  it('a medicine that is on a current prescription is written there: the doctor’s plan wins', () => {
    const { course, changed, drug } = planQuickGive(give({ name: 'fluvir', amount: '1 mL' }), [prescription], makeId);
    expect(course.id).toBe('rx');
    expect(changed).toBe(false);
    expect(drug.id).toBe('fluvir');
    // Not someone else's prescription, and not a stopped one.
    expect(planQuickGive(give({ name: 'fluvir', memberId: 'sophea' }), [prescription], makeId).course.id).not.toBe('rx');
    expect(planQuickGive(give({ name: 'fluvir' }), [{ ...prescription, stopped: true }], makeId).course.home).toBe(true);
  });

  it('lists the medicines given before, this child’s first, with the amount used last time', () => {
    const home = planQuickGive(give(), [], makeId);
    const other = planQuickGive(give({ memberId: 'sophea', name: 'Ibuprofen', amount: '5 mL', strength: '100 mg/5 mL' }), [], makeId);
    const logs: DoseLog[] = [home.log, other.log];
    const known = knownMedicines([prescription, home.course, other.course], logs, 'vichea');
    expect(known.map((k) => [k.name, k.amount, k.mine])).toEqual([
      ['Paracetamol', '6 mL', true],
      ['Ibuprofen', '5 mL', false],
      ['FLUVIR', '1 mL', true],
    ]);
  });

  it('knows which home lists stop when an illness is over, and the illness’s day', () => {
    const home = planQuickGive(give(), [prescription], makeId).course;
    expect(homeCoursesOf([prescription, home], 'fever').map((c) => c.id)).toEqual([home.id]);
    expect(homeCoursesOf([prescription, home], 'flu')).toEqual([]);
    expect(illnessDay({ date: '2026-11-28' }, '2026-11-30')).toBe(3);
    expect(illnessTitleFrom(38.4, [])).toBe('fever');
    expect(illnessTitleFrom(null, ['cough'])).toBe('cough');
    expect(illnessTitleFrom(37, [])).toBeNull();
  });
});

describe('a temperature or symptom', () => {
  it('needs a temperature, a symptom or a note, and a day that matches its time', () => {
    const at = pp('2026-11-30', '08:00').toISOString();
    expect(symptomLogSchema.safeParse({ id: 's', memberId: 'vichea', at, day: '2026-11-30', celsius: 38.5, symptoms: [] }).success).toBe(true);
    expect(symptomLogSchema.safeParse({ id: 's', memberId: 'vichea', at, day: '2026-11-30', symptoms: ['cough'] }).success).toBe(true);
    expect(symptomLogSchema.safeParse({ id: 's', memberId: 'vichea', at, day: '2026-11-30', symptoms: [] }).success).toBe(false);
    expect(symptomLogSchema.safeParse({ id: 's', memberId: 'vichea', at, day: '2026-11-29', celsius: 38, symptoms: [] }).success).toBe(false);
    expect(symptomLogSchema.safeParse({ id: 's', memberId: 'vichea', at, day: '2026-11-30', celsius: 50, symptoms: [] }).success).toBe(false);
  });
});

describe('typing it in one line', () => {
  const now = pp('2026-11-30', '21:00');
  const read = (line: string, known: string[] = ['Paracetamol', 'FLUVIR']) => parseQuickEntry(line, { now, known });

  it('reads a medicine, an amount and a time', () => {
    expect(read('paracetamol 5ml 8pm')).toEqual({ medicine: 'Paracetamol', amount: '5 mL', day: '2026-11-30', time: '20:00', celsius: null, symptoms: [] });
    expect(read('Fluvir 1 mL at 7:30')).toMatchObject({ medicine: 'FLUVIR', amount: '1 mL', time: '07:30' });
    expect(read('gave Smecta 1 sachet')).toMatchObject({ medicine: 'Smecta', amount: '1 sachet', time: null });
    expect(read('Nurofen 2,5 ml', [])).toMatchObject({ medicine: 'Ibuprofen', amount: '2.5 mL' });
  });

  it('reads a temperature and symptoms, and a fever from a high temperature', () => {
    expect(read('temp 38.6 coughing, runny nose')).toMatchObject({ medicine: null, celsius: 38.6, symptoms: ['fever', 'cough', 'runnyNose'] });
    expect(read('Paracetamol 6 mL, 39.2°C at 9pm')).toMatchObject({ medicine: 'Paracetamol', amount: '6 mL', celsius: 39.2, time: '21:00' });
    expect(read('37.2 tired')).toMatchObject({ celsius: 37.2, symptoms: ['tired'] });
    // A bare number with no decimal and no °/temp is not taken for a temperature.
    expect(read('paracetamol 38 mg')).toMatchObject({ amount: '38 mg', celsius: null });
  });

  it('reads Khmer digits and words', () => {
    expect(read('ប៉ារ៉ាសេតាម៉ុល ៥ml ក្អក', [])).toMatchObject({ medicine: 'Paracetamol', amount: '5 mL', symptoms: ['cough'] });
  });

  it('reads yesterday', () => {
    expect(read('paracetamol 5 mL yesterday 10pm')).toMatchObject({ day: '2026-11-29', time: '22:00' });
  });
});

describe('checking a home dose', () => {
  it('counts the same medicine given under another illness or another name', async () => {
    const { sameMedicineLogs } = await import('../shared/illness');
    const cold = planQuickGive(give({ illnessId: 'cold', name: 'Panadol', at: pp('2026-11-29', '22:00') }), [], makeId);
    const fever = planQuickGive(give({ at: pp('2026-11-30', '00:30') }), [cold.course], makeId);
    const seen = sameMedicineLogs(fever.course, fever.drug, [cold.course, fever.course], [cold.log]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ courseId: fever.course.id, drugId: fever.drug.id });
    expect(giveBlocks(fever.course, fever.drug, seen, pp('2026-11-30', '00:30')).map((b) => b.kind)).toEqual(['gap']);
    // Another child's dose does not count.
    const other = planQuickGive(give({ memberId: 'sophea', at: pp('2026-11-29', '23:00') }), [], makeId);
    expect(sameMedicineLogs(fever.course, fever.drug, [other.course, fever.course], [other.log])).toEqual([]);
  });
});

describe('an old prescription', () => {
  it('does not take a home dose once it has run its course, but does while it is going', () => {
    // FLUVIR: 5 days of 2 a day from Nov 28. All 10 given: the prescription is done for it.
    const done: DoseLog[] = Array.from({ length: 10 }, (_, i) => ({
      id: `f${i}`,
      memberId: 'vichea',
      courseId: 'rx',
      drugId: 'fluvir',
      givenAt: pp('2026-11-28', '07:30').toISOString(),
      day: '2026-11-28',
    }));
    expect(planQuickGive(give({ name: 'Fluvir', amount: '1 mL' }), [prescription], makeId, done).course.home).toBe(true);
    expect(planQuickGive(give({ name: 'Fluvir', amount: '1 mL' }), [prescription], makeId, done.slice(0, 3)).course.id).toBe('rx');
  });

  it('knows a medicine by its generic name, and gives the guide from it', () => {
    const r = planQuickGive(give({ name: 'Pediacetamol', generic: 'Paracetamol', amount: '2 mL', strength: '100 mg/mL' }), [], makeId);
    expect(r.drug).toMatchObject({ name: 'Pediacetamol', generic: 'Paracetamol', minGapHours: 4, maxPerDay: 4 });
    const again = planQuickGive(give({ name: 'Paracetamol', amount: '2 mL', strength: '100 mg/mL' }), [r.course], makeId);
    expect(again.drug.id).toBe(r.drug.id);
  });
});

describe('symptom words', () => {
  it('does not read ear pain into "early", nor a rash into "rashly"', () => {
    const now = pp('2026-11-30', '21:00');
    expect(parseQuickEntry('paracetamol 5 mL early this morning', { now, known: [] }).symptoms).toEqual([]);
    expect(parseQuickEntry('ear pain, feverish', { now, known: [] }).symptoms).toEqual(['fever', 'earPain']);
    expect(parseQuickEntry('pulling his ears', { now, known: [] }).symptoms).toEqual(['earPain']);
  });
});

describe('Give from the illness card, with the time picked', () => {
  it('a dose of a prescribed medicine answers its planned time, so that reminder stops', () => {
    const { course, changed, log } = planQuickGive(
      give({ name: 'FLUVIR', amount: '1 mL', strength: null, at: pp('2026-11-30', '08:10') }),
      [prescription],
      makeId,
    );
    expect(changed).toBe(false);
    expect(course.id).toBe(prescription.id);
    expect(log).toMatchObject({ drugId: 'fluvir', slot: '07:30', day: '2026-11-30' });
  });

  it('home medicine has no planned times, so its dose names none', () => {
    expect(planQuickGive(give(), [prescription], makeId).log.slot).toBeUndefined();
  });
});
