import { WHO_GROWTH_STANDARDS } from '@shared/constants';
import { parseISODate } from '@shared/dates';
import type { Caregiver, Expense, GrowthRecord, MedicalRecord } from '@shared/types';
import { getVaccinationStatus } from '@shared/vaccines';

/** Pure calculations behind the Excel workbook and the printable report. */

export const inRange = (date: string | undefined, start: string, end: string) => !!date && date >= start && date <= end;

export const spendByCategory = (expenses: Expense[]): { name: string; value: number }[] => {
  const totals = new Map<string, number>();
  for (const e of expenses) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
  return [...totals].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};

export interface UtilityRow {
  date: string;
  type: 'Electricity' | 'Water' | 'Gas';
  previous?: number;
  current?: number;
  usage?: number;
  unitRate?: number;
  liters?: number;
  pricePerLiter?: number;
  amount: number;
}

/** Electricity/water usage is current minus previous reading; gas is litres filled. */
export const utilityRows = (expenses: Expense[]): UtilityRow[] =>
  expenses
    .filter((e): e is Expense & { category: UtilityRow['type'] } => e.category === 'Electricity' || e.category === 'Water' || e.category === 'Gas')
    .map((e) => ({
      date: e.date,
      type: e.category,
      previous: e.previousReading,
      current: e.currentReading,
      usage: e.previousReading != null && e.currentReading != null ? Math.max(0, e.currentReading - e.previousReading) : undefined,
      unitRate: e.unitRate,
      liters: e.liters,
      pricePerLiter: e.pricePerLiter,
      amount: e.amount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

export const utilityTotals = (rows: UtilityRow[]) =>
  (['Electricity', 'Water', 'Gas'] as const).map((type) => {
    const mine = rows.filter((r) => r.type === type);
    return {
      type,
      count: mine.length,
      spend: mine.reduce((s, r) => s + r.amount, 0),
      usage: mine.reduce((s, r) => s + (type === 'Gas' ? (r.liters ?? 0) : (r.usage ?? 0)), 0),
    };
  });

/** WHO median at an age in months, interpolating between the published points. */
export const whoMedian = (ageMonths: number): { height: number; weight: number; head: number } | null => {
  const table = WHO_GROWTH_STANDARDS;
  if (ageMonths < table[0].age || ageMonths > table[table.length - 1].age) return null;
  const hi = table.findIndex((p) => p.age >= ageMonths);
  const b = table[hi];
  const a = table[Math.max(0, hi - (b.age === ageMonths ? 0 : 1))];
  const f = b.age === a.age ? 0 : (ageMonths - a.age) / (b.age - a.age);
  const lerp = (x: number, y: number) => x + (y - x) * f;
  return { height: lerp(a.height, b.height), weight: lerp(a.weight, b.weight), head: lerp(a.headCircumference, b.headCircumference) };
};

export interface GrowthRow {
  record: GrowthRecord;
  who: ReturnType<typeof whoMedian>;
}

export const growthRows = (records: GrowthRecord[]): GrowthRow[] =>
  [...records].sort((a, b) => a.date.localeCompare(b.date)).map((record) => ({ record, who: whoMedian(record.ageMonths) }));

export interface ChildSummary {
  child: Caregiver;
  ageMonths: number | null;
  vaccines: {
    done: number;
    total: number;
    percent: number;
    overdue: { name: string; ageMonths: number; dueDate: string }[];
    upcoming: { name: string; ageMonths: number; dueDate: string }[];
  } | null;
  schedule: { name: string; ageMonths: number; dueDate: string; state: 'done' | 'overdue' | 'upcoming' | 'later' }[];
}

export const childSummaries = (caregivers: Caregiver[], health: MedicalRecord[], today: Date): ChildSummary[] => {
  const children = caregivers.filter((c) => c.role === 'Child');
  return children.map((child) => {
    const status = getVaccinationStatus(child, health, children.length, today, 45);
    if (!status) return { child, ageMonths: null, vaccines: null, schedule: [] };
    return {
      child,
      ageMonths: status.ageMonths,
      vaccines: { done: status.totalDone, total: status.totalScheduled, percent: status.progressPercent, overdue: status.overdue, upcoming: status.upcoming },
      schedule: status.schedule.flatMap((g) =>
        g.vaccines.map((v) => ({
          name: v.name,
          ageMonths: g.ageMonths,
          dueDate: g.dueDate,
          state: v.done
            ? ('done' as const)
            : v.due
              ? ('overdue' as const)
              : parseISODate(g.dueDate).getTime() - today.getTime() <= 45 * 86_400_000
                ? ('upcoming' as const)
                : ('later' as const),
        })),
      ),
    };
  });
};
