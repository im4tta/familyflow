import type { Policy, PolicyPaymentInput, PolicyWithPayments } from '@shared/schemas';
import { request } from './api';

/** The family's insurance policies (Family Board → Plan). Every change returns the full list, as the server now has it. */
export interface PoliciesDoc {
  policies: PolicyWithPayments[];
}

const path = (id: string) => `/policies/${encodeURIComponent(id)}`;

export const fetchPolicies = () => request<PoliciesDoc>('GET', '/policies');
export const savePolicy = (policy: Policy) => request<PoliciesDoc>('PUT', path(policy.id), policy);
export const deletePolicy = (id: string) => request<PoliciesDoc>('DELETE', path(id));
export const recordPayment = (policyId: string, dueDate: string, input: PolicyPaymentInput) =>
  request<PoliciesDoc>('PUT', `${path(policyId)}/payments/${dueDate}`, input);
export const attachFile = (policyId: string, name: string, dataUrl: string) => request<PoliciesDoc>('POST', `${path(policyId)}/attachments`, { name, dataUrl });
export const detachFile = (policyId: string, attachmentId: string) =>
  request<PoliciesDoc>('DELETE', `${path(policyId)}/attachments/${encodeURIComponent(attachmentId)}`);
export const removePayment = (policyId: string, dueDate: string) => request<PoliciesDoc>('DELETE', `${path(policyId)}/payments/${dueDate}`);
