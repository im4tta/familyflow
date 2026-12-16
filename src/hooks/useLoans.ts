import type { Loan, LoanPayment } from '@shared/loans';
import { useMutation, useQuery } from '@tanstack/react-query';
import { deleteLoan, deletePayment, fetchLoans, type LoansDoc, saveLoan, savePayment } from '../services/loans';
import { useOptimisticDoc } from './useOptimisticDoc';

const KEY = ['loans'] as const;
const EMPTY: LoansDoc = { loans: [], payments: [] };

/** The loans and their payments. Refreshed while open, so what the other parent records shows up within a minute. */
export const useLoans = (enabled = true) =>
  useQuery<LoansDoc>({
    queryKey: KEY,
    queryFn: fetchLoans,
    enabled,
    staleTime: 30_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

const upsertBy = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

/** Save and delete loans, record and take back payments. A change shows at once and is put back with a message if the server refuses it. */
export const useLoanActions = () => {
  const { optimistic, accept, rollback } = useOptimisticDoc<LoansDoc>(KEY, EMPTY);
  return {
    save: useMutation({
      mutationFn: (loan: Loan) => saveLoan(loan),
      onMutate: (loan) => optimistic((doc) => ({ ...doc, loans: upsertBy(doc.loans, loan) })),
      onSuccess: accept,
      onError: rollback,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteLoan(id),
      onMutate: (id) => optimistic((doc) => ({ loans: doc.loans.filter((l) => l.id !== id), payments: doc.payments.filter((p) => p.loanId !== id) })),
      onSuccess: accept,
      onError: rollback,
    }),
    pay: useMutation({
      mutationFn: (p: LoanPayment) => savePayment(p),
      onMutate: (p) => optimistic((doc) => ({ ...doc, payments: upsertBy(doc.payments, p) })),
      onSuccess: accept,
      onError: rollback,
    }),
    unpay: useMutation({
      mutationFn: (v: { loanId: string; id: string }) => deletePayment(v.loanId, v.id),
      onMutate: (v) => optimistic((doc) => ({ ...doc, payments: doc.payments.filter((p) => p.id !== v.id) })),
      onSuccess: accept,
      onError: rollback,
    }),
  };
};
