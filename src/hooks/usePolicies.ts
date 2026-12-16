import { boardDay } from '@shared/board';
import { type PolicyStatus, policyStatus } from '@shared/policy';
import type { Policy, PolicyPaymentInput, PolicyWithPayments } from '@shared/schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { BOOTSTRAP_KEY, NOTIFICATIONS_KEY } from '../hooks';
import { attachFile, deletePolicy, detachFile, fetchPolicies, type PoliciesDoc, recordPayment, removePayment, savePolicy } from '../services/policies';

const POLICIES_KEY = ['policies'] as const;

/** The family's policies. Refreshed while open, so a payment the other parent records shows up within a minute. */
export const usePolicies = (enabled = true) =>
  useQuery<PoliciesDoc>({
    queryKey: POLICIES_KEY,
    queryFn: fetchPolicies,
    enabled,
    staleTime: 30_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  });

export interface PolicyView {
  policy: PolicyWithPayments;
  status: PolicyStatus;
}

/** Each policy with where it stands today (the family's Phnom Penh day, like the reminders). */
export const policyViews = (policies: PolicyWithPayments[] | undefined, today = boardDay(new Date().toISOString())): PolicyView[] =>
  (policies ?? []).map((policy) => ({ policy, status: policyStatus(policy, policy.payments, today) }));

/** How soon a premium needs attention: the reminders begin 30 days before it is due. */
const NEEDS_ATTENTION_DAYS = 30;
const needsAttention = (v: PolicyView): boolean => v.status.focusDays !== null && v.status.focusDays <= NEEDS_ATTENTION_DAYS;

/** Overdue, or due within a week: worth a badge on the Plan tab. */
export const isUrgent = (v: PolicyView): boolean => v.status.focusDays !== null && v.status.focusDays <= 7;

/** Policies that are due soon or late, most urgent first, for the banners. */
export const usePolicyAlerts = (enabled = true): PolicyView[] => {
  const { data } = usePolicies(enabled);
  return policyViews(data?.policies)
    .filter((v) => v.policy.remind && needsAttention(v))
    .sort((a, b) => (a.status.focusDays ?? 0) - (b.status.focusDays ?? 0));
};

/** Saving, deleting and recording payments. Each one answers with the whole list, which replaces the cached copy. */
export const usePolicyActions = () => {
  const qc = useQueryClient();
  const accept = (doc: PoliciesDoc) => qc.setQueryData(POLICIES_KEY, doc);
  const fail = (err: Error) => {
    toast(err.message, 'error');
    qc.invalidateQueries({ queryKey: POLICIES_KEY });
  };
  return {
    save: useMutation({ mutationFn: (policy: Policy) => savePolicy(policy), onSuccess: accept, onError: fail }),
    remove: useMutation({ mutationFn: (id: string) => deletePolicy(id), onSuccess: accept, onError: fail }),
    pay: useMutation({
      mutationFn: (v: { policyId: string; dueDate: string; input: PolicyPaymentInput }) => recordPayment(v.policyId, v.dueDate, v.input),
      onSuccess: (doc, v) => {
        accept(doc);
        // The expense it added shows in Finance, and the other parent's alert in the inbox.
        if (v.input.alsoExpense) qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
        qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      },
      onError: fail,
    }),
    attach: useMutation({
      mutationFn: (v: { policyId: string; name: string; dataUrl: string }) => attachFile(v.policyId, v.name, v.dataUrl),
      onSuccess: accept,
      onError: fail,
    }),
    detach: useMutation({
      mutationFn: (v: { policyId: string; attachmentId: string }) => detachFile(v.policyId, v.attachmentId),
      onSuccess: accept,
      onError: fail,
    }),
    undo: useMutation({
      mutationFn: (v: { policyId: string; dueDate: string }) => removePayment(v.policyId, v.dueDate),
      onSuccess: (doc) => {
        accept(doc);
        qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
      },
      onError: fail,
    }),
  };
};
