import { z } from 'zod';
import { isRealDate } from './dates.js';
import type { Sex } from './vitals.js';

/**
 * Blood test results from a lab sheet: the date, the lab, and one line per test with the number and its unit. The tests that matter
 * most for grown-ups (sugar, fats, kidneys, liver, uric acid, haemoglobin) are known here with their usual adult ranges, so each
 * number is coloured and each can be followed over the years; anything else on the sheet is kept as printed, with its own range.
 * Ranges differ a little between labs: the sheet's own range wins when in doubt, and the doctor reads the results.
 */

/** How a number compares with the usual range: normal, near the edge, or out of it (low or high). */
export interface LabJudgement {
  level: 'normal' | 'borderline' | 'out';
  /** Which side, for borderline and out. */
  dir?: 'low' | 'high';
}

const NORMAL: LabJudgement = { level: 'normal' };
const HIGH_EDGE: LabJudgement = { level: 'borderline', dir: 'high' };
const HIGH: LabJudgement = { level: 'out', dir: 'high' };
const LOW_EDGE: LabJudgement = { level: 'borderline', dir: 'low' };
const LOW: LabJudgement = { level: 'out', dir: 'low' };

/** Normal below `edge`, borderline from `edge` to below `out`, high from `out`. */
const upper = (v: number, edge: number, out: number): LabJudgement => (v < edge ? NORMAL : v < out ? HIGH_EDGE : HIGH);
/** Normal from `lo` to `hi` (both included), low or high outside. */
const between = (v: number, lo: number, hi: number): LabJudgement => (v < lo ? LOW : v > hi ? HIGH : NORMAL);
const bySex = <T>(sex: Sex | null | undefined, male: T, female: T, either: T): T => (sex === 'male' ? male : sex === 'female' ? female : either);

export const LAB_GROUPS = ['sugar', 'fats', 'kidney', 'liver', 'blood'] as const;
type LabGroup = (typeof LAB_GROUPS)[number];

interface LabTest {
  group: LabGroup;
  /** The unit ranges are kept in, and the others a lab may print, as what to multiply by (or a formula) to get the first. */
  unit: string;
  units: Record<string, number | ((v: number) => number)>;
  /** Decimals to show in the main unit. */
  decimals: number;
  judge: (v: number, sex?: Sex | null) => LabJudgement;
  /** The usual range, as shown next to a result ("< 5.7", "70–99"). */
  range: (sex?: Sex | null) => string;
}

const MMOL_CHOL = 38.67;
/**
 * The tests known here. Sugar: HbA1c and fasting glucose (American Diabetes Association). Fats: total, LDL and HDL cholesterol and
 * triglycerides (US National Cholesterol Education Program). Kidneys: creatinine, eGFR (KDIGO), urea and uric acid. Liver: ALT and
 * AST. Blood: haemoglobin (WHO, anaemia).
 */
export const LAB_TESTS = {
  hba1c: {
    group: 'sugar',
    unit: '%',
    units: { '%': 1, 'mmol/mol': (v: number) => v / 10.929 + 2.15 },
    decimals: 1,
    judge: (v: number) => upper(v, 5.7, 6.5),
    range: () => '< 5.7',
  },
  glucose: {
    group: 'sugar',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'mmol/L': 18.016 },
    decimals: 0,
    judge: (v: number) => (v < 70 ? LOW : upper(v, 100, 126)),
    range: () => '70–99',
  },
  cholesterol: {
    group: 'fats',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'mmol/L': MMOL_CHOL },
    decimals: 0,
    judge: (v: number) => upper(v, 200, 240),
    range: () => '< 200',
  },
  ldl: {
    group: 'fats',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'mmol/L': MMOL_CHOL },
    decimals: 0,
    judge: (v: number) => upper(v, 130, 160),
    range: () => '< 130',
  },
  hdl: {
    group: 'fats',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'mmol/L': MMOL_CHOL },
    decimals: 0,
    judge: (v: number, sex?: Sex | null) => (v < bySex(sex, 40, 50, 40) ? LOW : NORMAL),
    range: (sex?: Sex | null) => `≥ ${bySex(sex, 40, 50, 40)}`,
  },
  triglycerides: {
    group: 'fats',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'mmol/L': 88.57 },
    decimals: 0,
    judge: (v: number) => upper(v, 150, 200),
    range: () => '< 150',
  },
  creatinine: {
    group: 'kidney',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'µmol/L': 1 / 88.4 },
    decimals: 2,
    judge: (v: number, sex?: Sex | null) => between(v, ...bySex<[number, number]>(sex, [0.7, 1.3], [0.6, 1.1], [0.6, 1.3])),
    range: (sex?: Sex | null) => bySex(sex, '0.7–1.3', '0.6–1.1', '0.6–1.3'),
  },
  egfr: {
    group: 'kidney',
    unit: 'mL/min/1.73m²',
    units: { 'mL/min/1.73m²': 1 },
    decimals: 0,
    judge: (v: number) => (v >= 90 ? NORMAL : v >= 60 ? LOW_EDGE : LOW),
    range: () => '≥ 90',
  },
  urea: {
    group: 'kidney',
    unit: 'mg/dL',
    // A lab printing urea in mmol/L: as blood urea nitrogen in mg/dL.
    units: { 'mg/dL': 1, 'mmol/L': 2.8 },
    decimals: 0,
    judge: (v: number) => between(v, 7, 20),
    range: () => '7–20',
  },
  uricAcid: {
    group: 'kidney',
    unit: 'mg/dL',
    units: { 'mg/dL': 1, 'µmol/L': 1 / 59.48 },
    decimals: 1,
    judge: (v: number, sex?: Sex | null) => between(v, ...bySex<[number, number]>(sex, [3.4, 7], [2.4, 6], [2.4, 7])),
    range: (sex?: Sex | null) => bySex(sex, '3.4–7.0', '2.4–6.0', '2.4–7.0'),
  },
  alt: {
    group: 'liver',
    unit: 'U/L',
    units: { 'U/L': 1 },
    decimals: 0,
    judge: (v: number) => (v <= 40 ? NORMAL : HIGH),
    range: () => '≤ 40',
  },
  ast: {
    group: 'liver',
    unit: 'U/L',
    units: { 'U/L': 1 },
    decimals: 0,
    judge: (v: number) => (v <= 40 ? NORMAL : HIGH),
    range: () => '≤ 40',
  },
  hemoglobin: {
    group: 'blood',
    unit: 'g/dL',
    units: { 'g/dL': 1, 'g/L': 0.1 },
    decimals: 1,
    judge: (v: number, sex?: Sex | null) => between(v, ...bySex<[number, number]>(sex, [13, 17.5], [12, 15.5], [12, 17.5])),
    range: (sex?: Sex | null) => bySex(sex, '13.0–17.5', '12.0–15.5', '12.0–17.5'),
  },
} satisfies Record<string, LabTest>;

export type LabTestKey = keyof typeof LAB_TESTS;
export const LAB_TEST_KEYS = Object.keys(LAB_TESTS) as LabTestKey[];
export const isLabTest = (v: string): v is LabTestKey => v in LAB_TESTS;
/** A line that is none of the known tests, kept as the sheet prints it. */
export const OTHER_TEST = 'other';

const labItemSchema = z
  .object({
    /** One of LAB_TEST_KEYS, or "other" with its name. */
    test: z.string().min(1).max(40),
    name: z.string().trim().max(60).nullish(),
    value: z.number().finite().min(0).max(1_000_000),
    unit: z.string().trim().max(24),
    /** For another test: the range printed on the sheet, and whether it is flagged low or high there. */
    range: z.string().trim().max(40).nullish(),
    flag: z.enum(['low', 'high']).nullish(),
  })
  .refine((i) => (isLabTest(i.test) ? i.unit in LAB_TESTS[i.test].units : i.test === OTHER_TEST && !!i.name?.trim()), {
    message: 'Pick a test and its unit',
    path: ['test'],
  });
export type LabItem = z.infer<typeof labItemSchema>;

export const labResultSchema = z.object({
  id: z.string().min(1).max(80),
  memberId: z.string().min(1).max(80),
  /** The day the blood was taken. */
  date: z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)'),
  lab: z.string().trim().max(80).nullish(),
  items: z.array(labItemSchema).min(1).max(60),
  note: z.string().trim().max(300).nullish(),
  by: z.string().max(80).nullish(),
});
export type LabResult = z.infer<typeof labResultSchema>;

/** A known test's number in its main unit (what the ranges are in). */
export const toMain = (test: LabTestKey, value: number, unit: string): number => {
  const f = (LAB_TESTS[test].units as Record<string, number | ((v: number) => number)>)[unit] ?? 1;
  return typeof f === 'function' ? f(value) : value * f;
};
export const showMain = (test: LabTestKey, v: number): string => {
  return v.toFixed(LAB_TESTS[test].decimals);
};

/** How one line of a sheet compares: a known test against its range, another by the flag printed on the sheet (null with none). */
export const judgeItem = (item: Pick<LabItem, 'test' | 'value' | 'unit' | 'flag'>, sex?: Sex | null): LabJudgement | null => {
  if (isLabTest(item.test)) return LAB_TESTS[item.test].judge(toMain(item.test, item.value, item.unit), sex);
  if (item.flag) return { level: 'out', dir: item.flag };
  return null;
};

/** Lines out of range or near the edge, on a sheet. */
export const flaggedItems = (result: LabResult, sex?: Sex | null): LabItem[] => result.items.filter((i) => (judgeItem(i, sex)?.level ?? 'normal') !== 'normal');

export interface TestPoint {
  date: string;
  resultId: string;
  /** In the main unit. */
  value: number;
  judgement: LabJudgement;
}

/** One known test over the years, oldest first (the last line of a sheet wins when a test is printed twice). */
export const testHistory = (results: readonly LabResult[], test: LabTestKey, sex?: Sex | null): TestPoint[] =>
  [...results]
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((r) => {
      const item = r.items.filter((i) => i.test === test).at(-1);
      if (!item) return [];
      const value = toMain(test, item.value, item.unit);
      return [{ date: r.date, resultId: r.id, value, judgement: LAB_TESTS[test].judge(value, sex) }];
    });

/** The known tests a person has results for, in the catalogue's order. */
export const testsTaken = (results: readonly LabResult[]): LabTestKey[] => {
  const seen = new Set(results.flatMap((r) => r.items.map((i) => i.test)));
  return LAB_TEST_KEYS.filter((k) => seen.has(k));
};

// ——— Reading a photo of the sheet ———

/** How labs spell units, to the spelling used here. */
const UNIT_ALIASES: Record<string, string> = {
  '%': '%',
  'mmol/mol': 'mmol/mol',
  'mg/dl': 'mg/dL',
  'mg%': 'mg/dL',
  'mmol/l': 'mmol/L',
  'umol/l': 'µmol/L',
  'µmol/l': 'µmol/L',
  'μmol/l': 'µmol/L',
  'u/l': 'U/L',
  'iu/l': 'U/L',
  'g/dl': 'g/dL',
  'g/l': 'g/L',
  'ml/min/1.73m2': 'mL/min/1.73m²',
  'ml/min/1.73m²': 'mL/min/1.73m²',
  'ml/min/1.73 m2': 'mL/min/1.73m²',
  'ml/min/1.73 m²': 'mL/min/1.73m²',
  'ml/min': 'mL/min/1.73m²',
};
export const normalizeUnit = (unit: string): string => UNIT_ALIASES[unit.trim().toLowerCase().replace(/\s+/g, ' ')] ?? unit.trim();

export interface LabScan {
  kind: 'labs' | 'unreadable';
  date?: string;
  lab?: string;
  items: LabItem[];
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** What the model read, kept only where it is sound: known tests in a unit they come in, other lines with a name and a number. */
export const cleanLabScan = (raw: unknown): LabScan => {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const items: LabItem[] = [];
  for (const x of (Array.isArray(r.items) ? r.items : []).slice(0, 60)) {
    const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
    const value = typeof o.value === 'number' && Number.isFinite(o.value) && o.value >= 0 && o.value <= 1_000_000 ? o.value : undefined;
    if (value === undefined) continue;
    const unit = normalizeUnit(str(o.unit, 24) ?? '');
    const name = str(o.name, 60);
    const range = str(o.range, 40);
    const flag = o.flag === 'low' || o.flag === 'high' ? o.flag : null;
    const test = typeof o.test === 'string' ? o.test : '';
    if (isLabTest(test) && unit in LAB_TESTS[test].units) items.push({ test, value, unit, name: null, range: null, flag: null });
    else if (name) items.push({ test: OTHER_TEST, name, value, unit, range: range ?? null, flag });
  }
  const date = typeof r.date === 'string' && isRealDate(r.date) ? r.date : undefined;
  if (!items.length) return { kind: 'unreadable', items: [] };
  return { kind: 'labs', date, lab: str(r.lab, 80), items };
};
