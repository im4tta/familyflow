import { BADGES, type BoardEntry, badgeUnlocked, boardDay, childStats, heatmap } from '@shared/board';
import { addDays } from '@shared/dates';
import { Activity, Award, CheckCircle2, Coins, Flame, Gift, HandHeart, Minus, Plus, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ask } from '../Dialog';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, Card, EmptyState, IconTile, Input, Section, Segmented, type Tone, uiLocale } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { WeeklyMeeting } from './BoardMeeting';
import { MemoryBook } from './BoardMemories';
import { BADGE_ICONS, BADGE_TONES, ChildPicker, newId, pickText } from './parts';

const AMOUNTS = [1, 2, 5, 10, 20];
const REASONS = {
  award: ['boardReasonHelped', 'boardReasonSchool', 'boardReasonKind', 'boardReasonPolite'],
  deduct: ['boardReasonRule', 'boardReasonCorrection'],
} as const;

const ENTRY_LOOK: Record<BoardEntry['kind'], { icon: React.ReactNode; tone: Tone; key: string }> = {
  job: { icon: <CheckCircle2 />, tone: 'indigo', key: 'boardLogJobDone' },
  merit: { icon: <HandHeart />, tone: 'amber', key: 'boardLogMerit' },
  bonus: { icon: <Flame />, tone: 'red', key: 'boardLogBonus' },
  adjust: { icon: <Coins />, tone: 'purple', key: 'boardLogAdjust' },
  redeem: { icon: <Gift />, tone: 'green', key: 'boardLogRedeem' },
  declined: { icon: <X />, tone: 'gray', key: 'boardLogDeclined' },
};

const HEAT = [
  'bg-slate-200/80 dark:bg-white/[0.07]',
  'bg-emerald-200 dark:bg-emerald-900',
  'bg-emerald-400 dark:bg-emerald-700',
  'bg-emerald-600 dark:bg-emerald-500',
];
const heatLevel = (n: number) => (n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : 3);

export const BoardLedger: React.FC<BoardTabProps> = (props) => {
  const { board, kids, childId, onChildChange, t, lang, today, act } = props;
  const [filter, setFilter] = useState<string>(kids.length > 1 ? 'all' : childId);
  const [mode, setMode] = useState<'award' | 'deduct'>('award');
  const [amount, setAmount] = useState('5');
  const [customAmount, setCustomAmount] = useState(false);
  const [reason, setReason] = useState('');
  const [shown, setShown] = useState(30);

  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const pts = t('boardPts');
  const kidOf = (id: string) => kids.find((k) => k.id === id);
  const only = filter === 'all' ? undefined : filter;
  const days = heatmap(board.activity, today, 28, only);
  const activeDays = days.filter((d) => d.count > 0).length;
  const entries = board.activity.filter((e) => !only || e.childId === only);

  const value = Math.round(Number(amount));
  const valid = Number.isFinite(value) && value > 0 && value <= 1000 && reason.trim().length > 0;

  const submit = async () => {
    if (!valid) return;
    const points = mode === 'award' ? value : -value;
    if (mode === 'deduct') {
      const ok = await ask({
        title: t('boardDeductTitle').replace('{n}', String(value)).replace('{name}', kid.short),
        message: reason.trim(),
        confirm: t('boardDeduct'),
        cancel: t('cancel'),
        tone: 'destructive',
      });
      if (!ok) return;
    }
    const id = newId('a');
    act({ type: 'adjust', id, childId: kid.id, points, reason: reason.trim() });
    setReason('');
    toast(`${points > 0 ? '+' : '−'}${value} ${pts} · ${kid.short}`, 'info', { label: t('undo'), onClick: () => act({ type: 'revert', entryId: id }) });
  };

  const undo = async (e: BoardEntry) => {
    if (e.kind !== 'job' && e.kind !== 'merit' && e.kind !== 'adjust') return;
    const ok = await ask({
      title: t('boardUndoTitle'),
      message: `${pickText(lang, e.titleKh, e.titleEn)} · ${e.points > 0 ? '+' : ''}${e.points} ${pts}`,
      confirm: t('boardUndo'),
      cancel: t('cancel'),
      tone: 'destructive',
    });
    if (ok) act({ type: 'revert', entryId: e.id });
  };

  const dayLabel = (day: string) =>
    day === today
      ? t('today')
      : day === addDays(today, -1)
        ? t('boardYesterday')
        : new Date(`${day}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const time = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit' });
  const weekday = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'narrow' });

  // Group the log by day.
  const groups: { day: string; items: BoardEntry[] }[] = [];
  for (const e of entries.slice(0, shown)) {
    const day = boardDay(e.at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }

  const badgeKids = only ? kids.filter((k) => k.id === only) : kids;

  return (
    <div className="space-y-5">
      {kids.length > 1 && <ChildPicker kids={kids} value={filter} onChange={setFilter} allLabel={t('all')} />}

      <WeeklyMeeting {...props} />

      <Section title={t('boardAdjust')}>
        <Card className="!rounded-3xl">
          {kids.length > 1 && (
            <div className="mb-3">
              <ChildPicker kids={kids} value={kid.id} onChange={onChildChange} />
            </div>
          )}
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m);
              setReason('');
            }}
            options={[
              { value: 'award' as const, label: t('boardAward'), icon: <Plus /> },
              { value: 'deduct' as const, label: t('boardDeduct'), icon: <Minus /> },
            ]}
          />
          <p className="mt-4 mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('boardPoints')}</p>
          <div className="grid grid-cols-6 gap-2">
            {AMOUNTS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={!customAmount && String(a) === amount}
                onClick={() => {
                  setAmount(String(a));
                  setCustomAmount(false);
                }}
                className={`h-11 rounded-full text-body font-semibold tabular-nums transition active:scale-95 ${
                  !customAmount && String(a) === amount ? 'pop-sm bg-fill text-on-fill' : 'bg-slate-100 text-slate-700 dark:bg-white/[0.07] dark:text-slate-200'
                }`}
              >
                {a}
              </button>
            ))}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={1000}
              placeholder="…"
              value={customAmount ? amount : ''}
              onFocus={() => {
                if (!customAmount) setAmount('');
                setCustomAmount(true);
              }}
              onChange={(e) => setAmount(e.target.value)}
              aria-label={t('boardPoints')}
              className="h-11 w-full min-w-0 rounded-full bg-slate-100 dark:bg-white/[0.07] text-center text-base font-semibold tabular-nums text-slate-900 dark:text-white border border-transparent focus:outline-none focus:border-primary placeholder:text-slate-500"
            />
          </div>
          <p className="mt-4 mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('boardReason')}</p>
          <div className="flex flex-wrap gap-2 mb-3">
            {REASONS[mode].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setReason(t(key))}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full text-footnote font-semibold bg-tint-lavender text-ink dark:text-slate-100 active:scale-95 transition text-left"
              >
                {t(key)}
              </button>
            ))}
          </div>
          <Input
            value={reason}
            maxLength={200}
            placeholder={t('boardReasonPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
            aria-label={t('boardReason')}
          />
          <Button size="lg" className="w-full" variant={mode === 'deduct' ? 'danger' : 'primary'} disabled={!valid} onClick={submit}>
            {(mode === 'award' ? t('boardAwardTo') : t('boardDeductFrom'))
              .replace('{n}', Number.isFinite(value) ? String(value) : '0')
              .replace('{name}', kid.short)}
          </Button>
        </Card>
      </Section>

      <Section title={t('boardLast28')}>
        <Card className="!rounded-3xl">
          <div className="grid grid-cols-7 gap-1.5">
            {days.slice(0, 7).map((d) => (
              <span key={`h-${d.day}`} className="text-center text-caption text-slate-500 dark:text-slate-400" aria-hidden="true">
                {weekday(d.day)}
              </span>
            ))}
            {days.map((d) => (
              <span
                key={d.day}
                title={`${dayLabel(d.day)}: ${d.count}`}
                className={`aspect-square rounded-[6px] ${HEAT[heatLevel(d.count)]} ${d.day === today ? 'ring-2 ring-primary ring-offset-1 ring-offset-white dark:ring-offset-[#1e1b2b]' : ''}`}
              />
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 text-caption text-slate-500 dark:text-slate-400">
            <span>{t('boardActiveDays').replace('{n}', String(activeDays))}</span>
            <span className="flex items-center gap-1" aria-hidden="true">
              {t('boardLess')}
              {HEAT.map((c) => (
                <span key={c} className={`size-3 rounded-[3px] ${c}`} />
              ))}
              {t('boardMore')}
            </span>
          </div>
        </Card>
      </Section>

      <Section title={t('boardBadges')}>
        <div className="space-y-4">
          {badgeKids.map((k) => {
            const stats = childStats(board, k.id);
            return (
              <div key={k.id}>
                {badgeKids.length > 1 && <p className="px-1 mb-2 text-footnote font-semibold text-slate-600 dark:text-slate-300">{k.short}</p>}
                <div className="grid grid-cols-2 gap-2.5">
                  {BADGES.map((b, i) => {
                    const on = badgeUnlocked(b, stats);
                    return (
                      <div
                        key={b.id}
                        className={`relative rounded-3xl p-3.5 ${on ? 'pop-sm bg-raised' : 'bg-slate-100/80 dark:bg-white/[0.04] border border-dashed border-slate-300 dark:border-white/10'}`}
                      >
                        <IconTile icon={BADGE_ICONS[b.icon]} tone={on ? BADGE_TONES[i % BADGE_TONES.length] : 'gray'} className={on ? '' : 'opacity-60'} />
                        {on && <CheckCircle2 size={18} className="absolute top-3 right-3 text-emerald-500" aria-label={t('boardUnlocked')} />}
                        <p className={`mt-2 text-body font-semibold ${on ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                          {pickText(lang, b.titleKh, b.titleEn)}
                        </p>
                        <p className="mt-0.5 text-caption text-slate-500 dark:text-slate-400">{pickText(lang, b.descriptionKh, b.descriptionEn)}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {kids.length > 1 && <ChildPicker kids={kids} value={childId} onChange={onChildChange} />}
      <MemoryBook {...props} />

      <Section title={t('boardActivity')}>
        {groups.length === 0 ? (
          <div className="glass-panel rounded-3xl">
            <EmptyState icon={<Activity />} title={t('boardNoActivity')} message={t('boardNoActivityMsg')} />
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <div key={g.day}>
                <p className="px-1 mb-1.5 text-footnote font-semibold text-slate-500 dark:text-slate-400">{dayLabel(g.day)}</p>
                <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {g.items.map((e) => {
                    const look = ENTRY_LOOK[e.kind];
                    const k = kidOf(e.childId);
                    const revertable = e.kind === 'job' || e.kind === 'merit' || e.kind === 'adjust';
                    const body = (
                      <>
                        <span className="relative shrink-0">
                          <IconTile icon={look.icon} tone={look.tone} size="sm" />
                          {k && kids.length > 1 && (
                            <Avatar name={k.name} src={k.photoUrl} size={18} className="absolute -bottom-1 -right-1 ring-2 ring-white dark:ring-[#1e1b2b]" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-body text-slate-900 dark:text-white line-clamp-2">
                            {t(look.key).replace('{title}', pickText(lang, e.titleKh, e.titleEn))}
                          </span>
                          <span className="block text-footnote text-slate-500 dark:text-slate-400 truncate">
                            {[k?.short, time(e.at), e.by].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-body font-semibold tabular-nums ${
                            e.points > 0 ? 'text-emerald-600 dark:text-emerald-400' : e.points < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'
                          }`}
                        >
                          {e.points > 0 ? '+' : e.points < 0 ? '−' : ''}
                          {Math.abs(e.points)}
                        </span>
                      </>
                    );
                    return revertable ? (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => undo(e)}
                        className="w-full flex items-center gap-3 px-4 py-2.5 min-h-[60px] text-left active:bg-slate-100 dark:active:bg-white/5"
                      >
                        {body}
                      </button>
                    ) : (
                      <div key={e.id} className="flex items-center gap-3 px-4 py-2.5 min-h-[60px]">
                        {body}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {entries.length > shown && (
              <Button variant="outline" className="w-full" icon={<Sparkles />} onClick={() => setShown((n) => n + 50)}>
                {t('boardShowMore')}
              </Button>
            )}
            <p className="px-1 text-caption text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Award size={14} aria-hidden="true" /> {t('boardUndoHint')}
            </p>
          </div>
        )}
      </Section>
    </div>
  );
};
