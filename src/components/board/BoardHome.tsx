import {
  BADGES,
  type BoardJob,
  badgeUnlocked,
  childStats,
  type JobCategory,
  jobsForPhase,
  levelOf,
  pendingPoints,
  streakOf,
  todaySummary,
} from '@shared/board';
import { ArrowRight, Baby, Camera, Check, Coins, Flame, Plus, Sparkles, Trophy, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useMemoryActions } from '../../hooks/useMemories';
import { useGrow } from '../../hooks/useMotion';
import { processImageUpload } from '../../services/imageUpload';
import { chime } from '../../services/sound';
import { ask } from '../Dialog';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, Card, IconTile, Modal, ProgressBar, Section, TextArea } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { AFFIRMATIONS } from './content';
import { buzz, Celebration, CountUp, useCelebrate, usePointsFloat } from './motion';
import { PolicyBanner } from './PolicyBanner';
import { CATEGORY_META, ChildPicker, GoalRing, newId, PHASE_LABEL, PointsPill, pickText, ROLE_TITLE } from './parts';

const MERIT_POINTS = [5, 10, 15, 20, 25];
const CATEGORIES: JobCategory[] = ['role', 'goal', 'merit'];

export const BoardHome: React.FC<BoardTabProps> = ({ board, kids, childId, onChildChange, t, lang, today, act, onTab }) => {
  const [detail, setDetail] = useState<BoardJob | null>(null);
  const [meritOpen, setMeritOpen] = useState(false);
  const [meritText, setMeritText] = useState('');
  const [meritPoints, setMeritPoints] = useState(10);
  const [meritPhoto, setMeritPhoto] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const memories = useMemoryActions();
  // A moment worth stopping for: a new level, or moving up to the next age stage.
  const [moment, setMoment] = useState<{ title: string; text: string } | null>(null);

  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const stats = childStats(board, kid.id);
  const streak = streakOf(board.activity, kid.id, today);
  const todays = todaySummary(board, kid.id, today);
  const held = pendingPoints(board, kid.id);
  const jobs = jobsForPhase(board.jobs, kid.phase);
  const duties = jobs.filter((j) => j.category === 'role');
  const dutiesDone = duties.filter((j) => todays.jobCounts.has(j.id)).length;
  const { goal } = board;
  const goalPct = goal.targetPoints ? (goal.currentPoints / goal.targetPoints) * 100 : 0;
  const pending = board.redemptions.filter((r) => r.status === 'pending').length;
  const pendingClaims = (board.claims ?? []).filter((c) => c.status === 'pending');
  const affirmation = AFFIRMATIONS[(Number(today.replaceAll('-', '')) + kid.id.length) % AFFIRMATIONS.length];
  const title = ROLE_TITLE[kid.phase];
  const pts = t('boardPts');
  const goalBar = useGrow(Math.min(100, goalPct));
  const { float, node: floaters } = usePointsFloat();

  // Every duty done for the day: confetti, once, when the last one is ticked (not when the screen opens that way).
  const [celebrate, fireCelebrate] = useCelebrate();
  const allDone = duties.length > 0 && dutiesDone === duties.length;
  const wasAllDone = useRef<{ kid: string; done: boolean } | null>(null);
  useEffect(() => {
    const before = wasAllDone.current;
    if (before && before.kid === kid.id && !before.done && allDone) {
      fireCelebrate();
      buzz([20, 40, 20]);
      toast(t('boardAllDone'));
    }
    wasAllDone.current = { kid: kid.id, done: allDone };
  }, [allDone, kid.id, fireCelebrate, t]);

  // Levelling up and unlocking a badge: noticed when the number changes while the screen is open, never when it just opens.
  const level = levelOf(stats.earned);
  const unlockedKey = BADGES.filter((b) => badgeUnlocked(b, stats))
    .map((b) => b.id)
    .join(',');
  const seen = useRef<{ kid: string; level: number; badges: Set<string> } | null>(null);
  useEffect(() => {
    const now = new Set(unlockedKey ? unlockedKey.split(',') : []);
    const before = seen.current;
    if (before && before.kid === kid.id) {
      if (level.level > before.level) {
        setMoment({
          title: t('boardLevelUpTitle').replace('{n}', String(level.level)),
          text: t('boardLevelUpText')
            .replace('{name}', kid.short)
            .replace('{level}', pickText(lang, level.nameKh, level.nameEn)),
        });
        fireCelebrate();
        chime('levelup');
        buzz([30, 60, 30, 60, 60]);
      }
      for (const b of BADGES)
        if (now.has(b.id) && !before.badges.has(b.id)) toast(t('boardBadgeUnlocked').replace('{name}', pickText(lang, b.titleKh, b.titleEn)));
    }
    seen.current = { kid: kid.id, level: level.level, badges: now };
  }, [level.level, level.nameKh, level.nameEn, unlockedKey, kid.id, kid.short, lang, fireCelebrate, t]);

  // Moving up an age stage (a birthday): the new jobs and rewards are announced once.
  useEffect(() => {
    try {
      const key = `ff_phase_${kid.id}`;
      const stored = localStorage.getItem(key);
      if (stored && stored !== kid.phase) {
        setMoment({
          title: t('boardGradTitle')
            .replace('{name}', kid.short)
            .replace('{role}', pickText(lang, title.kh, title.en)),
          text: t('boardGradText'),
        });
        fireCelebrate();
      }
      localStorage.setItem(key, kid.phase);
    } catch {
      // private mode: no announcement, nothing lost
    }
  }, [kid.id, kid.phase, kid.short, lang, title.kh, title.en, fireCelebrate, t]);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setMeritPhoto(await processImageUpload(file, { maxDimension: 1200, quality: 0.7 }));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('serverError'), 'error');
    } finally {
      if (photoInput.current) photoInput.current.value = '';
    }
  };

  const logJob = async (job: BoardJob, from: Element | null = null) => {
    const name = pickText(lang, job.titleKh, job.titleEn);
    if (todays.jobCounts.has(job.id)) {
      const again = await ask({ title: t('boardLogAgainTitle'), message: name, confirm: t('boardLogAgain'), cancel: t('cancel') });
      if (!again) return;
    }
    const id = newId('j');
    act({ type: 'logJob', id, childId: kid.id, jobId: job.id });
    float(from, `+${job.points}`);
    buzz();
    toast(`+${job.points} ${pts} · ${kid.short}`, 'info', { label: t('undo'), onClick: () => act({ type: 'revert', entryId: id }) });
  };

  const saveMerit = () => {
    const text = meritText.trim();
    if (!text) return;
    const id = newId('m');
    act({ type: 'logMerit', id, childId: kid.id, text, points: meritPoints });
    float(null, `+${meritPoints}`);
    buzz();
    // A photo with the deed goes into the memory book.
    if (meritPhoto) memories.save.mutate({ id: newId('mem'), childId: kid.id, date: today, caption: text, kind: 'deed', photo: meritPhoto });
    setMeritOpen(false);
    setMeritText('');
    setMeritPhoto(null);
    toast(`+${meritPoints} ${pts} · ${kid.short}`, 'info', { label: t('undo'), onClick: () => act({ type: 'revert', entryId: id }) });
  };

  return (
    <>
      <div className="stagger space-y-5">
        <PolicyBanner t={t} onOpen={() => onTab('plan')} />

        {pendingClaims.length > 0 && (
          <Section title={t('boardClaimsTitle')}>
            <div className="space-y-2.5">
              {pendingClaims.map((c) => {
                const who = kids.find((k) => k.id === c.childId);
                const job = board.jobs.find((j) => j.id === c.jobId);
                return (
                  <div key={c.id} className="pop rounded-2xl bg-raised p-3.5">
                    <div className="flex items-center gap-3">
                      <Avatar name={who?.name ?? '?'} src={who?.photoUrl} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-semibold text-slate-900 dark:text-white line-clamp-2">
                          {job ? pickText(lang, job.titleKh, job.titleEn) : '…'}
                        </p>
                        <p className="text-footnote text-slate-500 dark:text-slate-400">
                          {who?.short ?? ''} · {t('boardClaimSaid')}
                        </p>
                      </div>
                      {job && <PointsPill points={job.points} unit={pts} />}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button variant="outline" icon={<X />} onClick={() => act({ type: 'decideClaim', claimId: c.id, approve: false })}>
                        {t('boardDecline')}
                      </Button>
                      <Button
                        icon={<Check />}
                        onClick={(e) => {
                          act({ type: 'decideClaim', claimId: c.id, approve: true });
                          if (job) float(e.currentTarget, `+${job.points}`);
                          buzz();
                        }}
                      >
                        {t('boardApprove')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {/* The shared family goal: every point any child earns moves it. */}
        <section className="hero-card relative overflow-hidden rounded-3xl p-5">
          <div aria-hidden="true" className="absolute -right-10 -bottom-12 size-44 rounded-full bg-white/15" />
          <div className="relative flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-footnote font-semibold opacity-80">
                <Trophy size={15} aria-hidden="true" /> {t('boardFamilyGoal')}
              </p>
              <h2 className="mt-1 text-title line-clamp-3">{pickText(lang, goal.titleKh, goal.titleEn)}</h2>
            </div>
            <GoalRing pct={goalPct} />
          </div>
          <div className="relative mt-4 h-2.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
            <div className="h-full rounded-full bg-current bar-stripes transition-[width] duration-[1100ms] ease-out" style={{ width: `${goalBar}%` }} />
          </div>
          <p className="relative mt-2 text-footnote font-medium opacity-85 tabular-nums">
            {goal.currentPoints} / {goal.targetPoints} {pts}
            {' · '}
            {goal.currentPoints >= goal.targetPoints ? t('boardGoalReached') : t('boardToGo').replace('{n}', String(goal.targetPoints - goal.currentPoints))}
          </p>
        </section>

        <ChildPicker kids={kids} value={kid.id} onChange={onChildChange} />

        {/* The child's card: balance, streak and today. */}
        <Card tone="lavender" className="!rounded-3xl">
          <div className="flex items-center gap-3">
            <Avatar name={kid.name} src={kid.photoUrl} size={56} className="ring-2 ring-white dark:ring-white/10" />
            <div className="min-w-0 flex-1">
              <p className="text-headline text-ink dark:text-white truncate">{kid.name}</p>
              <p className="text-footnote text-ink/70 dark:text-slate-300">
                {kid.age !== null ? `${t('boardAge').replace('{n}', String(kid.age))} · ` : ''}
                {pickText(lang, title.kh, title.en)}
              </p>
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2 text-footnote font-semibold text-ink/80 dark:text-slate-200 mb-1.5">
              <span className="truncate">
                {t('boardLevel')
                  .replace('{n}', String(level.level))
                  .replace('{name}', pickText(lang, level.nameKh, level.nameEn))}
              </span>
              <span className="shrink-0 tabular-nums font-medium">{t('boardToNextLevel').replace('{n}', String(level.toNext))}</span>
            </div>
            <ProgressBar grow value={level.pct} tone="amber" label={t('boardLevelProgress')} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Stat
              icon={<Coins className="text-amber-500" />}
              value={<CountUp value={stats.points} />}
              label={held ? t('boardHeld').replace('{n}', String(held)) : pts}
            />
            <Stat
              icon={<Flame className={streak ? 'flame text-rose-500 fill-rose-500/20' : 'text-slate-500'} />}
              value={<CountUp value={streak} ms={600} />}
              label={t('boardStreakDays').replace('{n}', String(stats.maxStreak))}
            />
            <Stat
              icon={<Sparkles className="text-violet-500" />}
              value={
                <>
                  +<CountUp value={todays.points} ms={600} />
                </>
              }
              label={t('boardToday')}
            />
          </div>
          {duties.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between text-footnote font-medium text-ink/80 dark:text-slate-200 mb-1.5">
                <span>{t('boardDutiesToday')}</span>
                <span className="tabular-nums">
                  {dutiesDone}/{duties.length}
                </span>
              </div>
              <ProgressBar grow value={(dutiesDone / duties.length) * 100} tone="green" label={t('boardDutiesToday')} />
            </div>
          )}
          <p className="mt-3 text-footnote italic text-ink/70 dark:text-slate-300">“{pickText(lang, affirmation.kh, affirmation.en)}”</p>
        </Card>

        <Button variant="secondary" className="w-full" icon={<Baby />} onClick={() => onTab('kid')}>
          {t('kidEnter').replace('{name}', kid.short)}
        </Button>

        {pending > 0 && (
          <button
            type="button"
            onClick={() => onTab('store')}
            className="pop w-full flex items-center gap-3 rounded-2xl bg-raised px-4 min-h-[56px] text-left active:scale-[0.99] transition"
          >
            <IconTile icon={<Trophy />} tone="amber" size="sm" />
            <span className="flex-1 text-body font-semibold text-ink dark:text-white">{t('boardPendingBanner').replace('{n}', String(pending))}</span>
            <ArrowRight size={18} className="text-ink/70 dark:text-slate-400" />
          </button>
        )}

        {CATEGORIES.map((cat) => {
          const list = jobs.filter((j) => j.category === cat);
          const meta = CATEGORY_META[cat];
          return (
            <Section key={cat} title={t(meta.label)}>
              {cat === 'merit' && (
                <Card tone="rose" className="!rounded-3xl mb-3">
                  <p className="text-headline text-ink dark:text-white">{t('boardMeritPrompt')}</p>
                  <p className="mt-0.5 text-footnote text-ink/70 dark:text-slate-300">{t('boardMeritHint')}</p>
                  <Button className="mt-3" size="sm" icon={<Plus />} onClick={() => setMeritOpen(true)}>
                    {t('boardRecordDeed')}
                  </Button>
                </Card>
              )}
              {list.length ? (
                <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {list.map((job) => {
                    const done = todays.jobCounts.get(job.id) ?? 0;
                    const name = pickText(lang, job.titleKh, job.titleEn);
                    return (
                      <div key={job.id} className="flex items-center gap-3 pl-4 pr-3 py-2.5 min-h-[68px]">
                        <button type="button" onClick={() => setDetail(job)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                          <IconTile icon={meta.icon} tone={meta.tone} size="sm" />
                          <span className="min-w-0">
                            <span className="block text-body font-medium text-slate-900 dark:text-white line-clamp-2">{name}</span>
                            <span className="block text-footnote text-slate-500 dark:text-slate-400">
                              +{job.points} {pts}
                              {job.streakBonus
                                ? ` · ${t('boardBonusShort')
                                    .replace('{n}', String(job.streakBonus))
                                    .replace('{d}', String(job.streakDays ?? 5))}`
                                : ''}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => logJob(job, e.currentTarget)}
                          aria-label={`${t('boardLog')}: ${name}`}
                          className={`relative shrink-0 size-11 rounded-full flex items-center justify-center transition active:scale-90 [&_svg]:size-5 ${
                            done ? 'bg-emerald-500 text-white shadow-sm' : 'pop-sm bg-raised text-ink dark:text-white'
                          }`}
                        >
                          {done ? <Check strokeWidth={3} className="animate-check-flourish" /> : <Plus strokeWidth={2.5} />}
                          {done > 1 && (
                            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-ink text-white text-[11px] leading-[18px] font-bold text-center">
                              {done}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('boardNoJobs')}</p>
              )}
            </Section>
          );
        })}

        <Modal isOpen={!!detail} onClose={() => setDetail(null)} title={detail ? t(CATEGORY_META[detail.category].label) : ''}>
          {detail && (
            <div>
              <div className="flex items-start gap-3">
                <IconTile icon={CATEGORY_META[detail.category].icon} tone={CATEGORY_META[detail.category].tone} size="lg" />
                <div className="min-w-0">
                  <h3 className="text-title text-slate-900 dark:text-white">{pickText(lang, detail.titleKh, detail.titleEn)}</h3>
                  <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t(PHASE_LABEL[detail.phase])}</p>
                </div>
              </div>
              {pickText(lang, detail.descriptionKh, detail.descriptionEn) && (
                <p className="mt-4 text-body text-slate-700 dark:text-slate-200">{pickText(lang, detail.descriptionKh, detail.descriptionEn)}</p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <PointsPill points={detail.points} unit={pts} sign />
                {!!detail.streakBonus && (
                  <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200 text-footnote font-semibold">
                    <Flame size={14} aria-hidden="true" />
                    {t('boardBonusShort')
                      .replace('{n}', String(detail.streakBonus))
                      .replace('{d}', String(detail.streakDays ?? 5))}
                  </span>
                )}
              </div>
              <Button
                size="lg"
                className="w-full mt-5"
                icon={<Check />}
                onClick={() => {
                  const job = detail;
                  setDetail(null);
                  logJob(job);
                }}
              >
                {t('boardLogFor').replace('{name}', kid.short)}
              </Button>
            </div>
          )}
        </Modal>

        <Modal
          isOpen={meritOpen}
          onClose={() => setMeritOpen(false)}
          title={t('boardRecordDeed')}
          footer={
            <Button size="lg" className="w-full" disabled={!meritText.trim()} onClick={saveMerit}>
              {t('boardAwardPoints').replace('{n}', String(meritPoints))}
            </Button>
          }
        >
          <TextArea
            label={t('boardDeedLabel').replace('{name}', kid.short)}
            value={meritText}
            maxLength={200}
            placeholder={t('boardDeedPlaceholder')}
            onChange={(e) => setMeritText(e.target.value)}
          />
          <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          {meritPhoto ? (
            <div className="relative mb-4 w-28">
              <img src={meritPhoto} alt="" className="h-28 w-28 rounded-2xl object-cover" />
              <button
                type="button"
                aria-label={t('delete')}
                onClick={() => setMeritPhoto(null)}
                className="absolute -right-2 -top-2 size-7 rounded-full bg-ink text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <Button variant="outline" size="sm" className="mb-4" icon={<Camera />} onClick={() => photoInput.current?.click()}>
              {t('memAddPhoto')}
            </Button>
          )}
          <p className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-2">{t('boardPoints')}</p>
          <div className="grid grid-cols-5 gap-2">
            {MERIT_POINTS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={meritPoints === p}
                onClick={() => setMeritPoints(p)}
                className={`h-11 rounded-full text-body font-semibold tabular-nums transition active:scale-95 ${
                  meritPoints === p ? 'pop-sm bg-fill text-on-fill' : 'bg-slate-100 text-slate-700 dark:bg-white/[0.07] dark:text-slate-200'
                }`}
              >
                +{p}
              </button>
            ))}
          </div>
        </Modal>
      </div>
      <Modal isOpen={!!moment} onClose={() => setMoment(null)} title={moment?.title ?? ''}>
        <div className="py-2 text-center">
          <span className="stamp mx-auto inline-flex size-20 items-center justify-center rounded-full pop bg-fill text-on-fill">
            <Trophy size={36} aria-hidden="true" />
          </span>
          <p className="mt-4 text-body text-slate-700 dark:text-slate-200">{moment?.text}</p>
          <Button size="lg" className="mt-5 w-full" onClick={() => setMoment(null)}>
            {t('boardHooray')}
          </Button>
        </div>
      </Modal>
      {floaters}
      <Celebration show={celebrate} />
    </>
  );
};

const Stat: React.FC<{ icon: React.ReactNode; value: React.ReactNode; label: string }> = ({ icon, value, label }) => (
  <div className="rounded-2xl bg-raised/80 dark:bg-white/[0.06] px-3 py-2.5 min-w-0">
    <div className="flex items-center gap-1.5 [&_svg]:size-[18px]">
      {icon}
      <span className="text-title tabular-nums text-ink dark:text-white leading-none">{value}</span>
    </div>
    <p className="mt-1 text-caption text-ink/70 dark:text-slate-300 line-clamp-2">{label}</p>
  </div>
);
