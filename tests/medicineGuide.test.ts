import { describe, expect, it } from 'vitest';
import { amountMg, doseRange, feverLevel, guideFor, guideIssues, latestWeight, monthsOld, parseStrength, seeDoctor, unitsText } from '../shared/medicineGuide';
import type { GrowthRecord } from '../shared/types';

const para = guideFor('Paracetamol')!;
const ibu = guideFor('Ibuprofen')!;

describe('the children’s dose guide', () => {
  it('knows paracetamol and ibuprofen by the names they are sold under, and nothing else', () => {
    expect(guideFor('Panadol Baby')?.key).toBe('paracetamol');
    expect(guideFor('TYLENOL')?.key).toBe('paracetamol');
    expect(guideFor('Efferalgan 80mg')?.key).toBe('paracetamol');
    expect(guideFor('ថ្នាំ ប៉ារ៉ាសេតាម៉ុល')?.key).toBe('paracetamol');
    expect(guideFor('Nurofen for children')?.key).toBe('ibuprofen');
    expect(guideFor('FLUVIR', 'Oseltamivir')).toBeNull();
    expect(guideFor('Amoxicillin')).toBeNull();
    // The generic name is enough when the brand is not known.
    expect(guideFor('Hapacol 250', null)?.key).toBe('paracetamol');
    expect(guideFor('Some syrup', 'acetaminophen')?.key).toBe('paracetamol');
  });

  it('reads the strength on the box', () => {
    expect(parseStrength('120 mg/5 mL')).toEqual({ mg: 120, per: 5, unit: 'mL' });
    expect(parseStrength('250mg per 5ml syrup')).toEqual({ mg: 250, per: 5, unit: 'mL' });
    expect(parseStrength('100 mg/mL drops')).toEqual({ mg: 100, per: 1, unit: 'mL' });
    expect(parseStrength('500 mg tablet')).toEqual({ mg: 500, per: 1, unit: 'tablet' });
    expect(parseStrength('syrup')).toBeNull();
    expect(parseStrength('')).toBeNull();
  });

  it('turns an amount into milligrams through the strength, and refuses to guess without it', () => {
    const syrup = parseStrength('120 mg/5 mL');
    expect(amountMg('5 mL', syrup)).toBe(120);
    expect(amountMg('7.5ml', syrup)).toBe(180);
    expect(amountMg('2,5 mL', syrup)).toBe(60);
    expect(amountMg('150 mg', syrup)).toBe(150);
    expect(amountMg('5 mL', null)).toBeNull();
    expect(amountMg('½ tablet', parseStrength('500 mg tablet'))).toBe(250);
    expect(amountMg('a spoon', syrup)).toBeNull();
  });

  it('works out a dose for the weight, in mL a syringe can measure, never over the high end', () => {
    // 14 kg: paracetamol 140–210 mg; 120 mg/5 mL is 24 mg a mL → 5.83–8.75 mL → 6–8.5 mL.
    const r = doseRange(para, 14, parseStrength('120 mg/5 mL'));
    expect(r).toMatchObject({ mgLow: 140, mgHigh: 210, low: 6, high: 8.5, unit: 'mL', maxDayMg: 840, minGapHours: 4, maxPerDay: 4 });
    // Drops are measured to a tenth: 14 kg of 100 mg/mL → 1.4–2.1 mL.
    expect(doseRange(para, 14, parseStrength('100 mg/mL'))).toMatchObject({ low: 1.4, high: 2.1 });
    // Ibuprofen 14 kg: 70–140 mg, 100 mg/5 mL → 3.5–7 mL; at most 420 mg a day.
    expect(doseRange(ibu, 14, parseStrength('100 mg/5 mL'))).toMatchObject({
      mgLow: 70,
      mgHigh: 140,
      low: 3.5,
      high: 7,
      maxDayMg: 420,
      minGapHours: 6,
      maxPerDay: 3,
    });
    // A big child never goes over the adult cap.
    expect(doseRange(para, 90, null)).toMatchObject({ mgHigh: 1000, maxDayMg: 4000 });
    // Tablets to a quarter.
    expect(doseRange(para, 30, parseStrength('500 mg tablet'))).toMatchObject({ low: 0.75, high: 0.75, unit: 'tablet' });
    expect(unitsText(0.5, 'tablet')).toBe('½ tablet');
    expect(unitsText(1.25, 'tablet')).toBe('1¼ tablets');
    expect(unitsText(7.5, 'mL')).toBe('7.5 mL');
  });

  it('says when a dose is too much, or the day’s total would be', () => {
    const base = { weight: { kg: 14, date: '2026-11-01' }, ageMonths: 30, today: '2026-11-30', strength: parseStrength('120 mg/5 mL') };
    expect(guideIssues(para, { ...base, amount: '7.5 mL' })).toEqual([]);
    expect(guideIssues(para, { ...base, amount: '10 mL' })).toEqual([{ kind: 'overDose', mg: 240, maxMg: 210 }]);
    // Three doses of 210 mg already today: a fourth of 210 mg is 840, the most for 14 kg, so that is still fine; a bigger one is not.
    expect(guideIssues(para, { ...base, amount: '8.5 mL', givenMg: 630 })).toEqual([]);
    expect(guideIssues(para, { ...base, amount: '8.5 mL', givenMg: 700 })).toEqual([{ kind: 'overDay', mg: 904, maxMg: 840 }]);
    expect(guideIssues(para, { ...base, amount: '5 mL', strength: null })).toEqual([{ kind: 'unknownAmount' }]);
  });

  it('says when the weight is missing or old, and when a child is too young or light for the medicine', () => {
    expect(guideIssues(para, { weight: null, ageMonths: 30, today: '2026-11-30', strength: null })).toEqual([{ kind: 'noWeight' }]);
    expect(guideIssues(para, { weight: { kg: 12, date: '2026-05-01' }, ageMonths: 30, today: '2026-11-30', strength: null })).toEqual([
      { kind: 'oldWeight', days: 213 },
    ]);
    expect(guideIssues(para, { weight: { kg: 4, date: '2026-11-20' }, ageMonths: 1, today: '2026-11-30', strength: null })).toEqual([
      { kind: 'tooYoung', months: 1, minMonths: 3 },
    ]);
    expect(guideIssues(ibu, { weight: { kg: 4.5, date: '2026-11-20' }, ageMonths: 7, today: '2026-11-30', strength: null })).toEqual([
      { kind: 'tooLight', kg: 4.5, minKg: 5 },
    ]);
  });

  it('takes the child’s newest weight, and the only child’s older records count as theirs', () => {
    const g = (date: string, kg: number, childId?: string): GrowthRecord => ({
      id: date,
      date,
      ageMonths: 0,
      heightCm: 0,
      weightKg: kg,
      headCircumferenceCm: 0,
      childId,
    });
    const kids = [{ id: 'vichea' }];
    expect(latestWeight([g('2026-09-01', 13), g('2026-11-01', 14), g('2026-10-01', 0)], 'vichea', kids)).toEqual({ kg: 14, date: '2026-11-01' });
    expect(latestWeight([g('2026-11-01', 14, 'sophea')], 'vichea', [{ id: 'vichea' }, { id: 'sophea' }])).toBeNull();
  });

  it('counts months of age, and reads a temperature', () => {
    expect(monthsOld('2024-05-31', '2026-11-30')).toBe(29);
    expect(monthsOld('2024-05-15', '2026-11-30')).toBe(30);
    expect(monthsOld(undefined, '2026-11-30')).toBeNull();
    expect([36.8, 37.6, 38.2, 39.1, 40.2].map(feverLevel)).toEqual(['normal', 'raised', 'fever', 'high', 'veryHigh']);
    expect(seeDoctor(38.1, 2)).toBe(true);
    expect(seeDoctor(38.9, 30)).toBe(false);
    expect(seeDoctor(40, 30)).toBe(true);
  });
});

describe('whose weight', () => {
  it('never takes a measurement that names no child for one of several children', () => {
    const g = { id: 'x', date: '2026-11-01', ageMonths: 0, heightCm: 0, weightKg: 20, headCircumferenceCm: 0 };
    expect(latestWeight([g], 'a', [{ id: 'a' }, { id: 'b' }])).toBeNull();
    expect(latestWeight([g], 'a', [{ id: 'a' }])).toEqual({ kg: 20, date: '2026-11-01' });
  });
});
