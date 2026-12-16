import type { Caregiver, GrowthRecord } from './types.js';

/**
 * A children's dose guide for the two medicines families most often give at home for fever and pain, worked out from the child's
 * weight. It is a guide, not a prescription: a doctor's prescription always wins (the guide is only used for medicine given without
 * one), and every screen that shows it says to check with a doctor or pharmacist.
 *
 * The numbers are the usual weight-based children's doses (WHO / BNF for Children / AAP), kept on the careful side:
 *  - paracetamol (acetaminophen): 10–15 mg/kg a dose, at least 4 hours apart, at most 4 doses and 60 mg/kg in 24 hours,
 *    never more than 1 g a dose or 4 g a day; a baby under 3 months sees a doctor first.
 *  - ibuprofen: 5–10 mg/kg a dose, at least 6 hours apart, at most 3 doses and 30 mg/kg in 24 hours, never more than 400 mg a dose
 *    or 1.2 g a day; not under 6 months or 5 kg, and not when dengue is possible.
 *
 * Nothing else is guessed: any other medicine follows its label or the doctor, and the app says so.
 */

export interface Strength {
  /** Milligrams in `per` units, e.g. 120 mg per 5 mL. */
  mg: number;
  per: number;
  unit: 'mL' | 'tablet';
}

export interface Guide {
  key: 'paracetamol' | 'ibuprofen';
  /** The name it is shown with. */
  name: string;
  /** Names it is sold under, in lower case (matched as whole words). */
  aliases: readonly string[];
  /** Milligrams a dose, per kg of weight: the low and high end. */
  perDoseMgKg: readonly [number, number];
  maxSingleMg: number;
  /** Milligrams in 24 hours per kg, and the most in 24 hours whatever the weight. */
  maxDayMgKg: number;
  maxDayMg: number;
  minGapHours: number;
  maxPerDay: number;
  minAgeMonths: number;
  minWeightKg: number;
  /** The bottles and tablets most often at home, as written on the box. */
  strengths: readonly string[];
  /** A caution that always shows with this medicine (translation key). */
  caution?: string;
}

export const GUIDES: readonly Guide[] = [
  {
    key: 'paracetamol',
    name: 'Paracetamol',
    aliases: [
      'paracetamol',
      'acetaminophen',
      'panadol',
      'tylenol',
      'calpol',
      'efferalgan',
      'doliprane',
      'hapacol',
      'tempra',
      'biogesic',
      'sara',
      'para',
      'ប៉ារ៉ាសេតាម៉ុល',
      'ប៉ារ៉ា',
    ],
    perDoseMgKg: [10, 15],
    maxSingleMg: 1000,
    maxDayMgKg: 60,
    maxDayMg: 4000,
    minGapHours: 4,
    maxPerDay: 4,
    minAgeMonths: 3,
    minWeightKg: 0,
    strengths: ['120 mg/5 mL', '160 mg/5 mL', '250 mg/5 mL', '100 mg/mL', '500 mg tablet'],
  },
  {
    key: 'ibuprofen',
    name: 'Ibuprofen',
    aliases: ['ibuprofen', 'ibuprofene', 'ibuprofène', 'advil', 'nurofen', 'motrin', 'brufen', 'អ៊ីប៊ុយប្រូហ្វែន'],
    perDoseMgKg: [5, 10],
    maxSingleMg: 400,
    maxDayMgKg: 30,
    maxDayMg: 1200,
    minGapHours: 6,
    maxPerDay: 3,
    minAgeMonths: 6,
    minWeightKg: 5,
    strengths: ['100 mg/5 mL', '200 mg/5 mL', '40 mg/mL', '200 mg tablet'],
    caution: 'guideCautionIbuprofen',
  },
];

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/** The guide for a medicine's name (or its generic name), when it is one of the medicines the guide knows. */
export const guideFor = (...names: (string | null | undefined)[]): Guide | null => {
  for (const name of names) {
    if (!name) continue;
    const ws = words(name);
    const found = GUIDES.find((g) => g.aliases.some((a) => ws.includes(words(a)[0] ?? a)));
    if (found) return found;
  }
  return null;
};

const num = (s: string) => Number(s.replace(',', '.'));

/** What a bottle or tablet contains, read from what the box says: "120 mg/5 mL", "100mg per ml", "500 mg tablet". Null when it cannot tell. */
export const parseStrength = (text: string | null | undefined): Strength | null => {
  if (!text) return null;
  const s = text.toLowerCase();
  const liquid = /(\d+(?:[.,]\d+)?)\s*mg\s*(?:\/|per|in|ក្នុង)\s*(\d+(?:[.,]\d+)?)?\s*ml\b/.exec(s);
  if (liquid) {
    const per = liquid[2] ? num(liquid[2]) : 1;
    if (num(liquid[1]) > 0 && per > 0) return { mg: num(liquid[1]), per, unit: 'mL' };
  }
  const tablet = /(\d+(?:[.,]\d+)?)\s*mg\b/.exec(s);
  if (tablet && /tab|caplet|pill|គ្រាប់/.test(s) && num(tablet[1]) > 0) return { mg: num(tablet[1]), per: 1, unit: 'tablet' };
  return null;
};

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 };

/**
 * The milligrams in an amount as the family wrote it: "120 mg" as is, "5 mL" (or "5ml") through the bottle's strength, "½ tablet"
 * through the tablet's. Null when it cannot be worked out (no number, or mL without a strength).
 */
export const amountMg = (amount: string | null | undefined, strength: Strength | null): number | null => {
  if (!amount) return null;
  const s = amount.toLowerCase().replace(/(\d)\s*,\s*(\d)/g, '$1.$2');
  const mg = /(\d+(?:\.\d+)?)\s*mg\b(?!\s*\/)/.exec(s);
  if (mg) return Number(mg[1]);
  const ml = /(\d+(?:\.\d+)?)\s*(?:ml|cc)\b/.exec(s);
  if (ml) return strength?.unit === 'mL' ? (Number(ml[1]) * strength.mg) / strength.per : null;
  const tabs = /(½|¼|¾|1\/2|1\/4|3\/4|\d+(?:\.\d+)?)\s*(?:tab|tablet|caplet|pill|គ្រាប់)/.exec(s);
  if (tabs) {
    const n = FRACTIONS[tabs[1]] ?? Number(tabs[1]);
    return strength?.unit === 'tablet' ? n * strength.mg : null;
  }
  return null;
};

/** The child's newest weight in Growth, with the day it was measured. */
export const latestWeight = (
  growth: readonly GrowthRecord[],
  childId: string,
  children: readonly Pick<Caregiver, 'id'>[],
): { kg: number; date: string } | null => {
  // A measurement that names no child is only taken to be this child's when there is one child: a dose must never come from a
  // brother's or sister's weight.
  const mine = growth.filter((g) => g.weightKg > 0 && (g.childId ? g.childId === childId : children.length <= 1));
  const newest = [...mine].sort((a, b) => b.date.localeCompare(a.date))[0];
  return newest ? { kg: newest.weightKg, date: newest.date } : null;
};

/** Whole months of age on `today` from a date of birth (YYYY-MM-DD), or null when it is not known. */
export const monthsOld = (dateOfBirth: string | null | undefined, today: string): number | null => {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}/.test(dateOfBirth)) return null;
  const [y, m, d] = dateOfBirth.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const months = (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
  return months >= 0 ? months : null;
};

/** A weight older than this is flagged: children grow, and the dose goes with the weight. */
const STALE_WEIGHT_DAYS = 90;

const roundDown = (x: number, step: number) => Math.floor(x / step + 1e-9) * step;
const roundUp = (x: number, step: number) => Math.ceil(x / step - 1e-9) * step;
const tidy = (x: number) => Math.round(x * 100) / 100;

export interface DoseRange {
  /** Milligrams a dose: the low and high end of the guide for this weight (the high end never above the most for one dose). */
  mgLow: number;
  mgHigh: number;
  /** The same in mL (rounded to half a mL, or a tenth for drops) or tablets (to a quarter), when the strength is known. */
  low: number | null;
  high: number | null;
  unit: Strength['unit'] | null;
  maxDayMg: number;
  minGapHours: number;
  maxPerDay: number;
}

/** The guide's dose for a weight, and in the bottle's units when its strength is known. */
export const doseRange = (guide: Guide, kg: number, strength: Strength | null): DoseRange => {
  const mgLow = tidy(Math.min(guide.perDoseMgKg[0] * kg, guide.maxSingleMg));
  const mgHigh = tidy(Math.min(guide.perDoseMgKg[1] * kg, guide.maxSingleMg));
  const maxDayMg = tidy(Math.min(guide.maxDayMgKg * kg, guide.maxDayMg));
  let low: number | null = null;
  let high: number | null = null;
  if (strength) {
    const perUnit = strength.mg / strength.per;
    // Drops (a strong liquid, about 100 mg in 1 mL) are measured to a tenth of a mL; syrup to half a mL; tablets to a quarter.
    const step = strength.unit === 'tablet' ? 0.25 : perUnit >= 40 ? 0.1 : 0.5;
    high = tidy(roundDown(mgHigh / perUnit, step));
    low = tidy(Math.min(roundUp(mgLow / perUnit, step), high));
    if (high <= 0) {
      // Too small a dose to measure in these steps: say it in tenths, never rounded up past the high end.
      high = tidy(roundDown(mgHigh / perUnit, 0.1));
      low = high;
    }
  }
  return { mgLow, mgHigh, low, high, unit: strength?.unit ?? null, maxDayMg, minGapHours: guide.minGapHours, maxPerDay: guide.maxPerDay };
};

export type GuideIssue =
  | { kind: 'noWeight' }
  | { kind: 'oldWeight'; days: number }
  | { kind: 'tooYoung'; months: number; minMonths: number }
  | { kind: 'tooLight'; kg: number; minKg: number }
  | { kind: 'overDose'; mg: number; maxMg: number }
  | { kind: 'overDay'; mg: number; maxMg: number }
  | { kind: 'unknownAmount' };

const daysSince = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * What the guide has to say about giving `amount` of a guided medicine now: no (or an old) weight, too young or too light, more than one
 * dose should be, or more than a day's worth counting the doses already given in the last 24 hours (`givenMg`). Empty when all is well.
 */
export const guideIssues = (
  guide: Guide,
  opts: {
    weight: { kg: number; date: string } | null;
    ageMonths: number | null;
    today: string;
    amount?: string | null;
    strength: Strength | null;
    /** Milligrams of this medicine already given in the 24 hours before this dose. */
    givenMg?: number;
  },
): GuideIssue[] => {
  const out: GuideIssue[] = [];
  const { weight } = opts;
  if (opts.ageMonths != null && opts.ageMonths < guide.minAgeMonths) out.push({ kind: 'tooYoung', months: opts.ageMonths, minMonths: guide.minAgeMonths });
  if (!weight) out.push({ kind: 'noWeight' });
  else {
    const age = daysSince(weight.date, opts.today);
    if (age > STALE_WEIGHT_DAYS) out.push({ kind: 'oldWeight', days: age });
    if (guide.minWeightKg && weight.kg < guide.minWeightKg) out.push({ kind: 'tooLight', kg: weight.kg, minKg: guide.minWeightKg });
  }
  if (opts.amount?.trim()) {
    const mg = amountMg(opts.amount, opts.strength);
    if (mg == null) out.push({ kind: 'unknownAmount' });
    else if (weight) {
      const range = doseRange(guide, weight.kg, null);
      // A little leeway for rounding to what a syringe can measure.
      if (mg > range.mgHigh * 1.05 + 0.5) out.push({ kind: 'overDose', mg: tidy(mg), maxMg: range.mgHigh });
      const day = (opts.givenMg ?? 0) + mg;
      if (day > range.maxDayMg * 1.02 + 0.5) out.push({ kind: 'overDay', mg: tidy(day), maxMg: range.maxDayMg });
    } else if (mg > guide.maxSingleMg) out.push({ kind: 'overDose', mg: tidy(mg), maxMg: guide.maxSingleMg });
  }
  return out;
};

/** "5 mL", "2.5 mL", "½ tablet", "1¼ tablets" for an amount in the bottle's units. */
export const unitsText = (n: number, unit: Strength['unit']): string => {
  if (unit === 'mL') return `${tidy(n)} mL`;
  const whole = Math.floor(n + 1e-9);
  const part = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[tidy(n - whole) as 0.25 | 0.5 | 0.75] ?? '';
  const text = `${whole || ''}${part}` || '0';
  return `${text} ${n > 1 ? 'tablets' : 'tablet'}`;
};

// ---------- temperature ----------

export type FeverLevel = 'normal' | 'raised' | 'fever' | 'high' | 'veryHigh';

/** How high a temperature (°C) is: normal under 37.5, raised to 38, fever to 39, high to 40, very high from 40. */
export const feverLevel = (celsius: number): FeverLevel =>
  celsius >= 40 ? 'veryHigh' : celsius >= 39 ? 'high' : celsius >= 38 ? 'fever' : celsius >= 37.5 ? 'raised' : 'normal';

/**
 * Whether a temperature should be seen by a doctor now rather than treated at home: 38 °C or more in a baby under 3 months, 39 °C
 * or more under 6 months, and 40 °C or more at any age.
 */
export const seeDoctor = (celsius: number, ageMonths: number | null): boolean =>
  celsius >= 40 || (ageMonths != null && ((ageMonths < 3 && celsius >= 38) || (ageMonths < 6 && celsius >= 39)));
