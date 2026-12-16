import type { Chore } from '@shared/chores';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ChoresDoc, deleteChore, doChoreNow, fetchChores, type RunAction, runAction, saveChore } from '../services/chores';
import { useOptimisticDoc } from './useOptimisticDoc';

const KEY = ['chores'] as const;
const EMPTY: ChoresDoc = { today: '', chores: [], runs: [], accounts: [] };

/** The tasks. Refreshed every minute while the screen is open, so what the other parent ticks off shows up without a reload. */
export const useChores = (enabled = true) =>
  useQuery<ChoresDoc>({
    queryKey: KEY,
    queryFn: fetchChores,
    enabled,
    staleTime: 30_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

/** Save and delete tasks, and tick them off, skip, snooze, hand over or undo. Ticking off shows at once. */
export const useChoreActions = () => {
  const { optimistic, accept, rollback } = useOptimisticDoc<ChoresDoc>(KEY, EMPTY);
  return {
    save: useMutation({
      mutationFn: (c: Chore) => saveChore(c),
      onMutate: (c) =>
        optimistic((doc) => ({
          ...doc,
          chores: doc.chores.some((x) => x.id === c.id) ? doc.chores.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : [...doc.chores, c],
        })),
      onSuccess: accept,
      onError: rollback,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteChore(id),
      onMutate: (id) => optimistic((doc) => ({ ...doc, chores: doc.chores.filter((c) => c.id !== id), runs: doc.runs.filter((r) => r.choreId !== id) })),
      onSuccess: accept,
      onError: rollback,
    }),
    run: useMutation({
      mutationFn: (v: { runId: string; body: RunAction }) => runAction(v.runId, v.body),
      onMutate: ({ runId, body }) =>
        optimistic((doc) => ({
          ...doc,
          runs: doc.runs.map((r) =>
            r.id !== runId
              ? r
              : body.action === 'done'
                ? { ...r, status: 'done' as const }
                : body.action === 'skip'
                  ? { ...r, status: 'skipped' as const }
                  : body.action === 'reopen'
                    ? { ...r, status: 'open' as const }
                    : body.action === 'reassign'
                      ? { ...r, assignee: body.to }
                      : r,
          ),
        })),
      onSuccess: accept,
      onError: rollback,
    }),
    doNow: useMutation({ mutationFn: (id: string) => doChoreNow(id), onSuccess: accept, onError: rollback }),
  };
};
