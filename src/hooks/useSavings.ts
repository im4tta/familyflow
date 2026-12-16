import { monthStatus, savingsReminderStage } from '@shared/savings';
import type { SavingsEntryInput, SavingsGoal } from '@shared/schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { deleteEntry, deleteGoal, fetchSavings, type SavingsDoc, saveEntry, saveGoal } from '../services/savings';

const SAVINGS_KEY = ['savings'] as const;

/** The savings goals. Refreshed while open, so a deposit the other parent makes shows up within a minute. */
export const useSavings = (enabled = true) =>
  useQuery<SavingsDoc>({
    queryKey: SAVINGS_KEY,
    queryFn: fetchSavings,
    enabled,
    staleTime: 30_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

/** True when a saving the family planned for this month is due or late: a dot on the Plan tab. */
export const savingsNeedAttention = (doc: SavingsDoc | undefined, today: string): boolean =>
  !!doc?.goals.some((g) => g.remind && !g.completedOn && savingsReminderStage(monthStatus(g, g.entries, today), today) !== null);

/** Saving goals, putting money in and taking it out. Each answers with the whole list, which replaces the cached copy. */
export const useSavingsActions = () => {
  const qc = useQueryClient();
  const accept = (doc: SavingsDoc) => qc.setQueryData(SAVINGS_KEY, doc);
  const fail = (err: Error) => {
    toast(err.message, 'error');
    qc.invalidateQueries({ queryKey: SAVINGS_KEY });
  };
  return {
    save: useMutation({ mutationFn: (goal: SavingsGoal) => saveGoal(goal), onSuccess: accept, onError: fail }),
    remove: useMutation({ mutationFn: (id: string) => deleteGoal(id), onSuccess: accept, onError: fail }),
    add: useMutation({
      mutationFn: (v: { goalId: string; entryId: string; input: SavingsEntryInput }) => saveEntry(v.goalId, v.entryId, v.input),
      onSuccess: accept,
      onError: fail,
    }),
    undo: useMutation({ mutationFn: (v: { goalId: string; entryId: string }) => deleteEntry(v.goalId, v.entryId), onSuccess: accept, onError: fail }),
  };
};
