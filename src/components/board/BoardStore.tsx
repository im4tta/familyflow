import { availablePoints, type BoardRedemption, type BoardReward, childStats, rewardsForPhase } from '@shared/board';
import { Check, Clock, Gift, X } from 'lucide-react';
import type React from 'react';
import { ask } from '../Dialog';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Badge, Button, Card, EmptyState, IconTile, ProgressBar, Section, uiLocale } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { buzz, Celebration, CountUp, useCelebrate } from './motion';
import { ChildPicker, newId, PointsPill, pickText, REWARD_ICONS, REWARD_TONE } from './parts';

const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const BoardStore: React.FC<BoardTabProps> = ({ board, kids, childId, onChildChange, t, lang, act }) => {
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const balance = childStats(board, kid.id).points;
  const available = availablePoints(board, kid.id);
  const pending = board.redemptions.filter((r) => r.status === 'pending');
  const decided = board.redemptions.filter((r) => r.status !== 'pending').slice(0, 6);
  const pts = t('boardPts');
  const rewards = rewardsForPhase(board.rewards, kid.phase);
  const kidOf = (id: string) => kids.find((k) => k.id === id);
  const [celebrate, fireCelebrate] = useCelebrate();

  const request = async (reward: BoardReward) => {
    const name = pickText(lang, reward.titleKh, reward.titleEn);
    const ok = await ask({
      title: t('boardRequestTitle').replace('{name}', kid.short),
      message: `${name} · ${reward.pointsRequired} ${pts}. ${t('boardRequestMsg')}`,
      confirm: t('boardRequest'),
      cancel: t('cancel'),
    });
    if (!ok) return;
    act({ type: 'requestReward', id: newId('r'), childId: kid.id, rewardId: reward.id });
    toast(t('boardRequested'));
  };

  const decide = async (r: BoardRedemption, approve: boolean) => {
    const who = kidOf(r.childId)?.short ?? '';
    const ok = await ask({
      title: (approve ? t('boardApproveTitle') : t('boardDeclineTitle')).replace('{name}', who),
      message: `${pickText(lang, r.titleKh, r.titleEn)} · ${approve ? t('boardApproveMsg').replace('{n}', String(r.points)) : t('boardDeclineMsg')}`,
      confirm: approve ? t('boardApprove') : t('boardDecline'),
      cancel: t('cancel'),
      tone: approve ? 'default' : 'destructive',
    });
    if (!ok) return;
    act({ type: 'decideReward', redemptionId: r.id, approve });
    // A reward approved is a small party.
    if (approve) {
      fireCelebrate();
      buzz([20, 40, 20]);
    }
  };

  return (
    <>
      <div className="stagger space-y-5">
        <ChildPicker kids={kids} value={kid.id} onChange={onChildChange} />

        <Card tone="sky" className="!rounded-3xl">
          <div className="flex items-center gap-3">
            <Avatar name={kid.name} src={kid.photoUrl} size={48} />
            <div className="min-w-0 flex-1">
              <p className="text-footnote text-ink/70 dark:text-slate-300">{t('boardCanSpend').replace('{name}', kid.short)}</p>
              <p className="text-large-title tabular-nums text-ink dark:text-white leading-tight">
                <CountUp value={available} /> <span className="text-headline font-semibold">{pts}</span>
              </p>
            </div>
          </div>
          {balance !== available && (
            <p className="mt-2 flex items-center gap-1.5 text-footnote text-ink/70 dark:text-slate-300">
              <Clock size={14} aria-hidden="true" /> {t('boardHeldLong').replace('{n}', String(balance - available))}
            </p>
          )}
        </Card>

        {pending.length > 0 && (
          <Section title={t('boardWaiting')}>
            <div className="space-y-2.5">
              {pending.map((r) => {
                const k = kidOf(r.childId);
                return (
                  <div key={r.id} className="pop rounded-2xl bg-raised p-4">
                    <div className="flex items-start gap-3">
                      <Avatar name={k?.name ?? '?'} src={k?.photoUrl} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-semibold text-slate-900 dark:text-white line-clamp-2">{pickText(lang, r.titleKh, r.titleEn)}</p>
                        <p className="text-footnote text-slate-500 dark:text-slate-400">
                          {k?.short ?? ''} · {when(r.requestedAt)}
                          {r.requestedBy ? ` · ${r.requestedBy}` : ''}
                        </p>
                      </div>
                      <PointsPill points={r.points} unit={pts} />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button variant="outline" icon={<X />} onClick={() => decide(r, false)}>
                        {t('boardDecline')}
                      </Button>
                      <Button icon={<Check />} onClick={() => decide(r, true)}>
                        {t('boardApprove')}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        <Section title={t('boardRewards')}>
          {rewards.length === 0 ? (
            <div className="glass-panel rounded-3xl">
              <EmptyState icon={<Gift />} title={t('boardNoRewards')} />
            </div>
          ) : (
            <div className="space-y-3">
              {rewards.map((reward) => {
                const can = available >= reward.pointsRequired;
                const waiting = pending.some((r) => r.rewardId === reward.id && r.childId === kid.id);
                const desc = pickText(lang, reward.descriptionKh, reward.descriptionEn);
                return (
                  <div key={reward.id} className="glass-panel rounded-3xl p-4">
                    <div className="flex items-start gap-3">
                      <IconTile icon={REWARD_ICONS[reward.icon]} tone={REWARD_TONE[reward.category]} size="lg" />
                      <div className="min-w-0 flex-1">
                        <Badge color="gray">{t(`boardRewardCat_${reward.category}`)}</Badge>
                        <p className="mt-1 text-headline text-slate-900 dark:text-white">{pickText(lang, reward.titleKh, reward.titleEn)}</p>
                        {desc && <p className="mt-0.5 text-footnote text-slate-500 dark:text-slate-400 line-clamp-2">{desc}</p>}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <PointsPill points={reward.pointsRequired} unit={pts} />
                      {can || waiting ? (
                        <Button size="sm" className="ml-auto" disabled={waiting} onClick={() => request(reward)}>
                          {waiting ? t('boardWaitingShort') : t('boardRequest')}
                        </Button>
                      ) : (
                        <div className="ml-auto flex-1 max-w-[55%]">
                          <ProgressBar grow value={(available / reward.pointsRequired) * 100} label={t('boardSaving')} />
                          <p className="mt-1 text-caption text-right text-slate-500 dark:text-slate-400">
                            {t('boardNeedMore').replace('{n}', String(reward.pointsRequired - available))}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {decided.length > 0 && (
          <Section title={t('boardRecentDecisions')}>
            <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
              {decided.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 min-h-[60px]">
                  <IconTile icon={r.status === 'approved' ? <Check /> : <X />} tone={r.status === 'approved' ? 'green' : 'gray'} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-slate-900 dark:text-white truncate">{pickText(lang, r.titleKh, r.titleEn)}</p>
                    <p className="text-footnote text-slate-500 dark:text-slate-400 truncate">
                      {kidOf(r.childId)?.short ?? ''} · {r.status === 'approved' ? t('boardApproved') : t('boardDeclined')}
                      {r.decidedBy ? ` · ${r.decidedBy}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-footnote font-semibold tabular-nums ${r.status === 'approved' ? 'text-slate-900 dark:text-white' : 'text-slate-500 line-through'}`}
                  >
                    −{r.points}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
      <Celebration show={celebrate} />
    </>
  );
};
