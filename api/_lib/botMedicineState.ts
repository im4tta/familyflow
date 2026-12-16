import { randomUUID } from 'node:crypto';
import type { PrescriptionDraft } from '../../shared/medicineParse.js';
import type { Chat } from './botCommon.js';
import { clearState, loadState, saveState } from './botFlows.js';

/**
 * What a medicine screen is waiting for: a typed answer (a time, an amount, a prescription) or a tap on one of its choices. It is kept
 * in the chat's one `telegram_state` row for half an hour. Every question has a token that its buttons carry ("m:k:<token>:<choice>"),
 * so a tap on an older question is told apart from the one being asked now.
 */

export type MedStep =
  | 'paste' // adding a prescription: waiting for the text or photo
  | 'who' // adding a prescription: whom it is for
  | 'fill' // adding a prescription: a dose the prescription does not say
  | 'review' // adding a prescription: checked, waiting for "Save the plan"
  | 'dose-time'
  | 'dose-amount'
  | 'dose-note'
  | 'earlier-when'
  | 'earlier-amount'
  | 'earlier-confirm'
  | 'drug-dose'
  | 'drug-times'
  | 'drug-days'
  | 'drug-gap'
  | 'illness'
  | 'gap-a'
  | 'gap-b'
  | 'gap-hours';

export interface MedState {
  step: MedStep;
  /** The question being asked: its buttons carry this. */
  ask: string;
  /** A plan, a medicine on it (its place in the list), a written-down dose. */
  course?: string;
  idx?: number;
  dose?: string;
  /** Choices shown as buttons; a tap sends the choice's place in this list. */
  options?: { label: string; value: string }[];
  /** A dose given earlier: when, and how much. */
  at?: string;
  amount?: string | null;
  /** Two medicines of a plan (ids) while a gap between them is being set; or the gap being changed (its place). */
  a?: string;
  b?: string;
  gap?: number;
  /** A prescription being added. */
  draft?: PrescriptionDraft;
  memberId?: string | null;
  /** The drug (its place in the draft) whose dose is being asked for. */
  fill?: number;
}

/** Starts (or replaces) the question this chat is answering; returns what to show of it. */
export const askMed = async (chat: Chat, state: Omit<MedState, 'ask'>): Promise<MedState> => {
  const med: MedState = { ...state, ask: randomUUID().slice(0, 6) };
  await saveState(chat.db, chat.chatId, { flow: 'medicine', step: med.step, data: { med } });
  return med;
};

/** Keeps the question's token while its data changes (a typed answer moved it to the next step). */
export const moveMed = async (chat: Chat, med: MedState, step: MedStep, patch: Partial<MedState> = {}): Promise<MedState> => {
  const next: MedState = { ...med, ...patch, step };
  await saveState(chat.db, chat.chatId, { flow: 'medicine', step, data: { med: next } });
  return next;
};

/** The medicine question this chat is in the middle of, if any. */
export const currentMed = async (chat: Pick<Chat, 'db' | 'chatId'>): Promise<MedState | null> => {
  const state = await loadState(chat.db, chat.chatId);
  return state?.flow === 'medicine' && state.data.med ? (state.data.med as MedState) : null;
};

export const forgetMed = (chat: Pick<Chat, 'db' | 'chatId'>) => clearState(chat.db, chat.chatId);
