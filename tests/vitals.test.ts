import { describe, expect, it } from 'vitest';
import { COLLECTIONS, medicalCardSchema } from '../shared/records';
import {
  bmiLevel,
  bmiOf,
  bpLevel,
  healthyWeight,
  latestWith,
  pulseLevel,
  summarizeVitals,
  type VitalLog,
  vitalLogSchema,
  vitalRows,
  waistLevel,
} from '../shared/vitals';

const reading = (id: string, at: string, v: Partial<VitalLog>): VitalLog => ({
  id,
  memberId: 'dad',
  at,
  day: at.slice(0, 10),
  systolic: null,
  diastolic: null,
  pulse: null,
  weightKg: null,
  waistCm: null,
  ...v,
});

describe('blood pressure groups (AHA)', () => {
  it('puts each reading in the group of its worse number', () => {
    expect(bpLevel(118, 76)).toBe('normal');
    expect(bpLevel(120, 79)).toBe('elevated');
    expect(bpLevel(129, 79)).toBe('elevated');
    expect(bpLevel(118, 80)).toBe('stage1');
    expect(bpLevel(130, 70)).toBe('stage1');
    expect(bpLevel(139, 89)).toBe('stage1');
    expect(bpLevel(140, 70)).toBe('stage2');
    expect(bpLevel(125, 90)).toBe('stage2');
    expect(bpLevel(181, 100)).toBe('crisis');
    expect(bpLevel(150, 121)).toBe('crisis');
    expect(bpLevel(180, 120)).toBe('stage2');
    expect(bpLevel(88, 58)).toBe('low');
  });

  it('judges the pulse, BMI with the Asian cut-offs, and the waist by sex', () => {
    expect([pulseLevel(45), pulseLevel(72), pulseLevel(110)]).toEqual(['low', 'normal', 'high']);
    expect(bmiOf(64, 160)).toBe(25);
    expect([bmiLevel(18), bmiLevel(22.9), bmiLevel(23), bmiLevel(24.9), bmiLevel(25)]).toEqual(['under', 'normal', 'over', 'over', 'obese']);
    expect(healthyWeight(160)).toEqual([47, 59]);
    expect(waistLevel(85, 'male')).toBe('normal');
    expect(waistLevel(85, 'female')).toBe('high');
    expect(waistLevel(85)).toBe('high');
    expect(waistLevel(90, 'male')).toBe('high');
  });
});

describe('a vitals reading', () => {
  const ok = reading('1', '2026-12-10T00:30:00.000Z', { systolic: 128, diastolic: 82, pulse: 70 });

  it('is a record of its own kind, ordered by day, not tied to a child', () => {
    expect(COLLECTIONS.vitalLog.dateField).toBe('day');
    expect(COLLECTIONS.vitalLog.child).toBe(false);
    expect(COLLECTIONS.labResult.dateField).toBe('date');
  });

  it('takes any of the numbers, but both halves of the blood pressure, the top one higher', () => {
    expect(vitalLogSchema.safeParse(ok).success).toBe(true);
    expect(vitalLogSchema.safeParse(reading('2', ok.at, { weightKg: 61.5 })).success).toBe(true);
    expect(vitalLogSchema.safeParse(reading('3', ok.at, { systolic: 128 })).success).toBe(false);
    expect(vitalLogSchema.safeParse(reading('4', ok.at, { systolic: 80, diastolic: 120 })).success).toBe(false);
    expect(vitalLogSchema.safeParse(reading('5', ok.at, {})).success).toBe(false);
    expect(vitalLogSchema.safeParse({ ...ok, day: '2026-12-11' }).success).toBe(false);
    expect(vitalLogSchema.safeParse({ ...ok, pulse: 72.5 }).success).toBe(false);
  });

  it('sums up a period: average pressure, share normal, high ones, weight change', () => {
    const logs = [
      reading('a', '2026-11-01T00:30:00.000Z', { systolic: 150, diastolic: 95, weightKg: 70 }),
      reading('b', '2026-12-01T00:30:00.000Z', { systolic: 118, diastolic: 76, pulse: 70 }),
      reading('c', '2026-12-05T00:30:00.000Z', { systolic: 124, diastolic: 78, pulse: 74, weightKg: 68.4 }),
      reading('d', '2026-12-08T00:30:00.000Z', { weightKg: 68 }),
    ];
    const all = summarizeVitals(logs, '2026-10-01');
    expect(all.bpCount).toBe(3);
    expect(all.bpAverage).toEqual({ systolic: 131, diastolic: 83 });
    expect(all.bpNormal).toBe(33);
    expect(all.bpHigh).toBe(1);
    expect(all.pulseAverage).toBe(72);
    expect(all.weightChange).toBe(-2);
    const recent = summarizeVitals(logs, '2026-12-01');
    expect(recent.bpHigh).toBe(0);
    expect(recent.weightChange).toBe(-0.4);
    expect(latestWith(logs, 'systolic')?.id).toBe('c');
    expect(latestWith(logs, 'weightKg')?.id).toBe('d');
  });

  it('exports one row per reading with the BMI when the height is known', () => {
    const rows = vitalRows([reading('c', '2026-12-05T00:30:00.000Z', { systolic: 124, diastolic: 78, weightKg: 64 })], () => 'Dad', 160);
    expect(rows[0]).toMatchObject({ Name: 'Dad', Date: '2026-12-05', Time: '07:30', 'Systolic (mmHg)': 124, BMI: 25 });
  });
});

describe('the medical card for grown-ups', () => {
  it('keeps height, sex, operations and an emergency contact', () => {
    const card = {
      id: 'medical-dad',
      memberId: 'dad',
      heightCm: 168,
      sex: 'male',
      surgeries: 'Appendix out, 2015',
      emergencyName: 'Sister',
      emergencyPhone: '012 345 678',
    };
    expect(medicalCardSchema.safeParse(card).success).toBe(true);
    expect(medicalCardSchema.safeParse({ ...card, heightCm: 20 }).success).toBe(false);
    expect(medicalCardSchema.safeParse({ ...card, sex: 'other' }).success).toBe(false);
    // Cards saved before keep working.
    expect(medicalCardSchema.safeParse({ id: 'medical-mom', memberId: 'mom', conditions: 'Asthma' }).success).toBe(true);
  });
});
