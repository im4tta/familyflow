import { type Estimate, estimate, type TripPlan } from '@shared/tripPlan';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from '../components/Toast';
import { ApiError } from '../services/api';
import { fetchTripPlan, saveTripPlan, type TripPlanDoc } from '../services/tripPlan';

const KEY = ['trip-plan'] as const;

/** The Italy trip plan. Refreshed while open, so what the other parent changes shows up within a minute. */
export const useTripPlan = (enabled = true) =>
  useQuery<TripPlanDoc>({
    queryKey: KEY,
    queryFn: fetchTripPlan,
    enabled,
    staleTime: 30_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

/**
 * Saves changes to the plan, one request at a time. Every change shows at once; while a save is on its way, further changes are
 * merged into the next one (typing "1200" in a box is one save, not four). If someone saved in between, the server refuses and
 * hands back the latest plan, which replaces ours, with a note to redo the last change.
 */
export const useTripPlanSaver = (conflictMessage: string) => {
  const qc = useQueryClient();
  const state = useRef<{ busy: boolean; next: TripPlan | null }>({ busy: false, next: null });
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    (plan: TripPlan) => {
      qc.setQueryData<TripPlanDoc>(KEY, { plan, rev: qc.getQueryData<TripPlanDoc>(KEY)?.rev ?? 0 });
      state.current.next = plan;
      if (state.current.busy) return;
      state.current.busy = true;
      setSaving(true);
      void (async () => {
        try {
          while (state.current.next) {
            const sending = state.current.next;
            state.current.next = null;
            try {
              const doc = await saveTripPlan(sending, qc.getQueryData<TripPlanDoc>(KEY)?.rev ?? 0);
              // A change made while this was on its way stays on screen; it goes out next with the new revision.
              qc.setQueryData<TripPlanDoc>(KEY, { plan: state.current.next ?? doc.plan, rev: doc.rev });
            } catch (err) {
              state.current.next = null;
              if (err instanceof ApiError && err.status === 409 && err.body) {
                const latest = err.body as TripPlanDoc;
                qc.setQueryData<TripPlanDoc>(KEY, { plan: latest.plan, rev: latest.rev });
                toast(conflictMessage, 'error');
              } else {
                toast(err instanceof Error ? err.message : String(err), 'error');
                await qc.invalidateQueries({ queryKey: KEY });
              }
            }
          }
        } finally {
          state.current.busy = false;
          setSaving(false);
        }
      })();
    },
    [qc, conflictMessage],
  );
  return { save, saving };
};

/** The estimate for a plan, recalculated whenever the plan or the family profiles change. */
export const useEstimate = (plan: TripPlan | undefined, today: string, birthOf: (memberId: string) => string | undefined): Estimate | null =>
  useMemo(() => (plan ? estimate(plan, today, birthOf) : null), [plan, today, birthOf]);
