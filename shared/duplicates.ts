import { expensePayment, fromBank, samePayment } from './statement.js';
import type { Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, Trip } from './types.js';

/**
 * "You may already have this": what an entry about to be saved looks like among what the family already has. Pure, so
 * the app can ask before saving and tests can pin the rules down. Each returns the existing records it resembles.
 */

const norm = (s: string | undefined) =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Same words, or one name contains the other ("Total" / "Total Santhormuk"). */
export const similarText = (a: string | undefined, b: string | undefined) => {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))));
};

/**
 * Spending that is probably the same payment: one already imported from the bank (same amount within two days, riel
 * compared in riel), or one typed in before on the same day with the same amount and the same category or name.
 */
export const similarExpenses = (candidate: Expense, expenses: Expense[]): Expense[] => {
  if (candidate.isSubscription) return expenses.filter((e) => e.id !== candidate.id && e.isSubscription && similarText(e.title, candidate.title));
  const payment = expensePayment(candidate);
  return expenses.filter((e) => {
    if (e.id === candidate.id || e.isSubscription || !samePayment(payment, expensePayment(e))) return false;
    if (fromBank(e) !== fromBank(candidate)) return true;
    return e.date === candidate.date && (e.category === candidate.category || similarText(e.title, candidate.title));
  });
};

export const similarHealthRecords = (candidate: MedicalRecord, records: MedicalRecord[]): MedicalRecord[] =>
  records.filter(
    (r) =>
      r.id !== candidate.id &&
      r.type === candidate.type &&
      r.date === candidate.date &&
      (r.memberId ?? '') === (candidate.memberId ?? '') &&
      similarText(r.title, candidate.title),
  );

/** One measurement per day is plenty. */
export const similarGrowth = (candidate: GrowthRecord, records: GrowthRecord[]): GrowthRecord[] =>
  records.filter((r) => r.id !== candidate.id && r.date === candidate.date);

export const similarMilestones = (candidate: Milestone, milestones: Milestone[]): Milestone[] =>
  milestones.filter((m) => m.id !== candidate.id && norm(m.title) === norm(candidate.title));

export const similarTrips = (candidate: Trip, trips: Trip[]): Trip[] =>
  trips.filter((t) => t.id !== candidate.id && t.startDate === candidate.startDate && similarText(t.title, candidate.title));

export const similarCaregivers = (candidate: Caregiver, caregivers: Caregiver[]): Caregiver[] =>
  caregivers.filter((c) => c.id !== candidate.id && norm(c.name) === norm(candidate.name));
