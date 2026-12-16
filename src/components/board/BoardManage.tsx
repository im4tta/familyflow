import type { BoardJob, BoardReward, JobCategory } from '@shared/board';
import { defaultBoardState } from '@shared/boardData';
import { BOARD_PHASES, BOARD_REWARD_CATEGORIES, BOARD_REWARD_ICONS } from '@shared/schemas';
import { Plus, RotateCcw, Trash2, Trophy, Volume2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useReplaceBoard } from '../../hooks/useBoard';
import { chime, isSoundOn, setSoundOn } from '../../services/sound';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Badge, Button, Card, Chip, IconTile, Input, Modal, RadioGroup, Section, Segmented, Switch, TextArea } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { CATEGORY_META, newId, PHASE_LABEL, PointsPill, pickText, REWARD_ICONS, REWARD_TONE } from './parts';

type JobDraft = Omit<BoardJob, 'points' | 'streakBonus' | 'streakDays'> & { points: string; streakBonus: string; streakDays: string };
type RewardDraft = Omit<BoardReward, 'pointsRequired'> & { pointsRequired: string };

const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : Number.NaN);
const ROW = 'w-full flex items-center gap-3 px-4 py-2.5 min-h-[64px] text-left active:bg-slate-100 dark:active:bg-white/5';

export const BoardManage: React.FC<BoardTabProps> = ({ board, t, lang, act }) => {
  const replace = useReplaceBoard();
  const [sound, setSound] = useState(isSoundOn);
  const pts = t('boardPts');
  const [goalKh, setGoalKh] = useState(board.goal.titleKh);
  const [goalEn, setGoalEn] = useState(board.goal.titleEn);
  const [target, setTarget] = useState(String(board.goal.targetPoints));
  useEffect(() => {
    setGoalKh(board.goal.titleKh);
    setGoalEn(board.goal.titleEn);
    setTarget(String(board.goal.targetPoints));
  }, [board.goal.titleKh, board.goal.titleEn, board.goal.targetPoints]);

  const [filter, setFilter] = useState<JobCategory>('role');
  const [job, setJob] = useState<JobDraft | null>(null);
  const [isNewJob, setIsNewJob] = useState(false);
  const [reward, setReward] = useState<RewardDraft | null>(null);
  const [isNewReward, setIsNewReward] = useState(false);

  const goalValid = (goalKh.trim() || goalEn.trim()) && int(target) >= 1;
  const goalChanged = goalKh !== board.goal.titleKh || goalEn !== board.goal.titleEn || String(board.goal.targetPoints) !== target;

  const saveGoal = (reset: boolean) => act({ type: 'setGoal', titleKh: goalKh.trim(), titleEn: goalEn.trim(), targetPoints: int(target), reset });
  const newGoal = async () => {
    const ok = await ask({ title: t('boardNewGoalTitle'), message: t('boardNewGoalMsg'), confirm: t('boardNewGoal'), cancel: t('cancel') });
    if (ok) {
      saveGoal(true);
      toast(t('boardGoalSaved'));
    }
  };

  // ---------- jobs ----------
  const openJob = (j?: BoardJob) => {
    setIsNewJob(!j);
    setJob(
      j
        ? { ...j, points: String(j.points), streakBonus: j.streakBonus ? String(j.streakBonus) : '', streakDays: j.streakDays ? String(j.streakDays) : '' }
        : {
            id: newId('job'),
            titleKh: '',
            titleEn: '',
            points: '2',
            category: filter,
            phase: 'all',
            streakBonus: '',
            streakDays: '',
            descriptionKh: '',
            descriptionEn: '',
            custom: true,
          },
    );
  };
  const jobValid = !!job && !!(job.titleKh.trim() || job.titleEn.trim()) && int(job.points) >= 0 && int(job.points) <= 1000;
  const saveJob = () => {
    if (!job || !jobValid) return;
    const bonus = job.category === 'role' && job.streakBonus.trim() ? int(job.streakBonus) : Number.NaN;
    const every = int(job.streakDays);
    act({
      type: 'saveJob',
      job: {
        id: job.id,
        titleKh: job.titleKh.trim(),
        titleEn: job.titleEn.trim(),
        points: int(job.points),
        category: job.category,
        phase: job.phase,
        streakBonus: bonus > 0 ? Math.min(1000, bonus) : null,
        streakDays: bonus > 0 ? (every >= 2 && every <= 365 ? every : 5) : null,
        descriptionKh: job.descriptionKh?.trim() || null,
        descriptionEn: job.descriptionEn?.trim() || null,
        custom: job.custom ?? null,
      },
    });
    setJob(null);
    toast(t('saved'));
  };
  const deleteJob = async () => {
    if (!job) return;
    const name = pickText(lang, job.titleKh, job.titleEn);
    const ok = await ask({
      title: t('deleteNamedTitle').replace('{name}', name),
      message: t('boardDeleteJobMsg'),
      confirm: t('delete'),
      cancel: t('cancel'),
      tone: 'destructive',
    });
    if (!ok) return;
    act({ type: 'deleteJob', jobId: job.id });
    setJob(null);
  };

  // ---------- rewards ----------
  const openReward = (r?: BoardReward) => {
    setIsNewReward(!r);
    setReward(
      r
        ? { ...r, pointsRequired: String(r.pointsRequired) }
        : {
            id: newId('rew'),
            titleKh: '',
            titleEn: '',
            pointsRequired: '20',
            category: 'privilege',
            icon: 'gift',
            descriptionKh: '',
            descriptionEn: '',
            custom: true,
          },
    );
  };
  const rewardValid = !!reward && !!(reward.titleKh.trim() || reward.titleEn.trim()) && int(reward.pointsRequired) >= 1 && int(reward.pointsRequired) <= 10_000;
  const saveReward = () => {
    if (!reward || !rewardValid) return;
    act({
      type: 'saveReward',
      reward: {
        ...reward,
        titleKh: reward.titleKh.trim(),
        titleEn: reward.titleEn.trim(),
        pointsRequired: int(reward.pointsRequired),
        phases: reward.phases?.length ? reward.phases : null,
        descriptionKh: reward.descriptionKh?.trim() || null,
        descriptionEn: reward.descriptionEn?.trim() || null,
      },
    });
    setReward(null);
    toast(t('saved'));
  };
  const deleteReward = async () => {
    if (!reward) return;
    const name = pickText(lang, reward.titleKh, reward.titleEn);
    const ok = await ask({
      title: t('deleteNamedTitle').replace('{name}', name),
      message: t('deleteMessage'),
      confirm: t('delete'),
      cancel: t('cancel'),
      tone: 'destructive',
    });
    if (!ok) return;
    act({ type: 'deleteReward', rewardId: reward.id });
    setReward(null);
  };

  const startOver = async () => {
    const ok = await ask({ title: t('boardResetTitle'), message: t('boardResetMsg'), confirm: t('boardReset'), cancel: t('cancel'), tone: 'destructive' });
    if (ok) replace.mutate(defaultBoardState(), { onSuccess: () => toast(t('boardResetDone')) });
  };

  const jobs = board.jobs.filter((j) => j.category === filter);

  return (
    <div className="space-y-6">
      <Section title={t('boardFamilyGoal')}>
        <Card className="!rounded-3xl">
          <div className="flex items-center gap-3 mb-4">
            <IconTile icon={<Trophy />} tone="amber" />
            <p className="text-footnote text-slate-600 dark:text-slate-300 tabular-nums">
              {board.goal.currentPoints} / {board.goal.targetPoints} {pts}
            </p>
          </div>
          <Input label={t('boardTitleKh')} value={goalKh} maxLength={200} onChange={(e) => setGoalKh(e.target.value)} />
          <Input label={t('boardTitleEn')} value={goalEn} maxLength={200} onChange={(e) => setGoalEn(e.target.value)} />
          <Input label={t('boardTarget')} type="number" inputMode="numeric" min={1} value={target} onChange={(e) => setTarget(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" icon={<RotateCcw />} disabled={!goalValid} onClick={newGoal}>
              {t('boardNewGoal')}
            </Button>
            <Button
              disabled={!goalValid || !goalChanged}
              onClick={() => {
                saveGoal(false);
                toast(t('boardGoalSaved'));
              }}
            >
              {t('save')}
            </Button>
          </div>
        </Card>
      </Section>

      <Section
        title={t('boardJobs')}
        action={
          <Button size="sm" icon={<Plus />} onClick={() => openJob()}>
            {t('add')}
          </Button>
        }
      >
        <Segmented
          className="mb-3"
          value={filter}
          onChange={setFilter}
          options={(['role', 'goal', 'merit'] as const).map((c) => ({ value: c, label: t(CATEGORY_META[c].label) }))}
        />
        <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
          {jobs.length === 0 && <p className="px-4 py-6 text-center text-footnote text-slate-500 dark:text-slate-400">{t('boardNoJobs')}</p>}
          {jobs.map((j) => (
            <button key={j.id} type="button" onClick={() => openJob(j)} className={ROW}>
              <IconTile icon={CATEGORY_META[j.category].icon} tone={CATEGORY_META[j.category].tone} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-slate-900 dark:text-white line-clamp-2">{pickText(lang, j.titleKh, j.titleEn)}</span>
                <span className="block text-footnote text-slate-500 dark:text-slate-400">
                  +{j.points} {pts} · {t(PHASE_LABEL[j.phase])}
                </span>
              </span>
              {j.custom && <Badge color="purple">{t('boardCustom')}</Badge>}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title={t('boardRewards')}
        action={
          <Button size="sm" icon={<Plus />} onClick={() => openReward()}>
            {t('add')}
          </Button>
        }
      >
        <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
          {board.rewards.length === 0 && <p className="px-4 py-6 text-center text-footnote text-slate-500 dark:text-slate-400">{t('boardNoRewards')}</p>}
          {board.rewards.map((r) => (
            <button key={r.id} type="button" onClick={() => openReward(r)} className={ROW}>
              <IconTile icon={REWARD_ICONS[r.icon]} tone={REWARD_TONE[r.category]} size="sm" />
              <span className="min-w-0 flex-1 block text-body font-medium text-slate-900 dark:text-white line-clamp-2">
                {pickText(lang, r.titleKh, r.titleEn)}
              </span>
              <PointsPill points={r.pointsRequired} unit={pts} />
            </button>
          ))}
        </div>
      </Section>

      <Section title={t('boardSound')}>
        <Card className="!rounded-3xl">
          <div className="flex items-center gap-3">
            <IconTile icon={<Volume2 />} tone="blue" />
            <p className="min-w-0 flex-1 text-footnote text-slate-600 dark:text-slate-300">{t('boardSoundHint')}</p>
            <Switch
              checked={sound}
              label={t('boardSound')}
              onChange={(on) => {
                setSound(on);
                setSoundOn(on);
                if (on) chime('levelup');
              }}
            />
          </div>
        </Card>
      </Section>

      <Section title={t('boardStartOver')}>
        <Card className="!rounded-3xl">
          <p className="text-footnote text-slate-600 dark:text-slate-300">{t('boardStartOverHint')}</p>
          <Button variant="danger" className="mt-3 w-full" icon={<RotateCcw />} disabled={replace.isPending} onClick={startOver}>
            {t('boardReset')}
          </Button>
        </Card>
      </Section>

      <Modal
        isOpen={!!job}
        onClose={() => setJob(null)}
        title={isNewJob ? t('boardNewJob') : t('boardEditJob')}
        footer={
          <div className="flex gap-2">
            {!isNewJob && (
              <Button variant="danger" size="lg" icon={<Trash2 />} onClick={deleteJob} aria-label={t('delete')}>
                {t('delete')}
              </Button>
            )}
            <Button size="lg" className="flex-1" disabled={!jobValid} onClick={saveJob}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {job && (
          <>
            <Input label={t('boardTitleKh')} value={job.titleKh} maxLength={200} onChange={(e) => setJob({ ...job, titleKh: e.target.value })} />
            <Input label={t('boardTitleEn')} value={job.titleEn} maxLength={200} onChange={(e) => setJob({ ...job, titleEn: e.target.value })} />
            <RadioGroup
              label={t('category')}
              gridCols={3}
              value={job.category}
              onChange={(v: JobCategory) => setJob({ ...job, category: v })}
              options={(['role', 'goal', 'merit'] as const).map((c) => ({ value: c, label: t(CATEGORY_META[c].label) }))}
            />
            <RadioGroup
              label={t('boardAges')}
              gridCols={2}
              value={job.phase}
              onChange={(v: BoardJob['phase']) => setJob({ ...job, phase: v })}
              options={BOARD_PHASES.map((p) => ({ value: p, label: t(PHASE_LABEL[p]) }))}
            />
            <Input
              label={t('boardPoints')}
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              value={job.points}
              onChange={(e) => setJob({ ...job, points: e.target.value })}
            />
            {job.category === 'role' && (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('boardStreakBonus')}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={job.streakBonus}
                  onChange={(e) => setJob({ ...job, streakBonus: e.target.value })}
                />
                <Input
                  label={t('boardStreakEvery')}
                  type="number"
                  inputMode="numeric"
                  min={2}
                  placeholder="5"
                  value={job.streakDays}
                  onChange={(e) => setJob({ ...job, streakDays: e.target.value })}
                />
              </div>
            )}
            <TextArea
              label={t('boardDescKh')}
              value={job.descriptionKh ?? ''}
              maxLength={1000}
              onChange={(e) => setJob({ ...job, descriptionKh: e.target.value })}
            />
            <TextArea
              label={t('boardDescEn')}
              value={job.descriptionEn ?? ''}
              maxLength={1000}
              onChange={(e) => setJob({ ...job, descriptionEn: e.target.value })}
            />
          </>
        )}
      </Modal>

      <Modal
        isOpen={!!reward}
        onClose={() => setReward(null)}
        title={isNewReward ? t('boardNewReward') : t('boardEditReward')}
        footer={
          <div className="flex gap-2">
            {!isNewReward && (
              <Button variant="danger" size="lg" icon={<Trash2 />} onClick={deleteReward}>
                {t('delete')}
              </Button>
            )}
            <Button size="lg" className="flex-1" disabled={!rewardValid} onClick={saveReward}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {reward && (
          <>
            <Input label={t('boardTitleKh')} value={reward.titleKh} maxLength={200} onChange={(e) => setReward({ ...reward, titleKh: e.target.value })} />
            <Input label={t('boardTitleEn')} value={reward.titleEn} maxLength={200} onChange={(e) => setReward({ ...reward, titleEn: e.target.value })} />
            <Input
              label={t('boardCost')}
              type="number"
              inputMode="numeric"
              min={1}
              value={reward.pointsRequired}
              onChange={(e) => setReward({ ...reward, pointsRequired: e.target.value })}
            />
            <RadioGroup
              label={t('category')}
              gridCols={3}
              value={reward.category}
              onChange={(v: BoardReward['category']) => setReward({ ...reward, category: v })}
              options={BOARD_REWARD_CATEGORIES.map((c) => ({ value: c, label: t(`boardRewardCat_${c}`) }))}
            />
            <p className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-2">{t('boardOfferedTo')}</p>
            <div className="flex flex-wrap gap-2">
              {(['early', 'junior', 'senior', 'teen'] as const).map((p) => {
                const on = reward.phases?.includes(p) ?? false;
                return (
                  <Chip
                    key={p}
                    selected={on}
                    onClick={() => setReward({ ...reward, phases: on ? (reward.phases ?? []).filter((x) => x !== p) : [...(reward.phases ?? []), p] })}
                  >
                    {t(PHASE_LABEL[p])}
                  </Chip>
                );
              })}
            </div>
            <p className="mt-1.5 mb-4 text-footnote text-slate-500 dark:text-slate-400">{reward.phases?.length ? '' : t('boardEveryAge')}</p>
            <p className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-2">{t('boardIcon')}</p>
            <div className="grid grid-cols-6 gap-2 mb-4">
              {BOARD_REWARD_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  aria-label={icon}
                  aria-pressed={reward.icon === icon}
                  onClick={() => setReward({ ...reward, icon })}
                  className={`h-11 rounded-2xl flex items-center justify-center transition active:scale-95 [&_svg]:size-5 ${
                    reward.icon === icon ? 'pop-sm bg-fill text-on-fill' : 'bg-slate-100 text-slate-600 dark:bg-white/[0.07] dark:text-slate-300'
                  }`}
                >
                  {REWARD_ICONS[icon]}
                </button>
              ))}
            </div>
            <TextArea
              label={t('boardDescKh')}
              value={reward.descriptionKh ?? ''}
              maxLength={1000}
              onChange={(e) => setReward({ ...reward, descriptionKh: e.target.value })}
            />
            <TextArea
              label={t('boardDescEn')}
              value={reward.descriptionEn ?? ''}
              maxLength={1000}
              onChange={(e) => setReward({ ...reward, descriptionEn: e.target.value })}
            />
          </>
        )}
      </Modal>
    </div>
  );
};
