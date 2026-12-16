import { boardDay, weekStart, weekSummary } from '@shared/board';
import { parseISODate } from '@shared/dates';
import { Check, HandHeart, MessageCircleHeart, Users } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, Card, Modal, ProgressBar, TextArea, uiLocale } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { PARENTING_INSIGHTS } from './content';
import { buzz, Celebration, useCelebrate } from './motion';
import { pickText } from './parts';

const day = (iso: string) => parseISODate(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });

/**
 * The weekly family meeting: how the last seven days went for each child, what to praise, one thing to talk about, and a
 * note of what was agreed. A reminder comes on Sunday morning until the week's meeting is marked as held.
 */
export const WeeklyMeeting: React.FC<BoardTabProps> = ({ board, kids, t, lang, today, act }) => {
  const [open, setOpen] = useState(false);
  const [celebrate, fireCelebrate] = useCelebrate();
  const week = weekStart(today);
  const held = board.meetings?.find((m) => m.week === week);
  const [note, setNote] = useState(held?.note ?? '');
  const summary = weekSummary(
    board,
    kids.map((k) => k.id),
    today,
  );
  const totalPoints = summary.children.reduce((s, c) => s + c.points, 0);
  const totalDeeds = summary.children.reduce((s, c) => s + c.deeds.length, 0);
  const bestStreak = Math.max(0, ...summary.children.map((c) => c.streak));
  const { goal } = board;
  // One talking point a week, in turn.
  const prompt = PARENTING_INSIGHTS[Math.floor(parseISODate(week).getTime() / (7 * 86_400_000)) % PARENTING_INSIGHTS.length];

  const hold = () => {
    act({ type: 'holdMeeting', week, note: note.trim() });
    setOpen(false);
    toast(t('meetSaved'));
    if (!held) {
      fireCelebrate();
      buzz([20, 40, 20]);
    }
  };

  return (
    <>
      <Card tone="lavender" className="!rounded-3xl">
        <div className="flex items-center gap-3">
          <span className="pop-sm inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-raised text-ink dark:text-white">
            <Users size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-headline text-ink dark:text-white">{t('meetTitle')}</p>
            <p className="text-footnote text-ink/70 dark:text-slate-300">
              {held
                ? t('meetHeld')
                    .replace('{date}', day(boardDay(held.at)))
                    .replace('{name}', held.by ?? '')
                : t('meetNotYet')}
            </p>
          </div>
          {held && <Check className="shrink-0 text-emerald-600" size={22} aria-hidden="true" />}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            [totalPoints, t('boardPts')],
            [totalDeeds, t('meetDeeds')],
            [bestStreak, t('meetStreak')],
          ].map(([n, label]) => (
            <div key={String(label)} className="rounded-2xl bg-raised/80 dark:bg-white/[0.06] px-2 py-2">
              <p className="text-title tabular-nums text-ink dark:text-white leading-none">{n}</p>
              <p className="mt-1 text-caption text-ink/70 dark:text-slate-300">{label}</p>
            </div>
          ))}
        </div>
        <Button className="mt-3 w-full" variant={held ? 'outline' : 'primary'} icon={<MessageCircleHeart />} onClick={() => setOpen(true)}>
          {held ? t('meetOpen') : t('meetStart')}
        </Button>
      </Card>

      <Celebration show={celebrate} />

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={t('meetTitle')}
        footer={
          <Button size="lg" className="w-full" icon={<Check />} onClick={hold}>
            {held ? t('meetUpdate') : t('meetMarkHeld')}
          </Button>
        }
      >
        <p className="mb-4 text-footnote text-slate-500 dark:text-slate-400">
          {t('meetRange').replace('{from}', day(summary.from)).replace('{to}', day(summary.to))}
        </p>

        <div className="space-y-4">
          {summary.children.map((c) => {
            const kid = kids.find((k) => k.id === c.id);
            if (!kid) return null;
            return (
              <div key={c.id} className="rounded-2xl bg-slate-50 dark:bg-white/[0.04] p-3.5">
                <div className="flex items-center gap-3">
                  <Avatar name={kid.name} src={kid.photoUrl} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-semibold text-slate-900 dark:text-white">{kid.short}</p>
                    <p className="text-footnote text-slate-500 dark:text-slate-400">
                      {t('meetLine').replace('{points}', String(c.points)).replace('{duties}', String(c.duties)).replace('{goals}', String(c.goals))}
                    </p>
                  </div>
                </div>
                {c.deeds.length > 0 ? (
                  <div className="mt-3">
                    <p className="flex items-center gap-1.5 text-footnote font-semibold text-slate-700 dark:text-slate-200">
                      <HandHeart size={15} className="text-amber-500" aria-hidden="true" /> {t('meetPraise')}
                    </p>
                    <ul className="mt-1 space-y-1">
                      {c.deeds.map((d) => (
                        <li key={d.id} className="text-body text-slate-800 dark:text-slate-100">
                          · {pickText(lang, d.titleKh, d.titleEn)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="mt-3 text-footnote text-slate-500 dark:text-slate-400">{t('meetNoDeeds')}</p>
                )}
                {c.rewards.length > 0 && (
                  <p className="mt-2 text-footnote text-slate-600 dark:text-slate-300">
                    {t('meetRewards')}: {c.rewards.map((r) => pickText(lang, r.titleKh, r.titleEn)).join(', ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] p-3.5">
          <p className="text-footnote font-semibold text-slate-700 dark:text-slate-200">{t('boardFamilyGoal')}</p>
          <p className="text-body text-slate-800 dark:text-slate-100">{pickText(lang, goal.titleKh, goal.titleEn)}</p>
          <ProgressBar
            className="mt-2"
            value={goal.targetPoints ? (goal.currentPoints / goal.targetPoints) * 100 : 0}
            tone="green"
            label={t('boardFamilyGoal')}
          />
          <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
            {goal.currentPoints} / {goal.targetPoints} {t('boardPts')}
          </p>
        </div>

        <div className="mt-4 rounded-2xl bg-tint-sky dark:bg-tint-sky-dark p-3.5">
          <p className="text-footnote font-semibold text-ink/80 dark:text-slate-200">{t('meetTalk')}</p>
          <p className="mt-1 text-body text-ink dark:text-white">{pickText(lang, prompt.kh, prompt.en)}</p>
        </div>

        <div className="mt-4">
          <TextArea label={t('meetNote')} value={note} maxLength={1000} placeholder={t('meetNotePlaceholder')} onChange={(e) => setNote(e.target.value)} />
        </div>
      </Modal>
    </>
  );
};
