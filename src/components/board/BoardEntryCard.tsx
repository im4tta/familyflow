import type { Caregiver, TranslateFn } from '@shared/types';
import { ChevronLeft, ChevronRight, Coins, Flame, Trophy } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useBoardSummary } from '../../hooks/useBoard';
import { Avatar } from '../shell/Avatar';
import { AREA_TONE, Card } from '../UI';
import { boardChildren } from './parts';

/**
 * Home's way into the Family Board: a compact card with each child's points and streak, and a hint that swiping left
 * opens the board too.
 */
export const BoardEntryCard: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onOpen: () => void }> = ({ caregivers, t, onOpen }) => {
  const kids = useMemo(() => boardChildren(caregivers), [caregivers]);
  const { data: board } = useBoardSummary(kids.length > 0);
  const pending = board?.pending ?? 0;
  const goalPct = board ? Math.min(100, Math.round((board.goal.currentPoints / board.goal.targetPoints) * 100)) : 0;

  return (
    <Card tone={AREA_TONE.family} onClick={onOpen}>
      <div className="flex items-center gap-3">
        <span className="pop-sm inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-raised text-ink dark:text-white">
          <Trophy size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-headline text-ink dark:text-white">{t('board')}</p>
          <p className="text-footnote text-ink/70 dark:text-slate-300 truncate">
            {pending ? t('boardPendingBanner').replace('{n}', String(pending)) : board ? t('boardGoalPct').replace('{n}', String(goalPct)) : t('boardTagline')}
          </p>
        </div>
        <ChevronRight size={20} className="shrink-0 text-ink/60 dark:text-slate-400" aria-hidden="true" />
      </div>
      {kids.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {kids.slice(0, 4).map((k) => {
            const stats = board ? (board.children[k.id] ?? { points: 0, streak: 0 }) : null;
            const streak = stats?.streak ?? 0;
            return (
              <span
                key={k.id}
                className="inline-flex items-center gap-2 h-9 pl-1 pr-3 rounded-full bg-raised/80 dark:bg-white/10 text-footnote font-semibold text-ink dark:text-white"
              >
                <Avatar name={k.name} src={k.photoUrl} size={28} />
                {k.short}
                <span className="inline-flex items-center gap-0.5 tabular-nums">
                  <Coins size={13} className="text-amber-500" aria-hidden="true" />
                  {stats?.points ?? '–'}
                </span>
                {streak > 0 && (
                  <span className="inline-flex items-center gap-0.5 tabular-nums">
                    <Flame size={13} className="text-rose-500" aria-hidden="true" />
                    {streak}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
      <span className="md:hidden mt-3 flex items-center gap-1 text-caption font-medium text-ink/70 dark:text-slate-400" aria-hidden="true">
        <ChevronLeft size={14} className="board-swipe-hint" />
        {t('boardSwipeHint')}
      </span>
    </Card>
  );
};
