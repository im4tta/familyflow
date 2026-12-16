import { z } from 'zod';
import { isRealDate } from './dates.js';
import { clockOf, dayOf } from './medicine.js';

/**
 * Blood sugar readings from a home meter, for anyone in the family, laid out like the paper log book: a reading belongs to a moment
 * of the day (fasting, after breakfast, before and after lunch and dinner, bedtime) and may note insulin, carbs and a comment.
 * Readings are kept in mg/dL; mmol/L is only a way of showing them.
 */

export const GLUCOSE_SLOTS = ['fasting', 'afterBreakfast', 'beforeLunch', 'afterLunch', 'beforeDinner', 'afterDinner', 'bedtime', 'other'] as const;
export type GlucoseSlot = (typeof GLUCOSE_SLOTS)[number];

/** The log book's columns, in the order of the day (a reading at another moment is listed with the day, not in a column). */
export const BOOK_SLOTS: readonly GlucoseSlot[] = GLUCOSE_SLOTS.filter((s) => s !== 'other');

/** Slots taken before eating: judged against the fasting / before-meal range. */
const BEFORE_MEAL: readonly GlucoseSlot[] = ['fasting', 'beforeLunch', 'beforeDinner'];
export const isBeforeMeal = (slot: GlucoseSlot) => BEFORE_MEAL.includes(slot);

const id = z.string().min(1).max(80);

export const glucoseLogSchema = z
  .object({
    id,
    memberId: id,
    /** When it was measured (an instant), and its Phnom Penh day. */
    at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use a real time'),
    day: z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)'),
    /** The reading in mg/dL (home meters read about 20 to 600). */
    mgdl: z.number().int().min(10).max(700),
    slot: z.enum(GLUCOSE_SLOTS),
    /** Insulin given, in units, and carbs eaten, in grams (the log book's "Insulin/Carbs" line). */
    insulin: z.number().min(0).max(200).nullish(),
    carbs: z.number().min(0).max(1000).nullish(),
    note: z.string().trim().max(300).nullish(),
    /** Who wrote it down. */
    by: z.string().max(80).nullish(),
    /** The meter showed LO or HI instead of a number (mgdl then holds the edge used for colours and averages). */
    beyond: z.enum(['lo', 'hi']).nullish(),
  })
  .refine((l) => dayOf(new Date(l.at)) === l.day, { message: 'The day does not match the time', path: ['day'] });

export type GlucoseLog = z.infer<typeof glucoseLogSchema>;

/**
 * The family's meter, as printed on its box: Finetest Auto-coding Premium (Infopia, Osang Healthcare), REF INFM17B. It reads in mg/dL,
 * keeps 365 results with date and time, gives a result in 9 seconds from 1.5 µL of blood, and keeps up to 100 people apart by user
 * ID, which is why each family member has a meter ID here.
 */
export const METER = {
  name: 'Finetest Auto-coding Premium',
  maker: 'Infopia · Osang Healthcare',
  ref: 'INFM17B',
  unit: 'mgdl' as const,
  seconds: 9,
  bloodUl: 1.5,
  memory: 365,
  userIds: 100,
};
/** What a LO or HI result is kept as: the edges of what home meters read, so it colours as very low or high. */
export const BEYOND_MGDL = { lo: 20, hi: 600 } as const;

/** The meter setup shared by the family: which user ID on the meter is whose. */
export const glucoseMeterSchema = z.object({
  id,
  model: z.string().trim().max(80),
  /** Member id → the user ID they use on the meter (1–100). */
  userIds: z.record(z.string().max(80), z.number().int().min(1).max(100)),
});
export type GlucoseMeter = z.infer<typeof glucoseMeterSchema>;
export const METER_RECORD_ID = 'meter';

/** A reading as shown: "LO", "HI", or the number in the chosen unit. */
export const showReading = (log: Pick<GlucoseLog, 'mgdl' | 'beyond'>, unit: GlucoseUnit): string =>
  log.beyond ? log.beyond.toUpperCase() : showGlucose(log.mgdl, unit);

/** The moment of the day a reading taken at this clock time ("07:10") most likely belongs to. */
export const slotAt = (time: string): GlucoseSlot => {
  const [h, m] = time.split(':').map(Number);
  const mins = h * 60 + m;
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return 'fasting';
  if (mins < 11 * 60) return mins >= 4 * 60 ? 'afterBreakfast' : 'bedtime';
  if (mins < 12 * 60 + 30) return 'beforeLunch';
  if (mins < 16 * 60) return 'afterLunch';
  if (mins < 19 * 60) return 'beforeDinner';
  if (mins < 21 * 60 + 30) return 'afterDinner';
  return 'bedtime';
};
export const slotOf = (at: Date): GlucoseSlot => slotAt(clockOf(at));

/**
 * How a reading compares with the usual ranges for adults (American Diabetes Association): below 54 is very low and below 70 low;
 * fasting or before a meal 70–99 is normal, 100–125 a little high and 126 or more high; after a meal or at another time, under 140 is
 * normal, 140–199 a little high and 200 or more high. A home meter is a guide, not a diagnosis.
 */
export type GlucoseLevel = 'veryLow' | 'low' | 'normal' | 'elevated' | 'high';
export const glucoseLevel = (mgdl: number, slot: GlucoseSlot): GlucoseLevel => {
  if (mgdl < 54) return 'veryLow';
  if (mgdl < 70) return 'low';
  const [elevated, high] = isBeforeMeal(slot) ? [100, 126] : [140, 200];
  if (mgdl < elevated) return 'normal';
  return mgdl < high ? 'elevated' : 'high';
};

/** The normal range for the slot, in mg/dL, for showing the target ("70–99"). */
export const normalRange = (slot: GlucoseSlot): [number, number] => (isBeforeMeal(slot) ? [70, 99] : [70, 139]);

export type GlucoseUnit = 'mgdl' | 'mmol';
const MMOL = 18.016;
/** A reading in the chosen unit, as shown ("99", "5.5"). */
export const showGlucose = (mgdl: number, unit: GlucoseUnit): string => (unit === 'mmol' ? (mgdl / MMOL).toFixed(1) : String(Math.round(mgdl)));
/** What was typed, in the chosen unit, as mg/dL (null when it is not a number). */
export const toMgdl = (typed: string, unit: GlucoseUnit): number | null => {
  const n = Number(typed.replace(',', '.'));
  if (!typed.trim() || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(unit === 'mmol' ? n * MMOL : n);
};

interface GlucoseSummary {
  count: number;
  /** Average of all readings, of the fasting / before-meal ones and of the rest (null when there are none). */
  average: number | null;
  fastingAverage: number | null;
  afterAverage: number | null;
  /** Share of readings in the normal range, 0–100. */
  inRange: number | null;
  lows: number;
  /** Readings a little high, and high. */
  elevated: number;
  highs: number;
}

const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** A member's readings over the days from `from` (YYYY-MM-DD) on. */
export const summarize = (logs: readonly GlucoseLog[], from: string): GlucoseSummary => {
  const recent = logs.filter((l) => l.day >= from);
  const levels = recent.map((l) => glucoseLevel(l.mgdl, l.slot));
  return {
    count: recent.length,
    average: mean(recent.map((l) => l.mgdl)),
    fastingAverage: mean(recent.filter((l) => isBeforeMeal(l.slot)).map((l) => l.mgdl)),
    afterAverage: mean(recent.filter((l) => !isBeforeMeal(l.slot)).map((l) => l.mgdl)),
    inRange: recent.length ? Math.round((levels.filter((v) => v === 'normal').length / recent.length) * 100) : null,
    lows: levels.filter((v) => v === 'low' || v === 'veryLow').length,
    elevated: levels.filter((v) => v === 'elevated').length,
    highs: levels.filter((v) => v === 'high').length,
  };
};

/** One day of the log book: the readings in each column (newest last), and those at other moments. */
export interface BookDay {
  day: string;
  slots: Partial<Record<GlucoseSlot, GlucoseLog[]>>;
}

/** A member's readings as log book pages: newest day first. */
export const bookDays = (logs: readonly GlucoseLog[]): BookDay[] => {
  const days = new Map<string, BookDay>();
  for (const l of [...logs].sort((a, b) => a.at.localeCompare(b.at))) {
    const d = days.get(l.day) ?? { day: l.day, slots: {} };
    d.slots[l.slot] = [...(d.slots[l.slot] ?? []), l];
    days.set(l.day, d);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
};

/** Readings as spreadsheet rows for the doctor: one per reading, oldest first. */
export const glucoseRows = (logs: readonly GlucoseLog[], nameOf: (memberId: string) => string, slotName: (s: GlucoseSlot) => string) =>
  [...logs]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((l) => ({
      Name: nameOf(l.memberId),
      Date: l.day,
      Time: clockOf(new Date(l.at)),
      When: slotName(l.slot),
      'mg/dL': l.beyond ? l.beyond.toUpperCase() : l.mgdl,
      'mmol/L': showReading(l, 'mmol'),
      'Insulin (units)': l.insulin ?? '',
      'Carbs (g)': l.carbs ?? '',
      Comments: l.note ?? '',
    }));
