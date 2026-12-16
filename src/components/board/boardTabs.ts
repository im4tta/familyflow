import { Category } from '@shared/types';
import { PATHS } from '../../router';

/** The Family Board's sections. The current one lives in the address (/board?tab=plan), so Back leaves the app instead of stepping through tabs, and a notification can open a section directly. */
export type BoardTab = 'home' | 'store' | 'ledger' | 'plan' | 'learn' | 'manage' | 'kid';

const BOARD_TABS: BoardTab[] = ['home', 'store', 'ledger', 'plan', 'learn', 'manage', 'kid'];

export const boardTabFrom = (params: URLSearchParams): BoardTab => {
  const v = params.get('tab');
  return BOARD_TABS.find((t) => t === v) ?? 'home';
};

export const boardTabUrl = (tab: BoardTab): string => (tab === 'home' ? PATHS[Category.Board] : `${PATHS[Category.Board]}?tab=${tab}`);
