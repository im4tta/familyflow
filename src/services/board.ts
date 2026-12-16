import type { BoardAction, BoardState, BoardSummary } from '@shared/board';
import { request } from './api';

/** The family board as the API returns it. */
export interface BoardDoc {
  state: BoardState;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const fetchBoard = () => request<BoardDoc>('GET', '/board');
/** Only what Home's card needs; the full board is fetched when the Board screen opens. */
export const fetchBoardSummary = () => request<BoardSummary>('GET', '/board/summary');
/** One change, applied by the server to the latest board (so both parents' changes are kept). */
export const sendBoardAction = (action: BoardAction) => request<BoardDoc>('POST', '/board/actions', action);
/** Replaces the whole board (used to start over). */
export const replaceBoard = (state: BoardState) => request<BoardDoc>('PUT', '/board', state);
