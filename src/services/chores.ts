import type { Chore, ChoreRun } from '@shared/chores';
import { request } from './api';

/** The recurring tasks, the open runs and the last weeks of finished ones, and who can be asked. Every change answers with the whole document. */
export interface ChoresDoc {
  /** Today in Phnom Penh, as the server sees it. */
  today: string;
  chores: Chore[];
  runs: ChoreRun[];
  accounts: { username: string; name: string }[];
}

export type RunAction =
  | { action: 'done' }
  | { action: 'skip' }
  | { action: 'reopen' }
  | { action: 'snooze'; minutes?: number }
  | { action: 'reassign'; to: string };

const chore = (id: string) => `/chores/${encodeURIComponent(id)}`;

export const fetchChores = () => request<ChoresDoc>('GET', '/chores');
export const saveChore = (c: Chore) => request<ChoresDoc>('PUT', chore(c.id), c);
export const deleteChore = (id: string) => request<ChoresDoc>('DELETE', chore(id));
export const runAction = (runId: string, body: RunAction) => request<ChoresDoc>('POST', `/chores/runs/${encodeURIComponent(runId)}`, body);
export const doChoreNow = (id: string) => request<ChoresDoc>('POST', `${chore(id)}/do`);
