import type { TranslateFn } from '@shared/types';
import { BookOpen, Gift, Medal, Settings2, ShieldCheck, Trophy } from 'lucide-react';
import type React from 'react';
import { useBoard } from '../../hooks/useBoard';
import { isUrgent, policyViews, usePolicies } from '../../hooks/usePolicies';
import { savingsNeedAttention, useSavings } from '../../hooks/useSavings';
import { DROP } from '../shell/BottomNav';
import { BellButton } from '../shell/ShellContext';
import type { BoardTab } from './boardTabs';

/** The sections on the bar (Manage is the gear in the header). */
type NavTab = Exclude<BoardTab, 'manage' | 'kid'>;
type SideTab = Exclude<NavTab, 'home'>;

interface Props {
  active: BoardTab;
  hidden: boolean;
  t: TranslateFn;
  /** The family's calendar day, for what is due. */
  today: string;
  onSelect: (tab: BoardTab) => void;
}

// Left to right. Today is the raised button in the middle, like Home in the main bar; Manage is the gear in the header.
const LEFT: SideTab[] = ['store', 'ledger'];
const RIGHT: SideTab[] = ['plan', 'learn'];

const ICONS: Record<SideTab, React.ReactNode> = {
  store: <Gift size={22} strokeWidth={2} aria-hidden="true" />,
  ledger: <Medal size={22} strokeWidth={2} aria-hidden="true" />,
  plan: <ShieldCheck size={22} strokeWidth={2} aria-hidden="true" />,
  learn: <BookOpen size={22} strokeWidth={2} aria-hidden="true" />,
};

/**
 * The Family Board's own tab bar, replacing the app's while the family board is open. The same docked bar with the raised
 * middle button, but with the board's sections and a label under each icon. Leaving the board is the "‹ FamilyFlow"
 * button at the top.
 */
export const BoardNav: React.FC<Props> = ({ active, hidden, t, today, onSelect }) => {
  const labels: Record<NavTab, string> = {
    home: t('boardTabHome'),
    store: t('boardTabStore'),
    ledger: t('boardTabLedger'),
    plan: t('boardTabPlan'),
    learn: t('boardTabLearn'),
  };

  // Rewards waiting for a parent's approval show as a count; a premium that is late or due within a week as a dot.
  const { data: board } = useBoard();
  const { data: policies } = usePolicies();
  const { data: savings } = useSavings();
  const badges: Partial<Record<BoardTab, number | 'dot'>> = {
    store: board?.state.redemptions.filter((r) => r.status === 'pending').length,
    home: board?.state.claims?.filter((c) => c.status === 'pending').length,
    plan: policyViews(policies?.policies).some(isUrgent) || savingsNeedAttention(savings, today) ? 'dot' : undefined,
  };

  const badge = (tab: BoardTab) => {
    const b = badges[tab];
    if (!b) return null;
    return b === 'dot' ? (
      <span className="absolute top-0 right-1.5 size-2.5" aria-hidden="true">
        <span className="absolute inset-0 rounded-full bg-rose-500 opacity-70 animate-ping" />
        <span className="absolute inset-0 rounded-full bg-rose-500 ring-2 ring-raised" />
      </span>
    ) : (
      <span className="absolute -top-0.5 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] leading-[18px] font-bold text-center ring-2 ring-raised">
        {b}
      </span>
    );
  };

  const cell = (tab: SideTab) => {
    const isActive = active === tab;
    return (
      <li key={tab} className="flex-1 flex justify-center">
        <button
          type="button"
          onClick={() => onSelect(tab)}
          aria-current={isActive ? 'page' : undefined}
          className={`relative w-[68px] pt-1 pb-0.5 flex flex-col items-center gap-0.5 rounded-2xl transition active:scale-90 ${
            isActive ? 'text-ink dark:text-white' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <span
            className={`relative h-8 w-12 rounded-full flex items-center justify-center transition ${isActive ? 'nav-pop pop-sm bg-fill text-on-fill' : 'border-[1.5px] border-transparent'}`}
          >
            {ICONS[tab]}
            {badge(tab)}
          </span>
          <span className={`max-w-full truncate text-[11px] leading-[14px] ${isActive ? 'font-bold' : 'font-medium'}`}>{labels[tab]}</span>
        </button>
      </li>
    );
  };

  return (
    <nav
      aria-label={t('board')}
      className={`md:hidden fixed inset-x-0 bottom-0 z-[70] transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${hidden ? 'translate-y-[130%]' : ''}`}
    >
      <ul className="nav-bleed relative flex items-center px-2 pt-1.5 pb-[calc(env(safe-area-inset-bottom,0px)+4px)] bg-raised rounded-t-[28px] shadow-[0_-10px_30px_rgba(17,17,19,0.08)] dark:shadow-[0_-10px_30px_rgba(0,0,0,0.5)] border-t border-ink/5 dark:border-white/[0.06]">
        {LEFT.map(cell)}
        <li className="flex-1 flex justify-center">
          <button
            type="button"
            onClick={() => onSelect('home')}
            aria-label={labels.home}
            aria-current={active === 'home' ? 'page' : undefined}
            className="relative -mt-9 w-[72px] h-[84px] text-fill transition active:scale-95 drop-shadow-[0_8px_14px_rgba(17,17,19,0.22)]"
          >
            <svg viewBox="0 0 72 84" className="absolute inset-0 w-full h-full" aria-hidden="true">
              <path d={DROP} fill="currentColor" />
            </svg>
            <span className="absolute inset-x-0 top-[34px] flex flex-col items-center gap-0.5 text-on-fill">
              <Trophy
                size={22}
                strokeWidth={2.2}
                fill={active === 'home' ? 'currentColor' : 'none'}
                aria-hidden="true"
                className={active === 'home' ? 'nav-pop' : ''}
              />
              <span className="max-w-[60px] truncate text-[11px] leading-[14px] font-bold">{labels.home}</span>
            </span>
            {badge('home')}
          </button>
        </li>
        {RIGHT.map(cell)}
      </ul>
    </nav>
  );
};

/** The board's header buttons on a phone: Manage (jobs, rewards and goal live there), then the notifications bell. */
export const BoardHeaderActions: React.FC<{ active: boolean; label: string; onManage: () => void }> = ({ active, label, onManage }) => (
  <div className="flex items-center gap-2">
    <button
      type="button"
      onClick={onManage}
      aria-label={label}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={`pop inline-flex size-9 shrink-0 items-center justify-center rounded-full transition ${
        active ? 'bg-fill text-on-fill' : 'bg-raised text-ink dark:text-white'
      } [&_svg]:size-[18px]`}
    >
      <Settings2 strokeWidth={2.2} />
    </button>
    <BellButton compact />
  </div>
);
