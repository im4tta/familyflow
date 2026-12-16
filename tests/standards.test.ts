import { describe, expect, it } from 'vitest';
import { cups, doseTable, growthBand, sexOf, waterNeed } from '../shared/standards';

describe('health standards', () => {
  it('water a day: by weight for a child, more with fever, and for an adult', () => {
    // 13 kg: 1000 + 150 mL = 1.15 L, inside the 1–2 year range of 1.1–1.2 L.
    expect(waterNeed({ ageMonths: 18, weightKg: 13 })).toEqual({ low: 1.1, high: 1.2, byWeight: true });
    // 38.5 °C: about 15% more.
    expect(waterNeed({ ageMonths: 18, weightKg: 13, celsius: 38.5 })).toEqual({ low: 1.3, high: 1.4, byWeight: true });
    expect(waterNeed({ ageMonths: 400 })).toEqual({ low: 2, high: 2.5, byWeight: false });
    expect(cups(1.2)).toBe(6);
  });

  it('the usual dose for a weight in each bottle', () => {
    const [para, ibu] = doseTable(13);
    expect(para.guide.name).toBe('Paracetamol');
    // 10–15 mg/kg for 13 kg: 130–195 mg; in 120 mg/5 mL that is 5.5–8 mL.
    const syrup = para.rows.find((r) => r.strength === '120 mg/5 mL');
    expect(syrup?.range).toMatchObject({ mgLow: 130, mgHigh: 195, low: 5.5, high: 8, unit: 'mL', minGapHours: 4, maxPerDay: 4 });
    expect(para.rows.some((r) => /tablet/.test(r.strength))).toBe(false);
    expect(ibu.rows.find((r) => r.strength === '100 mg/5 mL')?.range).toMatchObject({ low: 3.5, high: 6.5, minGapHours: 6 });
  });

  it('the WHO healthy range of weight and height for the age, and where a child falls', () => {
    expect(growthBand('weight', 'boy', 18, 13)).toMatchObject({ minus2: 8.8, median: 10.9, plus2: 13.7, verdict: 'ok' });
    expect(growthBand('weight', 'boy', 18, 8)?.verdict).toBe('low');
    expect(growthBand('height', 'girl', 21, 90)?.verdict).toBe('high');
    expect(growthBand('weight', 'boy', 70, 20)).toBeNull();
    expect(sexOf('Vichea (Son)')).toBe('boy');
    expect(sexOf('Sophea (Daughter)')).toBe('girl');
  });
});
