import { applyBoardAction, type BoardAction, BoardError, type BoardState } from '@shared/board';
import type { TranslateFn } from '@shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { ApiError } from '../services/api';
import { type BoardDoc, fetchBoard, fetchBoardSummary, replaceBoard, sendBoardAction } from '../services/board';

export const BOARD_KEY = ['board'] as const;
const SUMMARY_KEY = [...BOARD_KEY, 'summary'] as const;
const ACTION_KEY = ['board-action'] as const;

/** The family board. Refreshes while open, so what the other parent logs shows up within half a minute. */
export const useBoard = (enabled = true) =>
  useQuery<BoardDoc>({
    queryKey: BOARD_KEY,
    queryFn: fetchBoard,
    enabled,
    staleTime: 15_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 30_000 : false),
  });

/** What Home's card needs (goal, pending count, each child's points and streak): a few hundred bytes. */
export const useBoardSummary = (enabled = true) =>
  useQuery({
    queryKey: SUMMARY_KEY,
    queryFn: fetchBoardSummary,
    enabled,
    staleTime: 15_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 30_000 : false),
  });

const errorKey = (err: unknown): string => {
  const code = err instanceof BoardError ? err.code : err instanceof ApiError ? err.code : undefined;
  return code && ['insufficient_points', 'not_pending', 'nothing_to_deduct', 'unknown_job', 'unknown_reward', 'unknown_claim', 'too_many'].includes(code)
    ? `boardErr_${code}`
    : '';
};

/**
 * Changes the board. The change is applied here first with the same rules the server uses, so the screen updates at
 * once; the server's copy (which also has the other parent's latest changes) replaces it when the save is done.
 */
export const useBoardAction = (t: TranslateFn, by: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ACTION_KEY,
    mutationFn: sendBoardAction,
    onMutate: async (action: BoardAction) => {
      await qc.cancelQueries({ queryKey: BOARD_KEY });
      const previous = qc.getQueryData<BoardDoc>(BOARD_KEY);
      if (previous)
        qc.setQueryData<BoardDoc>(BOARD_KEY, { ...previous, state: applyBoardAction(previous.state, action, { now: new Date().toISOString(), by }) });
      return { previous };
    },
    onSuccess: (doc) => {
      // While another change is still on its way, keep showing it; the last save to finish brings the final board.
      if (qc.isMutating({ mutationKey: ACTION_KEY }) <= 1) qc.setQueryData(BOARD_KEY, doc);
      qc.invalidateQueries({ queryKey: SUMMARY_KEY });
    },
    onError: (err, _action, ctx) => {
      if (ctx?.previous && qc.isMutating({ mutationKey: ACTION_KEY }) <= 1) qc.setQueryData(BOARD_KEY, ctx.previous);
      const key = errorKey(err);
      toast(key ? t(key) : err.message, 'error');
      qc.invalidateQueries({ queryKey: BOARD_KEY });
    },
  });
};

/** Starts the board over (whole-document save). */
export const useReplaceBoard = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (state: BoardState) => replaceBoard(state),
    onSuccess: (doc) => qc.setQueryData(BOARD_KEY, doc),
    onError: (err) => toast(err.message, 'error'),
  });
};
