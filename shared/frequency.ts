import type { TranslateFn } from './types.js';

/**
 * How often a subscription bills. The stored value is text: the three presets keep their old names ('Weekly', 'Monthly',
 * 'Yearly') so existing records are untouched, and anything else is `Every:<n>:<unit>` ("6 months" is `Every:6:month`).
 */
export type FrequencyUnit = 'day' | 'week' | 'month' | 'year';
interface Cycle {
  every: number;
  unit: FrequencyUnit;
}

export const FREQUENCY_UNITS: readonly FrequencyUnit[] = ['day', 'week', 'month', 'year'];

/** The longest custom period per unit (a year of days, a year of weeks, five years of months, ten years). */
export const MAX_EVERY: Record<FrequencyUnit, number> = { day: 365, week: 52, month: 60, year: 10 };

/** The choices the form lists before "Custom", in order. */
export const FREQUENCY_PRESETS = ['Weekly', 'Monthly', 'Every:6:month', 'Yearly'] as const;

const CUSTOM = /^Every:(\d{1,3}):(day|week|month|year)$/;

const PRESET_CYCLES: Record<string, Cycle> = {
  Weekly: { every: 1, unit: 'week' },
  Monthly: { every: 1, unit: 'month' },
  Yearly: { every: 1, unit: 'year' },
};

const inRange = (every: number, unit: FrequencyUnit): boolean => Number.isInteger(every) && every >= 1 && every <= MAX_EVERY[unit];

/** Whether `freq` is a value this module can store: a preset or a custom period within range. */
export const isFrequency = (freq: string): boolean => {
  if (freq in PRESET_CYCLES) return true;
  const m = CUSTOM.exec(freq);
  return !!m && inRange(Number(m[1]), m[2] as FrequencyUnit);
};

/** The period a stored value means. Blank or unknown values bill monthly, as they always have. */
export const parseFrequency = (freq?: string | null): Cycle => {
  if (freq && freq in PRESET_CYCLES) return PRESET_CYCLES[freq];
  const m = freq ? CUSTOM.exec(freq) : null;
  if (m && inRange(Number(m[1]), m[2] as FrequencyUnit)) return { every: Number(m[1]), unit: m[2] as FrequencyUnit };
  return PRESET_CYCLES.Monthly;
};

/** The value to store for a period: every 1 week/month/year is the preset, so "Every 1 month" and "Monthly" never both exist. */
export const frequencyValue = ({ every, unit }: Cycle): string => {
  if (every === 1 && unit === 'week') return 'Weekly';
  if (every === 1 && unit === 'month') return 'Monthly';
  if (every === 1 && unit === 'year') return 'Yearly';
  return `Every:${every}:${unit}`;
};

const WORDS: Record<string, string> = {
  daily: 'Every:1:day',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Every:3:month',
  yearly: 'Yearly',
  annually: 'Yearly',
  annual: 'Yearly',
  biannual: 'Every:6:month',
  semiannual: 'Every:6:month',
  semiannually: 'Every:6:month',
  'half-yearly': 'Every:6:month',
  'half yearly': 'Every:6:month',
};

/**
 * Turns what someone (or the AI assistant) wrote — "monthly", "6 months", "every 2 weeks", "Every:6:month" — into the
 * stored value, or undefined when it is not a period we can bill.
 */
export const normalizeFrequency = (raw?: string | null): string | undefined => {
  const s = (raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return undefined;
  if (WORDS[s]) return WORDS[s];
  const m = /^(?:every:|every |each )?(\d{1,3})[: ]?(day|week|month|year)s?$/.exec(s);
  if (!m) return undefined;
  const cycle: Cycle = { every: Number(m[1]), unit: m[2] as FrequencyUnit };
  return inRange(cycle.every, cycle.unit) ? frequencyValue(cycle) : undefined;
};

/** One billing period after `from` (a new date). Months stop at the month's end (31 Jan + 1 month is 28/29 Feb). */
export const addCycle = (from: Date, freq?: string | null): Date => {
  const { every, unit } = parseFrequency(freq);
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (unit === 'day') next.setDate(next.getDate() + every);
  else if (unit === 'week') next.setDate(next.getDate() + 7 * every);
  else if (unit === 'year') next.setFullYear(next.getFullYear() + every);
  else {
    const expectedDay = next.getDate();
    next.setMonth(next.getMonth() + every);
    if (next.getDate() !== expectedDay) next.setDate(0);
  }
  return next;
};

/**
 * The `k`th date of something that repeats, counted from `start` (k = 0 is the start itself). Counting from the start each time
 * means a monthly date on the 31st is the 31st of every month that has one (the 28th or 29th in February, then the 31st again),
 * instead of sliding down to the 28th for good as stepping from one date to the next does.
 */
export const occurrenceAt = (start: Date, freq: string | null | undefined, k: number): Date => {
  const { every, unit } = parseFrequency(freq);
  if (unit === 'day') return new Date(start.getFullYear(), start.getMonth(), start.getDate() + every * k);
  if (unit === 'week') return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * every * k);
  const months = (unit === 'year' ? 12 : 1) * every * k;
  const first = new Date(start.getFullYear(), start.getMonth() + months, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(start.getDate(), lastDay));
};

/** Roughly how many days one period lasts, for the "time until renewal" bar. */
export const cycleDays = (freq?: string | null): number => {
  const { every, unit } = parseFrequency(freq);
  if (unit === 'day') return every;
  if (unit === 'week') return 7 * every;
  if (unit === 'year') return 365 * every;
  return Math.round(30.44 * every);
};

/** What fraction of one payment lands in a month, so subscriptions of different periods can be added up. */
export const monthlyShare = (freq?: string | null): number => {
  const { every, unit } = parseFrequency(freq);
  if (unit === 'day') return 30.44 / every;
  if (unit === 'week') return 4.34 / every;
  if (unit === 'year') return 1 / (12 * every);
  return 1 / every;
};

/** The translation key for each unit, plural ("6 months"). */
export const FREQUENCY_UNIT_KEYS: Record<FrequencyUnit, string> = { day: 'freqDays', week: 'freqWeeks', month: 'freqMonths', year: 'freqYears' };

/** The period in words: "Monthly", "Every 6 months", "Every 3 weeks". */
export const frequencyLabel = (freq: string | null | undefined, t: TranslateFn): string => {
  const cycle = parseFrequency(freq);
  if (cycle.every === 1 && cycle.unit === 'week') return t('weekly');
  if (cycle.every === 1 && cycle.unit === 'month') return t('monthly');
  if (cycle.every === 1 && cycle.unit === 'year') return t('yearly');
  if (cycle.every === 1) return t('freqDaily');
  return `${t('freqEvery')} ${cycle.every} ${t(FREQUENCY_UNIT_KEYS[cycle.unit])}`;
};
