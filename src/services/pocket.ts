import type { PocketChild } from '@shared/pocket';
import type { Money } from '@shared/sharedCosts';
import { request } from './api';

/** What the signed-in person may see: a parent every child, a child only themselves. Each change answers with the same. */
export interface PocketDoc {
  children: PocketChild[];
}

const enc = encodeURIComponent;

export const fetchPocket = () => request<PocketDoc>('GET', '/pocket');

export const savePlan = (owner: string, plan: { amount: number; currency: Money; weekday: number; active: boolean }) =>
  request<PocketDoc>('PUT', `/pocket/plan/${enc(owner)}`, plan);

export const addEntry = (entry: { owner: string; kind: 'bonus' | 'deduct'; amount: number; currency: Money; note?: string }) =>
  request<PocketDoc>('POST', '/pocket/entries', entry);

export const removeEntry = (id: string) => request<PocketDoc>('DELETE', `/pocket/entries/${enc(id)}`);

/** A child asks for themselves; a parent names the child (`owner`). */
export const askToSpend = (ask: { owner?: string; title: string; amount: number; currency: Money }) => request<PocketDoc>('POST', '/pocket/requests', ask);

export const answerRequest = (id: string, answer: { approve: boolean; reply?: string }) =>
  request<PocketDoc>('POST', `/pocket/requests/${enc(id)}/decision`, answer);
