import { z } from 'zod';
import { isRealDate } from './dates.js';
import { clockOf, dayOf } from './medicine.js';

/**
 * Vital signs taken at home or at a check-up, for the grown-ups (a child's weight and height stay on the growth chart): blood
 * pressure and pulse from a home monitor, weight on the scale and the waist measured with a tape. One reading may hold any of them,
 * so a morning blood pressure and a weekly weigh-in are both one tap.
 */

const id = z.string().min(1).max(80);
const nullishInt = (min: number, max: number) => z.number().int().min(min).max(max).nullish();
const nullishNum = (min: number, max: number) => z.number().min(min).max(max).nullish();

export const vitalLogSchema = z
  .object({
    id,
    memberId: id,
    /** When it was measured (an instant), and its Phnom Penh day. */
    at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use a real time'),
    day: z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)'),
    /** Blood pressure in mmHg: the top and bottom numbers of the monitor. */
    systolic: nullishInt(50, 300),
    diastolic: nullishInt(30, 200),
    /** Heart beats a minute. */
    pulse: nullishInt(25, 250),
    weightKg: nullishNum(20, 300),
    waistCm: nullishNum(40, 250),
    note: z.string().trim().max(300).nullish(),
    /** Who wrote it down. */
    by: z.string().max(80).nullish(),
  })
  .refine((v) => dayOf(new Date(v.at)) === v.day, { message: 'The day does not match the time', path: ['day'] })
  .refine((v) => (v.systolic == null) === (v.diastolic == null), { message: 'Blood pressure needs both numbers', path: ['diastolic'] })
  .refine((v) => v.systolic == null || v.diastolic == null || v.systolic > v.diastolic, {
    message: 'The top number is higher than the bottom one',
    path: ['systolic'],
  })
  .refine((v) => v.systolic != null || v.pulse != null || v.weightKg != null || v.waistCm != null, {
    message: 'Write at least one number',
    path: ['systolic'],
  });

export type VitalLog = z.infer<typeof vitalLogSchema>;

/**
 * Blood pressure as the American Heart Association groups it for adults (2017): under 120 and under 80 is normal; 120–129 over
 * under 80 is elevated; 130–139 or 80–89 is stage 1 high blood pressure; 140 or more or 90 or more is stage 2; over 180 or over 120
 * is a crisis (rest five minutes, measure again, and get help at once if it stays there or with chest pain, breathlessness or
 * weakness). Under 90 or under 60 is low. The worse of the two numbers decides.
 */
export type BpLevel = 'low' | 'normal' | 'elevated' | 'stage1' | 'stage2' | 'crisis';
export const bpLevel = (systolic: number, diastolic: number): BpLevel => {
  if (systolic > 180 || diastolic > 120) return 'crisis';
  if (systolic >= 140 || diastolic >= 90) return 'stage2';
  if (systolic >= 130 || diastolic >= 80) return 'stage1';
  if (systolic < 90 || diastolic < 60) return 'low';
  if (systolic >= 120) return 'elevated';
  return 'normal';
};

/** A resting pulse: 50–100 is the usual range for adults (fit people and some heart medicines go lower). */
export type PulseLevel = 'low' | 'normal' | 'high';
export const pulseLevel = (bpm: number): PulseLevel => (bpm < 50 ? 'low' : bpm > 100 ? 'high' : 'normal');

/** Body mass index: weight in kg over height in metres squared, to one decimal. */
export const bmiOf = (weightKg: number, heightCm: number): number => Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;

/**
 * BMI with the cut-offs the World Health Organization gives for Asian adults (2004), lower than the international ones because the
 * risk of diabetes and heart disease starts at a lower weight: under 18.5 underweight, 18.5–22.9 healthy, 23–24.9 overweight, 25 or
 * more obese.
 */
export type BmiLevel = 'under' | 'normal' | 'over' | 'obese';
export const bmiLevel = (bmi: number): BmiLevel => (bmi < 18.5 ? 'under' : bmi < 23 ? 'normal' : bmi < 25 ? 'over' : 'obese');
/** The healthy weight for a height, in kg (BMI 18.5–22.9), for "aim for 52–64 kg". */
export const healthyWeight = (heightCm: number): [number, number] => {
  const m2 = (heightCm / 100) ** 2;
  return [Math.round(18.5 * m2), Math.round(22.9 * m2)];
};

export type Sex = 'male' | 'female';
/**
 * The waist above which the risk of diabetes and heart disease rises, for Asian adults (International Diabetes Federation): 90 cm
 * for men, 80 cm for women. Without knowing which, the lower one is used.
 */
export const waistLimit = (sex?: Sex | null): number => (sex === 'male' ? 90 : 80);
export type WaistLevel = 'normal' | 'high';
export const waistLevel = (cm: number, sex?: Sex | null): WaistLevel => (cm >= waistLimit(sex) ? 'high' : 'normal');

/** The newest reading that has a value for `field`. */
export const latestWith = <K extends 'systolic' | 'pulse' | 'weightKg' | 'waistCm'>(logs: readonly VitalLog[], field: K): VitalLog | undefined =>
  [...logs].filter((l) => l[field] != null).sort((a, b) => b.at.localeCompare(a.at))[0];

interface VitalSummary {
  /** Blood pressure readings in the period, their average, and the share in the normal range (0–100). */
  bpCount: number;
  bpAverage: { systolic: number; diastolic: number } | null;
  bpNormal: number | null;
  /** Readings at stage 2 or a crisis. */
  bpHigh: number;
  pulseAverage: number | null;
  /** Weight at the start and end of the period, and the change (kg, one decimal). */
  weightFirst: number | null;
  weightLast: number | null;
  weightChange: number | null;
}

const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** A member's readings over the days from `from` (YYYY-MM-DD) on. */
export const summarizeVitals = (logs: readonly VitalLog[], from: string): VitalSummary => {
  const recent = [...logs].filter((l) => l.day >= from).sort((a, b) => a.at.localeCompare(b.at));
  const bp = recent.filter((l): l is VitalLog & { systolic: number; diastolic: number } => l.systolic != null && l.diastolic != null);
  const levels = bp.map((l) => bpLevel(l.systolic, l.diastolic));
  const weights = recent.filter((l) => l.weightKg != null).map((l) => l.weightKg as number);
  const first = weights[0] ?? null;
  const last = weights.at(-1) ?? null;
  return {
    bpCount: bp.length,
    bpAverage: bp.length ? { systolic: mean(bp.map((l) => l.systolic)) as number, diastolic: mean(bp.map((l) => l.diastolic)) as number } : null,
    bpNormal: bp.length ? Math.round((levels.filter((v) => v === 'normal').length / bp.length) * 100) : null,
    bpHigh: levels.filter((v) => v === 'stage2' || v === 'crisis').length,
    pulseAverage: mean(recent.filter((l) => l.pulse != null).map((l) => l.pulse as number)),
    weightFirst: first,
    weightLast: last,
    weightChange: first != null && last != null && weights.length > 1 ? Math.round((last - first) * 10) / 10 : null,
  };
};

/** Readings as spreadsheet rows for the doctor: one per reading, oldest first. */
export const vitalRows = (logs: readonly VitalLog[], nameOf: (memberId: string) => string, heightCm?: number | null) =>
  [...logs]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((l) => ({
      Name: nameOf(l.memberId),
      Date: l.day,
      Time: clockOf(new Date(l.at)),
      'Systolic (mmHg)': l.systolic ?? '',
      'Diastolic (mmHg)': l.diastolic ?? '',
      'Pulse (/min)': l.pulse ?? '',
      'Weight (kg)': l.weightKg ?? '',
      BMI: l.weightKg != null && heightCm ? bmiOf(l.weightKg, heightCm) : '',
      'Waist (cm)': l.waistCm ?? '',
      Comments: l.note ?? '',
    }));
