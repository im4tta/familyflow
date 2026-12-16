import { addDays } from './dates.js';
import { daysBetween, isRealDate } from './policy.js';
import type { WaterBill } from './types.js';

/**
 * A Phnom Penh water bill (PPWSA) is not one rate times the cubic metres. The usage is split into steps, each at its own
 * rate (the more you use, the dearer), then a sewage share (a percentage of the water) and the meter's upkeep are added,
 * and the total is rounded up to the next 100 riel. Everything here is pure, so the form, the receipt and the tests agree.
 */

/** The rates printed on the family's bill, used for the very first bill; later bills start from the previous one. */
const FIRST_BILL_TIERS = [400, 720, 960] as const;
const FIRST_BILL_SEWAGE_PCT = 10;
const FIRST_BILL_METER_RATE = 750;
/** The bill is due about two weeks after it is issued. */
const DAYS_TO_PAY = 15;

const round = (n: number, places: number): number => {
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/** Cubic metres between two meter readings (never negative). */
export const usedM3 = (previous: number | undefined, current: number | undefined): number => round(Math.max(0, (current ?? 0) - (previous ?? 0)), 2);

/** Rounds up to the next `step` riel, the way the bill does ("35,758.40" is billed as "35,800"). */
export const roundUpTo = (riel: number, step = 100): number => Math.ceil(round(riel / step, 6)) * step;

interface BillLines {
  steps: { m3: number; rate: number; amount: number }[];
  /** The water itself: every step added up. */
  water: number;
  sewage: number;
  meter: number;
  /** Water, sewage and meter, before rounding. */
  charges: number;
}

/** Every line of the bill, worked out from what the bill says. */
export const billLines = (bill: Pick<WaterBill, 'tiers' | 'sewagePct' | 'meterMonths' | 'meterRate'>): BillLines => {
  const steps = bill.tiers.map((t) => ({ m3: t.m3, rate: t.rate, amount: round(t.m3 * t.rate, 2) }));
  const water = round(
    steps.reduce((sum, s) => sum + s.amount, 0),
    2,
  );
  const sewage = round((water * (bill.sewagePct ?? 0)) / 100, 2);
  const meter = round((bill.meterMonths ?? 0) * (bill.meterRate ?? 0), 2);
  return { steps, water, sewage, meter, charges: round(water + sewage + meter, 2) };
};

/** What the family pays when the bill is worked out from its lines: charges rounded up, plus anything carried over. */
export const payableOf = (bill: Pick<WaterBill, 'tiers' | 'sewagePct' | 'meterMonths' | 'meterRate' | 'carried'>): number =>
  roundUpTo(billLines(bill).charges) + (bill.carried ?? 0);

/** The rounding the bill added (positive) or took off, given what was actually paid. */
export const roundingOf = (bill: Pick<WaterBill, 'tiers' | 'sewagePct' | 'meterMonths' | 'meterRate' | 'carried'>, paid: number): number =>
  round(paid - (bill.carried ?? 0) - billLines(bill).charges, 2);

/**
 * Gives the last step whatever the other steps leave of the cubic metres used, so only the first steps have to be typed.
 * Steps are left alone until the used amount is known and at least one earlier step is filled in (before that, the
 * whole usage would land in the dearest step, which is never what the bill says).
 */
export const fillLastStep = (tiers: WaterBill['tiers'], used: number): WaterBill['tiers'] => {
  if (tiers.length < 2 || used <= 0) return tiers;
  const others = tiers.slice(0, -1).reduce((sum, t) => sum + t.m3, 0);
  if (others <= 0) return tiers;
  return tiers.map((t, i) => (i === tiers.length - 1 ? { ...t, m3: Math.max(0, round(used - others, 2)) } : t));
};

/** How far the steps' cubic metres are from the metres used (zero when they add up). */
export const stepsGap = (tiers: WaterBill['tiers'], used: number): number => round(used - tiers.reduce((sum, t) => sum + t.m3, 0), 2);

/** The next bill, started from the last one: same rates and meter fee, and the new period starts where the last one ended. */
export const nextBillFrom = (last: { bill?: WaterBill } | undefined): WaterBill => {
  const before = last?.bill;
  return {
    periodStart: before?.periodEnd ?? undefined,
    tiers: (before?.tiers.length ? before.tiers.map((t) => t.rate) : [...FIRST_BILL_TIERS]).map((rate) => ({ m3: 0, rate })),
    sewagePct: before?.sewagePct ?? FIRST_BILL_SEWAGE_PCT,
    meterMonths: before?.meterMonths ?? 2,
    meterRate: before?.meterRate ?? FIRST_BILL_METER_RATE,
  };
};

/** The bill's last day and the day to pay by: what was typed, else the bill date and two weeks after it. */
export const billDates = (bill: Pick<WaterBill, 'periodEnd' | 'dueDate'>, billDate: string): { periodEnd: string; dueDate: string } => ({
  periodEnd: bill.periodEnd || billDate,
  dueDate: bill.dueDate || addDays(billDate, DAYS_TO_PAY),
});

/** What is kept with the expense: nothing when no step was filled in (a bill typed as just an amount), else the bill with its dates settled. An unpaid bill is always kept: its reminders need it. */
export const finishBill = (bill: WaterBill | undefined, billDate: string): WaterBill | undefined => {
  if (!bill || !(bill.tiers.some((t) => t.m3 > 0) || bill.invoiceNo?.trim() || bill.paid === false)) return undefined;
  return { ...bill, invoiceNo: bill.invoiceNo?.trim() || undefined, ...billDates(bill, billDate) };
};

/** Days before the pay-by date on which an unpaid bill is reminded about (the day itself is 0), and how late it gets reminded again. */
const BILL_BEFORE = [7, 3, 1, 0] as const;
const BILL_LATE = [1, 3, 7] as const;

/**
 * Which reminder an unpaid bill is at, as a short key, or null when it is too early. A stage is reached once and stays
 * until the next, so a daily job that misses a day still sends each reminder once; after a week late it repeats weekly.
 */
export const billReminderStage = (daysUntilDue: number): string | null => {
  if (daysUntilDue < 0) {
    const late = -daysUntilDue;
    return late > 7 ? `late-w${Math.floor(late / 7)}` : `late-${BILL_LATE.filter((d) => d <= late).pop()}`;
  }
  const step = [...BILL_BEFORE].reverse().find((d) => daysUntilDue <= d);
  return step === undefined ? null : `before-${step}`;
};

/** The pay-by date of a bill that is still unpaid, and the days from `today` to it (negative when late); null when it is paid or not tracked. */
export const unpaidBill = (expense: { date: string; bill?: WaterBill }, today: string): { due: string; days: number } | null => {
  if (expense.bill?.paid !== false) return null;
  const due = billDates(expense.bill, expense.date).dueDate;
  return { due, days: daysBetween(today, due) };
};

/** Riel per cubic metre actually paid, a number to compare one month with the next. */
export const rielPerM3 = (paid: number, used: number): number | null => (used > 0 ? Math.round(paid / used) : null);

// ---------- reading a photo ----------

/** What a model made of a photo of a water bill or of the meter itself, cleaned up and checked. */
export interface WaterScan {
  /** `bill`: a printed PPWSA bill; `meter`: just the meter; `unreadable`: nothing usable. */
  kind: 'bill' | 'meter' | 'unreadable';
  billDate?: string;
  previousReading?: number;
  currentReading?: number;
  bill?: WaterBill;
  /** The amount to pay, in riel, as printed. */
  amount?: number;
  /** Things worth a second look: `readings` (new below old, dropped), `steps` (steps do not add up to the m³ used), `total` (the printed total is not what the lines add up to). */
  warnings: ('readings' | 'steps' | 'total')[];
}

const num = (v: unknown, max = 1e9): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
const text = (v: unknown, max = 60): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const date = (v: unknown): string | undefined => (typeof v === 'string' && isRealDate(v.trim()) ? v.trim() : undefined);

/**
 * Takes what the model said (anything at all: it is untrusted) and keeps only what is sound. Dates must be real,
 * numbers must be sensible, and the usual mistakes are reported rather than hidden, so the form can say "check this".
 */
export const cleanScan = (raw: unknown): WaterScan => {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  let previousReading = num(r.previousReading, 1e7);
  const currentReading = num(r.currentReading, 1e7);
  const warnings: WaterScan['warnings'] = [];
  if (previousReading !== undefined && currentReading !== undefined && currentReading < previousReading) {
    // One of the two was misread; the new reading is the one worth keeping.
    previousReading = undefined;
    warnings.push('readings');
  }
  const tiers = (Array.isArray(r.tiers) ? r.tiers : [])
    .slice(0, 8)
    .map((t) => ({ m3: num((t as Record<string, unknown>)?.m3, 100_000), rate: num((t as Record<string, unknown>)?.rate, 1_000_000) }))
    .filter((t): t is { m3: number; rate: number } => t.m3 !== undefined && t.rate !== undefined);
  const amount = num(r.amountToPay);
  const kind =
    r.kind === 'bill' && (tiers.length > 0 || amount !== undefined) ? 'bill' : r.kind === 'meter' && currentReading !== undefined ? 'meter' : 'unreadable';
  if (kind === 'unreadable') return { kind, warnings };
  if (kind === 'meter') return { kind, currentReading, previousReading, warnings };

  const bill: WaterBill = {
    invoiceNo: text(r.invoiceNo),
    dueDate: date(r.dueDate),
    periodStart: date(r.periodStart),
    periodEnd: date(r.periodEnd),
    tiers,
    sewagePct: num(r.sewagePct, 100),
    meterMonths: num(r.meterMonths, 120),
    meterRate: num(r.meterRate, 1_000_000),
    carried: typeof r.carried === 'number' && Number.isFinite(r.carried) && Math.abs(r.carried) <= 1e8 ? r.carried : undefined,
    paid: typeof r.paid === 'boolean' ? r.paid : undefined,
  };
  if (currentReading !== undefined && previousReading !== undefined && tiers.length && Math.abs(stepsGap(tiers, usedM3(previousReading, currentReading))) > 0.2)
    warnings.push('steps');
  // The printed total is rounded up to 100 riel; anything further off means a line was misread.
  if (amount !== undefined && tiers.length && Math.abs(payableOf(bill) - amount) > 100) warnings.push('total');
  return { kind, billDate: date(r.billDate), previousReading, currentReading, bill, amount, warnings };
};

/** The fields of the expense form a scan can fill in. */
interface ScanFields {
  date?: string;
  previousReading?: number;
  currentReading?: number;
  bill?: WaterBill;
  amount?: number | string;
}

/**
 * What to put in the form from a scan. A bill fills everything it read (the rates and fees it did not read stay as they
 * were, from the last bill); a meter photo only gives the new reading, since the old one is already there from the last bill.
 */
export const applyScan = <E extends ScanFields>(form: E, scan: WaterScan, last: { bill?: WaterBill } | undefined): E & ScanFields => {
  if (scan.kind === 'unreadable') return form;
  if (scan.kind === 'meter') return { ...form, currentReading: scan.currentReading };
  const base = form.bill ?? nextBillFrom(last);
  const read = scan.bill;
  const bill: WaterBill = {
    ...base,
    ...(read
      ? {
          invoiceNo: read.invoiceNo ?? base.invoiceNo,
          dueDate: read.dueDate ?? base.dueDate,
          periodStart: read.periodStart ?? base.periodStart,
          periodEnd: read.periodEnd ?? base.periodEnd,
          tiers: read.tiers.length ? read.tiers : base.tiers,
          sewagePct: read.sewagePct ?? base.sewagePct,
          meterMonths: read.meterMonths ?? base.meterMonths,
          meterRate: read.meterRate ?? base.meterRate,
          carried: read.carried ?? base.carried,
          paid: read.paid ?? base.paid,
        }
      : {}),
  };
  return {
    ...form,
    date: scan.billDate ?? form.date,
    previousReading: scan.previousReading ?? form.previousReading,
    currentReading: scan.currentReading ?? form.currentReading,
    bill,
    amount: scan.amount ?? (payableOf(bill) > 0 ? payableOf(bill) : form.amount),
  };
};
