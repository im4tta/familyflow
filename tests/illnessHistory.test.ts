import { describe, expect, it } from 'vitest';
import { planQuickGive, type SymptomLog } from '../shared/illness';
import { episodes, type HistoryIllness, patterns, recurrence, searchEpisodes } from '../shared/illnessHistory';
import { instantAt, type MedCourse } from '../shared/medicine';

const pp = (day: string, time: string) => instantAt(day, time);
let n = 0;
const makeId = () => `h${++n}`;
const ill = (id: string, title: string, date: string, extra: Partial<HistoryIllness> = {}): HistoryIllness => ({
  id,
  type: 'Illness',
  title,
  date,
  status: 'Recovered',
  memberId: 'son',
  ...extra,
});
const temp = (illnessId: string, day: string, time: string, celsius: number, symptoms: SymptomLog['symptoms'] = []): SymptomLog => ({
  id: `t-${illnessId}-${day}-${time}`,
  memberId: 'son',
  illnessId,
  at: pp(day, time).toISOString(),
  day,
  celsius,
  symptoms,
});

const flu = ill('flu', 'Flu A', '2026-11-02', { endDate: '2026-11-07', doctorName: 'Dr. Sok' });
const fever = ill('fever', 'Fever', '2026-11-28', { status: 'Active', notes: 'Avoid ibuprofen until dengue is ruled out.' });
const old = ill('old', 'Fever', '2026-03-10', { endDate: '2026-03-12' });
const para = planQuickGive(
  {
    memberId: 'son',
    illnessId: 'fever',
    illnessTitle: 'Fever',
    name: 'Pediacetamol',
    generic: 'Paracetamol',
    amount: '2 mL',
    strength: '100 mg/mL',
    at: pp('2026-11-30', '01:30'),
    by: 'Mom',
  },
  [],
  makeId,
);
const rx: MedCourse = {
  id: 'rx',
  memberId: 'son',
  diagnosis: 'Acute bronchitis',
  prescriber: 'Prof. Bun Meng',
  prescribedOn: '2026-12-01',
  startOn: '2026-12-01',
  drugs: [{ id: 'salb', name: 'SALBUTAMOL', generic: 'Salbutamol', dose: '2.5 mL', kind: 'scheduled', times: ['08:45', '14:45', '20:45'], days: 5 }],
  gaps: [],
  illnessId: 'fever',
};
const salb = {
  id: 'd-salb',
  memberId: 'son',
  courseId: 'rx',
  drugId: 'salb',
  givenAt: pp('2026-12-01', '08:45').toISOString(),
  day: '2026-12-01',
  dose: '2.5 mL',
};
const now = pp('2026-12-01', '10:00');
const all = episodes({
  illnesses: [flu, fever, old],
  courses: [para.course, rx],
  logs: [para.log, salb],
  checks: [
    temp('fever', '2026-11-30', '01:30', 38.4, ['fever', 'cough']),
    temp('fever', '2026-11-30', '08:00', 38.2, ['runnyNose']),
    temp('flu', '2026-11-03', '09:00', 39.1),
  ],
  now,
});

describe('the illness history', () => {
  it('keeps each illness as a doctor’s chart does: dates, days, highest temperature, symptoms, medicines, diagnoses and doctors', () => {
    expect(all.map((e) => e.illness.id)).toEqual(['fever', 'flu', 'old']);
    expect(all[0]).toMatchObject({
      start: '2026-11-28',
      end: '2026-12-01',
      current: true,
      days: 4,
      peak: { celsius: 38.4 },
      readings: 2,
      symptoms: ['fever', 'cough', 'runnyNose'],
      diagnoses: ['Acute bronchitis'],
      doctors: ['Prof. Bun Meng'],
    });
    expect(all[0].medicines).toEqual([
      { name: 'Pediacetamol', generic: 'Paracetamol', doses: 1, prescribed: false },
      { name: 'SALBUTAMOL', generic: 'Salbutamol', doses: 1, prescribed: true },
    ]);
    expect(all[1]).toMatchObject({ end: '2026-11-07', days: 6, current: false, peak: { celsius: 39.1 }, doctors: ['Dr. Sok'] });
  });

  it('finds illnesses by name, diagnosis, medicine, ingredient, doctor, symptom or note, every word typed', () => {
    const ids = (q: string, names = {}) => searchEpisodes(all, q, names).map((e) => e.illness.id);
    expect(ids('bronchitis')).toEqual(['fever']);
    expect(ids('salbutamol')).toEqual(['fever']);
    expect(ids('paracetamol')).toEqual(['fever']);
    expect(ids('bun meng')).toEqual(['fever']);
    expect(ids('sok')).toEqual(['flu']);
    expect(ids('dengue')).toEqual(['fever']);
    expect(ids('fever')).toEqual(['fever', 'old']);
    expect(ids('ក្អក', { cough: 'ក្អក' })).toEqual(['fever']);
    expect(ids('fever salbutamol')).toEqual(['fever']);
    expect(ids('')).toEqual(['fever', 'flu', 'old']);
  });

  it('says how often illnesses come, which come back and which medicines are used most', () => {
    expect(patterns(all, now)).toMatchObject({
      months3: 2,
      months6: 2,
      months12: 3,
      recurring: [{ title: 'Fever', count: 2, last: '2026-11-28' }],
    });
    // Each was used for one illness only: nothing that keeps coming back.
    expect(patterns(all, now).medicines).toEqual([]);
  });

  it('says which illness this is in the last 90 days, and how often the same one came before', () => {
    expect(recurrence(all, all[0])).toMatchObject({ nth: 2, sameBefore: 1 });
    expect(recurrence(all, all[0]).previous.map((e) => e.illness.id)).toEqual(['flu']);
    expect(recurrence(all, all[2])).toMatchObject({ nth: 1, sameBefore: 0 });
  });
});
