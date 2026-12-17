import type { BoardAction, BoardState } from '@shared/board';
import { boardDay } from '@shared/board';
import { type Caregiver, Category, type TranslateFn, type User } from '@shared/types';
import { BookOpen, Gift, LayoutDashboard, Medal, Settings2, ShieldCheck, Users } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBoard, useBoardAction } from '../../hooks/useBoard';
import { useLiveBoard } from '../../hooks/useLiveBoard';
import { isUrgent, policyViews, usePolicies } from '../../hooks/usePolicies';
import { navigate, useRoute } from '../../router';
import { BoardHome } from '../board/BoardHome';
import { BoardKid } from '../board/BoardKid';
import { BoardLearn } from '../board/BoardLearn';
import { BoardLedger } from '../board/BoardLedger';
import { BoardManage } from '../board/BoardManage';
import { BoardPlan } from '../board/BoardPlan';
import { BoardStore } from '../board/BoardStore';
import { type BoardTab, boardTabFrom, boardTabUrl } from '../board/boardTabs';
import { type BoardChild, boardChildren, type Lang } from '../board/parts';
import { Button, ConfettiBurst, EmptyState, PageHero } from '../UI';

/** What every tab of the board gets. */
export interface BoardTabProps {
  board: BoardState;
  kids: BoardChild[];
  childId: string;
  onChildChange: (id: string) => void;
  t: TranslateFn;
  lang: Lang;
  /** The parent using the app (shown on what they log). */
  by: string;
  /** Everyone with a sign-in (to choose who pays a premium). */
  accounts: { username: string; name: string }[];
  today: string;
  act: (action: BoardAction) => void;
  onTab: (tab: BoardTab) => void;
}

interface Props {
  caregivers: Caregiver[];
  user: User;
  t: TranslateFn;
  lang: Lang;
  accounts: { username: string; name: string }[];
  onNavigate: (category: Category) => void;
}

/**
 * Family Board, an app inside the app: parents are the family's "board", children earn points for duties, learning goals
 * and good deeds, save towards rewards a parent approves, and grow streaks and badges, with Buddhist-aligned parenting
 * lessons, and the Plan tracks the insurance that pays into their future. On a phone it has its own tab bar (BoardNav,
 * drawn by App); on a computer the sections are the strip at the top.
 */
export const BoardView: React.FC<Props> = ({ caregivers, user, t, lang, accounts, onNavigate }) => {
  const query = useBoard();
  useLiveBoard();
  const { data: policies } = usePolicies();
  const action = useBoardAction(t, user.name);
  const kids = useMemo(() => boardChildren(caregivers), [caregivers]);
  const { route } = useRoute();
  const tab = boardTabFrom(route.params);
  const [childId, setChildId] = useState(kids[0]?.id ?? '');
  const [celebrate, setCelebrate] = useState(false);

  useEffect(() => {
    if (!kids.some((k) => k.id === childId)) setChildId(kids[0]?.id ?? '');
  }, [kids, childId]);

  // Switching section replaces the address, so Back leaves Family Board instead of walking back through its sections.
  const changeTab = (next: BoardTab) => {
    navigate(boardTabUrl(next), { replace: true });
    window.scrollTo({ top: 0 });
  };

  // Confetti when the family goal is reached.
  const board = query.data?.state;
  const reached = !!board && board.goal.currentPoints >= board.goal.targetPoints;
  const wasReached = useRef<boolean | null>(null);
  useEffect(() => {
    if (!board) return;
    if (wasReached.current === false && reached) {
      setCelebrate(true);
      const timer = setTimeout(() => setCelebrate(false), 2000);
      wasReached.current = reached;
      return () => clearTimeout(timer);
    }
    wasReached.current = reached;
  }, [board, reached]);

  const header = <PageHero title={t('board')} subtitle={t('boardSubtitle')} />;

  if (!kids.length) {
    return (
      <div className="space-y-4">
        {header}
        <div className="glass-panel rounded-3xl">
          <EmptyState
            icon={<Users />}
            title={t('boardNoChildren')}
            message={t('boardNoChildrenMsg')}
            action={<Button onClick={() => onNavigate(Category.Caregivers)}>{t('boardAddChild')}</Button>}
          />
        </div>
      </div>
    );
  }

  if (!board) {
    return (
      <div className="space-y-4">
        {header}
        {query.isError ? (
          <div className="glass-panel rounded-3xl">
            <EmptyState title={t('serverError')} message={query.error.message} action={<Button onClick={() => query.refetch()}>{t('retry')}</Button>} />
          </div>
        ) : (
          <div className="space-y-3" role="status" aria-label={t('loading')}>
            <div className="h-44 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
            <div className="h-40 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
          </div>
        )}
      </div>
    );
  }

  const props: BoardTabProps = {
    board,
    kids,
    childId: childId || kids[0].id,
    onChildChange: setChildId,
    t,
    lang,
    by: user.name,
    accounts,
    today: boardDay(new Date().toISOString()),
    act: (a) => action.mutate(a),
    onTab: changeTab,
  };
  // Kid mode is the whole screen: no header, no tabs.
  if (tab === 'kid') return <BoardKid {...props} />;
  const pending = board.redemptions.filter((r) => r.status === 'pending').length;
  const urgent = policyViews(policies?.policies).some(isUrgent);

  return (
    <div className="space-y-4">
      {header}
      <BoardTabs
        value={tab}
        onChange={changeTab}
        tabs={[
          { value: 'home', label: t('boardTabHome'), icon: <LayoutDashboard /> },
          { value: 'store', label: t('boardTabStore'), icon: <Gift />, badge: pending },
          { value: 'ledger', label: t('boardTabLedger'), icon: <Medal /> },
          { value: 'plan', label: t('boardTabPlan'), icon: <ShieldCheck />, badge: urgent ? 1 : 0 },
          { value: 'learn', label: t('boardTabLearn'), icon: <BookOpen /> },
          { value: 'manage', label: t('boardTabManage'), icon: <Settings2 /> },
        ]}
      />
      <div key={tab} className="view-enter">
        {tab === 'home' && <BoardHome {...props} />}
        {tab === 'store' && <BoardStore {...props} />}
        {tab === 'ledger' && <BoardLedger {...props} />}
        {tab === 'plan' && <BoardPlan {...props} />}
        {tab === 'learn' && <BoardLearn {...props} />}
        {tab === 'manage' && <BoardManage {...props} />}
      </div>
      <ConfettiBurst show={celebrate} />
    </div>
  );
};

/** The sections as a strip at the top, on computers. Phones have the bottom bar instead. */
const BoardTabs: React.FC<{
  value: BoardTab;
  onChange: (tab: BoardTab) => void;
  tabs: { value: BoardTab; label: string; icon: React.ReactNode; badge?: number }[];
}> = ({ value, onChange, tabs }) => (
  <div role="tablist" className="hidden md:grid grid-cols-6 gap-1 p-1 rounded-[22px] bg-white dark:bg-white/[0.06] ring-1 ring-ink/5 dark:ring-white/5">
    {tabs.map((tab) => {
      const active = tab.value === value;
      return (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(tab.value)}
          className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[54px] px-0.5 rounded-[18px] text-caption font-semibold transition active:scale-95 [&_svg]:size-5 ${
            active ? 'pop-sm bg-fill text-on-fill' : 'border-[1.5px] border-transparent text-slate-600 dark:text-slate-300'
          }`}
        >
          {tab.icon}
          <span className="max-w-full truncate">{tab.label}</span>
          {!!tab.badge && (
            <span className="absolute top-1 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] leading-[18px] font-bold text-center">
              {tab.badge}
            </span>
          )}
        </button>
      );
    })}
  </div>
);
