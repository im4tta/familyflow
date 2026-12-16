import { type DoseRange, doseRange, GUIDES, type Guide, parseStrength } from './medicineGuide.js';

/**
 * The health standards a parent looks up: how much a child should drink a day, the usual dose of the common fever medicines for the
 * child's weight in each bottle size, and the healthy range of weight and height for the child's age (WHO Child Growth Standards).
 * Guidance only, shown with that said: a doctor's advice comes first.
 */

// ---------- water ----------

interface WaterNeed {
  /** Litres of drinks a day (water, milk, soup), the low and high end. */
  low: number;
  high: number;
  /** Whether it was worked out from the weight (a child) or the age only. */
  byWeight: boolean;
}

/** Litres a day from all drinks for a healthy person in a warm climate, by age (EFSA adequate intakes, about 80% from drinks). */
const BY_AGE: { maxMonths: number; low: number; high: number }[] = [
  { maxMonths: 6, low: 0.7, high: 0.8 }, // breast milk or formula
  { maxMonths: 12, low: 0.8, high: 1.0 },
  { maxMonths: 24, low: 1.1, high: 1.2 },
  { maxMonths: 48, low: 1.2, high: 1.3 },
  { maxMonths: 108, low: 1.3, high: 1.6 },
  { maxMonths: 168, low: 1.6, high: 2.1 },
  { maxMonths: 216, low: 1.9, high: 2.5 },
];

/**
 * How much a person should drink in a day. For a child with a known weight, the usual maintenance rule (100 mL/kg for the first
 * 10 kg, 50 mL/kg for the next 10, 20 mL/kg after) next to the age range; for an adult, 2.0 L (women) to 2.5 L (men). Hot weather,
 * play and fever all need more: about a tenth more for each degree of fever above 37 °C.
 */
export const waterNeed = (input: { ageMonths: number | null; weightKg?: number | null; celsius?: number | null }): WaterNeed => {
  const { ageMonths, weightKg } = input;
  let range: WaterNeed;
  if (ageMonths != null && ageMonths < 216 && weightKg) {
    const ml = Math.min(weightKg, 10) * 100 + Math.max(0, Math.min(weightKg - 10, 10)) * 50 + Math.max(0, weightKg - 20) * 20;
    const age = BY_AGE.find((b) => ageMonths < b.maxMonths) ?? BY_AGE[BY_AGE.length - 1];
    range = { low: Math.min(age.low, ml / 1000), high: Math.max(age.high, ml / 1000), byWeight: true };
  } else if (ageMonths != null && ageMonths < 216) {
    const age = BY_AGE.find((b) => ageMonths < b.maxMonths) ?? BY_AGE[BY_AGE.length - 1];
    range = { low: age.low, high: age.high, byWeight: false };
  } else range = { low: 2.0, high: 2.5, byWeight: false };
  const extra = input.celsius && input.celsius > 37 ? 1 + 0.1 * Math.min(input.celsius - 37, 4) : 1;
  const r = (n: number) => Math.round(n * extra * 10) / 10;
  return { low: r(range.low), high: r(range.high), byWeight: range.byWeight };
};

/** Cups of 200 mL, rounded to a half. */
export const cups = (litres: number) => Math.round((litres / 0.2) * 2) / 2;

// ---------- medicine doses ----------

interface DoseRow {
  guide: Guide;
  strength: string;
  range: DoseRange;
}

/** For each medicine the guide knows, the dose for this weight in each usual bottle or tablet (tablets only from 20 kg). */
export const doseTable = (weightKg: number): { guide: Guide; mgPerKg: readonly [number, number]; rows: DoseRow[] }[] =>
  GUIDES.map((guide) => ({
    guide,
    mgPerKg: guide.perDoseMgKg,
    rows: guide.strengths
      .filter((s) => weightKg >= 20 || !/tablet/.test(s))
      .map((strength) => ({ guide, strength, range: doseRange(guide, weightKg, parseStrength(strength)) })),
  }));

// ---------- growth ----------

type Sex = 'boy' | 'girl';
type Band = readonly [ageMonths: number, minus2: number, median: number, plus2: number];

/** WHO Child Growth Standards: weight (kg) for age, −2 SD, median and +2 SD. */
const WEIGHT: Record<Sex, readonly Band[]> = {
  boy: [
    [0, 2.5, 3.3, 4.4],
    [3, 5.0, 6.4, 8.0],
    [6, 6.4, 7.9, 9.8],
    [9, 7.1, 8.9, 11.0],
    [12, 7.7, 9.6, 12.0],
    [18, 8.8, 10.9, 13.7],
    [24, 9.7, 12.2, 15.3],
    [36, 11.3, 14.3, 18.3],
    [48, 12.7, 16.3, 21.2],
    [60, 14.1, 18.3, 24.2],
  ],
  girl: [
    [0, 2.4, 3.2, 4.2],
    [3, 4.5, 5.8, 7.5],
    [6, 5.7, 7.3, 9.3],
    [9, 6.5, 8.2, 10.5],
    [12, 7.0, 8.9, 11.5],
    [18, 8.1, 10.2, 13.2],
    [24, 9.0, 11.5, 14.8],
    [36, 10.8, 13.9, 18.1],
    [48, 12.3, 16.1, 21.5],
    [60, 13.7, 18.2, 24.9],
  ],
};

/** WHO Child Growth Standards: length (to 2 years) and height (cm) for age, −2 SD, median and +2 SD. */
const HEIGHT: Record<Sex, readonly Band[]> = {
  boy: [
    [0, 46.1, 49.9, 53.7],
    [3, 57.3, 61.4, 65.5],
    [6, 63.3, 67.6, 71.9],
    [9, 67.5, 72.0, 76.5],
    [12, 71.0, 75.7, 80.5],
    [18, 76.9, 82.3, 87.7],
    [24, 81.7, 87.8, 93.9],
    [36, 88.7, 96.1, 103.5],
    [48, 94.9, 103.3, 111.7],
    [60, 100.7, 110.0, 119.2],
  ],
  girl: [
    [0, 45.4, 49.1, 52.9],
    [3, 55.6, 59.8, 64.0],
    [6, 61.2, 65.7, 70.3],
    [9, 65.3, 70.1, 75.0],
    [12, 68.9, 74.0, 79.2],
    [18, 74.9, 80.7, 86.5],
    [24, 80.0, 86.4, 92.9],
    [36, 87.4, 95.1, 102.7],
    [48, 94.1, 102.7, 111.3],
    [60, 99.9, 109.4, 118.9],
  ],
};

const at = (bands: readonly Band[], months: number): { minus2: number; median: number; plus2: number } | null => {
  if (months < 0 || months > 60) return null;
  const i = bands.findIndex((b) => b[0] >= months);
  if (i === 0) return { minus2: bands[0][1], median: bands[0][2], plus2: bands[0][3] };
  const [a, b] = [bands[i - 1], bands[i]];
  const f = (months - a[0]) / (b[0] - a[0]);
  const mix = (k: 1 | 2 | 3) => Math.round((a[k] + (b[k] - a[k]) * f) * 10) / 10;
  return { minus2: mix(1), median: mix(2), plus2: mix(3) };
};

/** A son or a daughter, from the name in the family profiles ("Vichea (Son)"); a boy when it does not say. */
export const sexOf = (name: string): Sex => (/\((daughter|girl|កូនស្រី|ស្រី)\)/i.test(name) ? 'girl' : 'boy');

type GrowthVerdict = 'low' | 'ok' | 'high';

/** The healthy range (−2 SD to +2 SD) for a child's age, and where a measurement falls in it. Null over 5 years. */
export const growthBand = (kind: 'weight' | 'height', sex: Sex, ageMonths: number, value?: number | null) => {
  const band = at((kind === 'weight' ? WEIGHT : HEIGHT)[sex], ageMonths);
  if (!band) return null;
  const verdict: GrowthVerdict | null = value == null || value <= 0 ? null : value < band.minus2 ? 'low' : value > band.plus2 ? 'high' : 'ok';
  return { ...band, verdict };
};
