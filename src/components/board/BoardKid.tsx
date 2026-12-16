import { availablePoints, type BoardJob, childStats, jobsForPhase, levelOf, pendingPoints, rewardsForPhase, streakOf, todaySummary } from '@shared/board';
import { Check, Clock, Coins, Flame, Lock } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, IconTile, ProgressBar } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { AFFIRMATIONS } from './content';
import { buzz, CountUp, usePointsFloat } from './motion';
import { CATEGORY_META, ChildPicker, newId, PointsPill, pickText, REWARD_ICONS, REWARD_TONE } from './parts';

const HOLD_MS = 1100;
const RING = 2 * Math.PI * 20;

/** A lock the child cannot tap through: it has to be held down for a second, so only a grown-up leaves. */
const HoldToLeave: React.FC<{ label: string; onLeave: () => void }> = ({ label, onLeave }) => {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => {
    window.clearTimeout(timer.current);
    setHolding(false);
  };
  const start = () => {
    setHolding(true);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      onLeave();
    }, HOLD_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start();
      }}
      onKeyUp={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="relative size-12 shrink-0 rounded-full pop-sm bg-raised text-ink dark:text-white flex items-center justify-center select-none touch-none"
    >
      <svg viewBox="0 0 48 48" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={RING}
          strokeDashoffset={holding ? 0 : RING}
          style={{ transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : 'none' }}
        />
      </svg>
      <Lock size={18} aria-hidden="true" />
    </button>
  );
};

type TileState = 'open' | 'waiting' | 'done';

/**
 * Kid mode: a screen for the child to use, with big colourful tiles. Tapping one says "I did it" and waits for a parent
 * to approve it (that is when the points arrive). Holding the lock brings the grown-up screen back.
 */
export const BoardKid: React.FC<BoardTabProps> = ({ board, kids, childId, onChildChange, t, lang, today, act, onTab }) => {
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const stats = childStats(board, kid.id);
  const level = levelOf(stats.earned);
  const streak = streakOf(board.activity, kid.id, today);
  const todays = todaySummary(board, kid.id, today);
  const available = availablePoints(board, kid.id);
  const pts = t('boardPts');
  const { float, node: floaters } = usePointsFloat();
  const affirmation = AFFIRMATIONS[(Number(today.replaceAll('-', '')) + kid.id.length) % AFFIRMATIONS.length];

  const jobs = jobsForPhase(board.jobs, kid.phase).filter((j) => j.category !== 'merit');
  const waiting = new Set((board.claims ?? []).filter((c) => c.status === 'pending' && c.childId === kid.id).map((c) => c.jobId));
  const stateOf = (job: BoardJob): TileState => (todays.jobCounts.has(job.id) ? 'done' : waiting.has(job.id) ? 'waiting' : 'open');

  const claim = (job: BoardJob, el: Element) => {
    act({ type: 'claimJob', id: newId('c'), childId: kid.id, jobId: job.id });
    float(el, `+${job.points}`);
    buzz();
  };

  const rewards = rewardsForPhase(board.rewards, kid.phase)
    .slice()
    .sort((a, b) => a.pointsRequired - b.pointsRequired)
    .slice(0, 4);
  const asked = new Set(board.redemptions.filter((r) => r.status === 'pending' && r.childId === kid.id).map((r) => r.rewardId));

  return (
    <div className="-mx-4 -my-3 min-h-[100dvh] px-4 py-4 bg-tint-lavender dark:bg-tint-lavender-dark md:-my-6">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">{kids.length > 1 && <ChildPicker kids={kids} value={kid.id} onChange={onChildChange} />}</div>
          <HoldToLeave label={t('kidHoldToLeave')} onLeave={() => onTab('home')} />
        </div>

        <section className="hero-card sheen relative overflow-hidden rounded-3xl p-5 text-center">
          <div aria-hidden="true" className="absolute -left-10 -bottom-12 size-44 rounded-full bg-white/15" />
          <Avatar name={kid.name} src={kid.photoUrl} size={96} className="relative mx-auto ring-4 ring-white/70" />
          <h1 className="relative mt-3 text-large-title">{kid.short}</h1>
          <p className="relative text-body font-semibold opacity-90">
            {t('boardLevel')
              .replace('{n}', String(level.level))
              .replace('{name}', pickText(lang, level.nameKh, level.nameEn))}
          </p>
          <div className="relative mx-auto mt-3 max-w-[260px]">
            <ProgressBar grow value={level.pct} tone="amber" label={t('boardLevelProgress')} />
          </div>
          <div className="relative mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-white/30 px-3 py-3">
              <Coins className="mx-auto text-amber-500" size={26} aria-hidden="true" />
              <p className="mt-1 text-large-title tabular-nums leading-none">
                <CountUp value={stats.points} />
              </p>
              <p className="mt-1 text-footnote font-semibold opacity-80">{pts}</p>
            </div>
            <div className="rounded-2xl bg-white/30 px-3 py-3">
              <Flame className={`mx-auto ${streak ? 'flame text-rose-500 fill-rose-500/20' : 'text-slate-500'}`} size={26} aria-hidden="true" />
              <p className="mt-1 text-large-title tabular-nums leading-none">
                <CountUp value={streak} ms={600} />
              </p>
              <p className="mt-1 text-footnote font-semibold opacity-80">{t('kidDays')}</p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="px-1 mb-2 text-title text-ink dark:text-white">{t('kidMyJobs')}</h2>
          <div className="stagger grid grid-cols-2 gap-3">
            {jobs.map((job) => {
              const state = stateOf(job);
              const meta = CATEGORY_META[job.category];
              return (
                <button
                  key={job.id}
                  type="button"
                  disabled={state !== 'open'}
                  onClick={(e) => claim(job, e.currentTarget)}
                  className={`relative flex min-h-[148px] flex-col justify-between gap-2 rounded-3xl p-4 text-left transition active:scale-95 ${
                    state === 'done'
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : state === 'waiting'
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-100'
                        : 'pop bg-raised text-ink dark:text-white'
                  }`}
                >
                  <span className="flex items-start justify-between">
                    <IconTile icon={meta.icon} tone={state === 'open' ? meta.tone : 'gray'} className={state === 'open' ? '' : 'bg-white/30 text-current'} />
                    {state === 'done' && <Check className="stamp" size={26} strokeWidth={3} aria-hidden="true" />}
                    {state === 'waiting' && <Clock size={22} aria-hidden="true" />}
                  </span>
                  <span className="text-[17px] font-bold leading-snug line-clamp-4">{pickText(lang, job.titleKh, job.titleEn)}</span>
                  <span className="text-footnote font-bold">
                    {state === 'done' ? t('kidDone') : state === 'waiting' ? t('kidWaiting') : `+${job.points} ${pts}`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {rewards.length > 0 && (
          <section>
            <h2 className="px-1 mb-2 text-title text-ink dark:text-white">{t('kidMyRewards')}</h2>
            <div className="space-y-3">
              {rewards.map((r) => {
                const can = available >= r.pointsRequired;
                const pending = asked.has(r.id);
                return (
                  <div key={r.id} className="pop rounded-3xl bg-raised p-4">
                    <div className="flex items-center gap-3">
                      <IconTile icon={REWARD_ICONS[r.icon]} tone={REWARD_TONE[r.category]} size="lg" />
                      <p className="min-w-0 flex-1 text-[17px] font-bold leading-snug text-ink dark:text-white line-clamp-2">
                        {pickText(lang, r.titleKh, r.titleEn)}
                      </p>
                      <PointsPill points={r.pointsRequired} unit={pts} />
                    </div>
                    {can || pending ? (
                      <Button
                        className="mt-3 w-full"
                        size="lg"
                        disabled={pending}
                        onClick={() => {
                          act({ type: 'requestReward', id: newId('r'), childId: kid.id, rewardId: r.id });
                          toast(t('boardRequested'));
                        }}
                      >
                        {pending ? t('kidWaiting') : t('kidAsFor')}
                      </Button>
                    ) : (
                      <div className="mt-3">
                        <ProgressBar grow value={(available / r.pointsRequired) * 100} label={t('boardSaving')} />
                        <p className="mt-1 text-footnote font-semibold text-slate-600 dark:text-slate-300">
                          {t('boardNeedMore').replace('{n}', String(r.pointsRequired - available))}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {pendingPoints(board, kid.id) > 0 && (
              <p className="mt-2 px-1 text-footnote text-slate-600 dark:text-slate-300">
                {t('boardHeldLong').replace('{n}', String(pendingPoints(board, kid.id)))}
              </p>
            )}
          </section>
        )}

        <p className="px-2 pb-4 text-center text-body italic text-ink/70 dark:text-slate-300">“{pickText(lang, affirmation.kh, affirmation.en)}”</p>
      </div>
      {floaters}
    </div>
  );
};
