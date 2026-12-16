import type { SavingsEntryInput, SavingsGoal, SavingsGoalWithEntries } from '@shared/schemas';
import { request } from './api';

/** The family's savings goals with what was put in, and what the family spends in a month (from Finance), as the API returns them. */
export interface SavingsDoc {
  goals: SavingsGoalWithEntries[];
  monthlySpending: number | null;
}

const path = (id: string) => `/savings/${encodeURIComponent(id)}`;

export const fetchSavings = () => request<SavingsDoc>('GET', '/savings');
export const saveGoal = (goal: SavingsGoal) => request<SavingsDoc>('PUT', path(goal.id), goal);
export const deleteGoal = (id: string) => request<SavingsDoc>('DELETE', path(id));
export const saveEntry = (goalId: string, entryId: string, input: SavingsEntryInput) =>
  request<SavingsDoc>('PUT', `${path(goalId)}/entries/${encodeURIComponent(entryId)}`, input);
export const deleteEntry = (goalId: string, entryId: string) => request<SavingsDoc>('DELETE', `${path(goalId)}/entries/${encodeURIComponent(entryId)}`);
