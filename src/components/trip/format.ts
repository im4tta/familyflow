import type { Assumptions, PlanDoc, Task } from '@shared/tripPlan';
import type { TranslateFn } from '@shared/types';
import { uiLocale } from '../UI';

export const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

export const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
export const eur = (n: number) => `€${Math.round(n).toLocaleString('en-US')}`;

export const dateText = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), opts);

/** "April 2030". */
export const monthYear = (iso: string) => dateText(iso, { month: 'long', year: 'numeric' });

export const monthName = (t: TranslateFn, month: number) => t('monthNames').split(',')[month - 1] ?? String(month);

/** A built-in task or document shows in the app's language until the family renames it. */
export const taskTitle = (t: TranslateFn, task: Pick<Task, 'key' | 'title'>) => (task.key ? t(task.key) : task.title);
export const docLabel = (t: TranslateFn, doc: Pick<PlanDoc, 'key' | 'label'>) => (doc.key ? t(doc.key) : doc.label);

type FieldUnit = 'eur' | 'usd' | 'pct' | 'count' | 'days' | 'rate';

/** Every number the family can change, with the translation key of its name; one list drives the per-line sheets and the full list. */
export const ASSUMPTION_FIELDS: { key: keyof Assumptions; label: string; unit: FieldUnit; step: number }[] = [
  { key: 'usdPerEur', label: 'aUsdPerEur', unit: 'rate', step: 0.01 },
  { key: 'inflationPct', label: 'aInflation', unit: 'pct', step: 0.5 },
  { key: 'contingencyPct', label: 'aContingency', unit: 'pct', step: 1 },
  { key: 'flightAdultEur', label: 'aFlightAdult', unit: 'eur', step: 10 },
  { key: 'flightChildPct', label: 'aFlightChild', unit: 'pct', step: 5 },
  { key: 'foodAdultEur', label: 'aFoodAdult', unit: 'eur', step: 1 },
  { key: 'foodChildEur', label: 'aFoodChild', unit: 'eur', step: 1 },
  { key: 'sightsAdultEur', label: 'aSightsAdult', unit: 'eur', step: 1 },
  { key: 'sightsChildEur', label: 'aSightsChild', unit: 'eur', step: 1 },
  { key: 'localAdultEur', label: 'aLocalAdult', unit: 'eur', step: 1 },
  { key: 'localChildEur', label: 'aLocalChild', unit: 'eur', step: 1 },
  { key: 'trainLegAdultEur', label: 'aTrainLeg', unit: 'eur', step: 1 },
  { key: 'trainChildPct', label: 'aTrainChild', unit: 'pct', step: 5 },
  { key: 'trainLegs', label: 'aTrainLegs', unit: 'count', step: 1 },
  { key: 'cityTaxAdultEur', label: 'aCityTax', unit: 'eur', step: 0.5 },
  { key: 'insuranceAdultEur', label: 'aInsAdult', unit: 'eur', step: 1 },
  { key: 'insuranceChildEur', label: 'aInsChild', unit: 'eur', step: 1 },
  { key: 'vfsFeeEur', label: 'aVfs', unit: 'eur', step: 1 },
  { key: 'passportAdultUsd', label: 'aPassAdult', unit: 'usd', step: 5 },
  { key: 'passportChildUsd', label: 'aPassChild', unit: 'usd', step: 5 },
  { key: 'passportPhotosUsd', label: 'aPassPhotos', unit: 'usd', step: 1 },
  { key: 'transfersEur', label: 'aTransfers', unit: 'eur', step: 5 },
  { key: 'visaApplyDaysBefore', label: 'aApplyDays', unit: 'days', step: 5 },
];
