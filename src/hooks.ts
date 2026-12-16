import type { Caregiver, Expense, Milestone } from '@shared/types';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from './components/Toast';
import { BOARD_KEY } from './hooks/useBoard';
import {
  ApiError,
  type AppNotification,
  type Bootstrap,
  deleteCaregiver,
  deleteExpense,
  type FamilyData,
  fetchBootstrap,
  fetchNotifications,
  saveCaregiver,
  saveExpense,
  saveMilestone,
} from './services/api';
import { signInFromTelegram } from './services/tma';

export const BOOTSTRAP_KEY = ['bootstrap'] as const;
export const NOTIFICATIONS_KEY = ['notifications'] as const;

const dontRetryAuth = (count: number, err: unknown) => !(err instanceof ApiError && (err.status === 401 || err.status === 403)) && count < 2;

/** One request loads everything the app shows; every screen reads from this cache. */
export const useBootstrap = () =>
  useQuery<Bootstrap>({
    queryKey: BOOTSTRAP_KEY,
    // Inside Telegram the launch data signs the person in first (once per page load); anywhere else this resolves at once.
    queryFn: async () => {
      await signInFromTelegram();
      return fetchBootstrap();
    },
    staleTime: 30_000,
    retry: dontRetryAuth,
  });

export const useNotifications = (enabled: boolean) =>
  useQuery<AppNotification[]>({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: fetchNotifications,
    enabled,
    staleTime: 15_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

/** Refresh everything (after a save, or when a push arrives while the app is open). */
export const refreshAll = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY }),
    qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
    qc.invalidateQueries({ queryKey: BOARD_KEY }),
  ]);

const patchData = <K extends keyof FamilyData>(qc: QueryClient, key: K, fn: (rows: FamilyData[K]) => FamilyData[K]) =>
  qc.setQueryData<Bootstrap>(BOOTSTRAP_KEY, (old) => (old ? { ...old, data: { ...old.data, [key]: fn(old.data[key]) } } : old));

const upsertRow = <T extends { id: string }>(rows: T[], row: T): T[] =>
  rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [row, ...rows];

/** Optimistic writes: the screen updates instantly, the server confirms, and a failure rolls back with a message. */
const useOptimistic = <K extends keyof FamilyData, V extends { id: string }>(
  key: K,
  write: (v: V) => Promise<unknown>,
  apply: (rows: FamilyData[K], v: V) => FamilyData[K],
) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: write,
    onMutate: async (value: V) => {
      await qc.cancelQueries({ queryKey: BOOTSTRAP_KEY });
      const previous = qc.getQueryData<Bootstrap>(BOOTSTRAP_KEY);
      patchData(qc, key, (rows) => apply(rows, value));
      return { previous };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(BOOTSTRAP_KEY, ctx.previous);
      toast(err instanceof ApiError && err.issues?.[0] ? `${err.issues[0].path}: ${err.issues[0].message}` : err.message, 'error');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY }),
  });
};

export const useSaveExpense = () => useOptimistic<'expenses', Expense>('expenses', saveExpense, (rows, v) => upsertRow(rows, v));
export const useSaveCaregiver = () => useOptimistic<'caregivers', Caregiver>('caregivers', saveCaregiver, (rows, v) => upsertRow(rows, v));
export const useSaveMilestone = () => useOptimistic<'milestones', Milestone>('milestones', saveMilestone, (rows, v) => upsertRow(rows, v));

const useOptimisticDelete = <K extends 'expenses' | 'caregivers'>(key: K, remove: (id: string) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: remove,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: BOOTSTRAP_KEY });
      const previous = qc.getQueryData<Bootstrap>(BOOTSTRAP_KEY);
      patchData(qc, key, (rows) => (rows as { id: string }[]).filter((r) => r.id !== id) as FamilyData[K]);
      return { previous };
    },
    onError: (err, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(BOOTSTRAP_KEY, ctx.previous);
      toast(err.message, 'error');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY }),
  });
};

export const useDeleteExpense = () => useOptimisticDelete('expenses', deleteExpense);
export const useDeleteCaregiver = () => useOptimisticDelete('caregivers', deleteCaregiver);
