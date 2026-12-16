import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { addEntry, answerRequest, askToSpend, fetchPocket, type PocketDoc, removeEntry, savePlan } from '../services/pocket';

const KEY = ['pocket'] as const;

/** Pocket money, refreshed while open so a request made on the child's phone shows up on the parent's within a minute. */
export const usePocket = (enabled = true) =>
  useQuery<PocketDoc>({
    queryKey: KEY,
    queryFn: fetchPocket,
    enabled,
    staleTime: 20_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

/**
 * Every change is the server's to decide (a balance never goes below zero, a request is answered once), so nothing is shown before it
 * answers; the answer is the whole document and replaces the cached copy, and a refusal is shown as a message.
 */
export const usePocketActions = () => {
  const qc = useQueryClient();
  const settle = { onSuccess: (doc: PocketDoc) => qc.setQueryData(KEY, doc), onError: (err: Error) => toast(err.message, 'error') };
  return {
    savePlan: useMutation({ mutationFn: (v: { owner: string } & Parameters<typeof savePlan>[1]) => savePlan(v.owner, v), ...settle }),
    addEntry: useMutation({ mutationFn: addEntry, ...settle }),
    removeEntry: useMutation({ mutationFn: removeEntry, ...settle }),
    ask: useMutation({ mutationFn: askToSpend, ...settle }),
    answer: useMutation({ mutationFn: (v: { id: string; approve: boolean; reply?: string }) => answerRequest(v.id, v), ...settle }),
  };
};
