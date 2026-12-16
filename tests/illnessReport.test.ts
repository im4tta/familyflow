import { describe, expect, it } from 'vitest';
import { planQuickGive, type SymptomLog } from '../shared/illness';
import { illnessReport } from '../shared/illnessReport';
import { instantAt } from '../shared/medicine';

const pp = (day: string, time: string) => instantAt(day, time);
let n = 0;
const makeId = () => `r${++n}`;
const temp = (day: string, time: string, celsius: number, symptoms: SymptomLog['symptoms'] = [], note?: string): SymptomLog => ({
  id: `t-${day}-${time}`,
  memberId: 'son',
  illnessId: 'fever',
  at: pp(day, time).toISOString(),
  day,
  celsius,
  symptoms,
  note,
});

describe('the summary for the doctor', () => {
  const give = (time: string, courses = [] as ReturnType<typeof planQuickGive>['course'][]) =>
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
  const a = give('01:30');
  const b = give('08:00', [a.course]);
  const checks = [
    temp('2026-11-28', '12:00', 37.3, ['cough', 'notEating'], 'Wants milk instead of solids'),
    temp('2026-11-30', '01:30', 38.4, ['fever', 'cough']),
    temp('2026-11-30', '08:00', 38.2, ['fever', 'runnyNose']),
  ];
  const input = {
    illness: { id: 'fever', title: 'Fever', date: '2026-11-28', notes: 'Avoid ibuprofen until dengue is ruled out.' },
    who: 'Vichea',
    ageMonths: 18,
    weightKg: 13,
    courses: [b.course],
    logs: [a.log, b.log],
    checks,
    now: pp('2026-11-30', '16:00'),
  };

  it('says who, since when, the temperatures, every dose with its time, the symptoms and the notes', () => {
    expect(illnessReport({ ...input, lang: 'en' })).toBe(
      [
        '🩺 Illness summary for the doctor',
        '',
        'Patient: Vichea, 18 months, 13 kg',
        'Illness: Fever, since Sat, Nov 28 (day 3)',
        '',
        '🌡 Temperature (3 readings)',
        '• Highest: 38.4 °C (Mon, Nov 30 1:30 AM)',
        '• Latest: 38.2 °C (Mon, Nov 30 8:00 AM)',
        '',
        '💊 Medicine given',
        '• Pediacetamol (Paracetamol) 100 mg/mL',
        '   2.0 mL · 2 doses · at home',
        '   Mon, Nov 30 1:30 AM – 8:00 AM',
        '',
        '🤒 Symptoms: Cough, Not eating, Fever, Runny nose',
        '',
        '📝 Notes',
        '• Avoid ibuprofen until dengue is ruled out.',
        '• Wants milk instead of solids',
        '',
        '📅 Day by day',
        'Sat, Nov 28',
        '   12:00 PM  🌡 37.3 °C · Cough, Not eating',
        'Mon, Nov 30',
        '   1:30 AM  🌡 38.4 °C · Fever, Cough',
        '   1:30 AM  💊 Pediacetamol 2.0 mL',
        '   8:00 AM  🌡 38.2 °C · Fever, Runny nose',
        '   8:00 AM  💊 Pediacetamol 2.0 mL',
        '',
        '— Written down in FamilyFlow · Mon, Nov 30, 2026',
      ].join('\n'),
    );
  });

  it('in Khmer, and says so when nothing was written down', () => {
    const km = illnessReport({ ...input, lang: 'km' });
    expect(km).toContain('អ្នកជំងឺ: Vichea, 18 ខែ, 13 kg');
    expect(km).toContain('ខ្ពស់បំផុត: 38.4 °C');
    const empty = illnessReport({ ...input, lang: 'en', courses: [], logs: [], checks: [], ageMonths: 30, weightKg: null });
    expect(empty).toContain('Patient: Vichea, 2 years 6 months\n');
    expect(empty).toContain('🌡 No temperature written down\n\n💊 No medicine given');
  });

  it('once over, says from when to when', () => {
    const text = illnessReport({ ...input, lang: 'en', illness: { ...input.illness, status: 'Recovered', endDate: '2026-12-02' } });
    expect(text).toContain('Illness: Fever, Sat, Nov 28 – Wed, Dec 2 (5 days)');
  });
});
