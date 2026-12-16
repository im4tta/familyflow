import { type AttentionItem, attention } from '@shared/attention';
import { childName } from '@shared/children';
import { todayISO } from '@shared/dates';
import type { Caregiver } from '@shared/types';
import { useMemo } from 'react';
import { useLoans } from './useLoans';
import { useRecords } from './useRecords';

/** What needs the family's attention today: school, loans, documents and goals in one list (see shared/attention.ts). */
export const useAttention = (caregivers: readonly Caregiver[], enabled = true) => {
  const records = useRecords(['assignment', 'schoolEvent', 'document', 'goal'], undefined, enabled);
  const loans = useLoans(enabled);
  const items = useMemo<AttentionItem[]>(() => {
    const names = new Map(caregivers.map((c) => [c.id, childName(c)]));
    return attention(
      {
        loans: loans.data?.loans,
        payments: loans.data?.payments,
        assignments: records.data?.assignment,
        events: records.data?.schoolEvent,
        documents: records.data?.document,
        goals: records.data?.goal,
        names,
      },
      todayISO(),
    );
  }, [caregivers, records.data, loans.data]);
  return { items, loading: enabled && (records.isPending || loans.isPending) };
};
