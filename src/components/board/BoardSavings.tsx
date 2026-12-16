import { parseISODate } from '@shared/dates';
import { formatUsd, isRealDate } from '@shared/policy';
import { balanceOf, monthStatus, monthStreak, monthsCovered, neededPerMonth, plannedMonthly, targetOf } from '@shared/savings';
import { SAVINGS_KINDS, type SavingsGoal, type SavingsGoalWithEntries, type SavingsKind } from '@shared/schemas';
import { Check, Flame, GraduationCap, HandCoins, LifeBuoy, Minus, Pencil, PiggyBank, Plus, Star, Target, Trash2, Undo2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useSavings, useSavingsActions } from '../../hooks/useSavings';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import {
  Badge,
  Button,
  Card,
  Chip,
  DatePicker,
  EmptyState,
  IconTile,
  Input,
  List,
  ListRow,
  Modal,
  ProgressBar,
  Section,
  Select,
  Switch,
  TextArea,
  type Tone,
  uiLocale,
} from '../UI';
import type { BoardTabProps } from '../views/Board';
import { buzz, Celebration, CountUp, useCelebrate } from './motion';
import { newId } from './parts';

const date = (iso: string) => parseISODate(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

const KINDS: Record<SavingsKind, { icon: React.ReactNode; tone: Tone }> = {
  pay_first: { icon: <HandCoins />, tone: 'green' },
  emergency: { icon: <LifeBuoy />, tone: 'red' },
  education: { icon: <GraduationCap />, tone: 'indigo' },
  sinking: { icon: <Target />, tone: 'amber' },
  custom: { icon: <Star />, tone: 'purple' },
};

const SINKING_IDEAS = ['savSinkKhmerNewYear', 'savSinkPchumBen', 'savSinkSchool', 'savSinkHoliday', 'savSinkRepairs', 'savSinkInsurance'] as const;

interface GoalDraft {
  id: string;
  kind: SavingsKind;
  title: string;
  childId: string;
  target: string;
  /** Emergency funds: aim at months of spending ('months') or a fixed amount ('amount'). */
  aim: 'months' | 'amount';
  targetMonths: string;
  monthly: string;
  income: string;
  percent: string;
  paydayDay: string;
  dueDate: string;
  completedOn: string;
  remind: boolean;
  note: string;
}

const toDraft = (g: SavingsGoal): GoalDraft => ({
  id: g.id,
  kind: g.kind,
  title: g.title,
  childId: g.childId ?? '',
  target: g.target != null ? String(g.target) : '',
  aim: g.targetMonths ? 'months' : 'amount',
  targetMonths: String(g.targetMonths ?? 6),
  monthly: g.monthly != null ? String(g.monthly) : '',
  income: g.income != null ? String(g.income) : '',
  percent: g.percent != null ? String(g.percent) : '20',
  paydayDay: String(g.paydayDay ?? 1),
  dueDate: g.dueDate ?? '',
  completedOn: g.completedOn ?? '',
  remind: g.remind,
  note: g.note ?? '',
});

const blankDraft = (kind: SavingsKind, title: string, childId: string): GoalDraft => ({
  id: newId('sav'),
  kind,
  title,
  childId: kind === 'education' ? childId : '',
  target: '',
  aim: 'months',
  targetMonths: '6',
  monthly: '',
  income: '',
  percent: '20',
  paydayDay: '1',
  dueDate: '',
  completedOn: '',
  remind: true,
  note: '',
});

const positive = (v: string) => v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
const orNull = (v: string) => (positive(v) ? Number(v) : null);

/** Family Board → Plan → Savings: pay yourself first, an emergency fund, a child's education, sinking funds for known costs. */
export const BoardSavings: React.FC<BoardTabProps> = ({ kids, childId, t, today }) => {
  const query = useSavings();
  const actions = useSavingsActions();
  const [picking, setPicking] = useState(false);
  const [form, setForm] = useState<{ draft: GoalDraft; isNew: boolean } | null>(null);
  const [money, setMoney] = useState<{ goalId: string; mode: 'in' | 'out' } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [celebrate, fireCelebrate] = useCelebrate();

  if (!query.data) {
    return query.isError ? (
      <div className="glass-panel rounded-3xl">
        <EmptyState title={t('serverError')} message={query.error.message} action={<Button onClick={() => query.refetch()}>{t('retry')}</Button>} />
      </div>
    ) : (
      <div className="space-y-3" role="status" aria-label={t('loading')}>
        <div className="h-40 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
        <div className="h-32 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  const { goals, monthlySpending: spending } = query.data;
  const active = goals.filter((g) => !g.completedOn);
  const done = goals.filter((g) => g.completedOn);
  const open = goals.find((g) => g.id === openId) ?? null;
  const moneyGoal = goals.find((g) => g.id === money?.goalId) ?? null;

  const start = (kind: SavingsKind) => {
    setPicking(false);
    setForm({ isNew: true, draft: blankDraft(kind, t(`savKindTitle_${kind}`), childId || kids[0]?.id || '') });
  };

  // This month across every goal that has a plan, and what the emergency money would cover.
  const statuses = active.map((g) => monthStatus(g, g.entries, today));
  const planned = statuses.reduce((s, x) => s + x.planned, 0);
  const saved = statuses.reduce((s, x) => s + Math.min(x.saved, x.planned), 0);
  const total = active.reduce((s, g) => s + balanceOf(g.entries), 0);
  const emergency = active.filter((g) => g.kind === 'emergency').reduce((s, g) => s + balanceOf(g.entries), 0);
  const covers = emergency > 0 ? monthsCovered(emergency, spending) : null;

  const finish = async (g: SavingsGoalWithEntries, reopen: boolean) => {
    if (!reopen) {
      const ok = await ask({ title: t('savDoneTitle').replace('{name}', g.title), message: t('savDoneMsg'), confirm: t('planMarkDone'), cancel: t('cancel') });
      if (!ok) return;
    }
    const { entries: _entries, ...fields } = g;
    actions.save.mutate(
      { ...fields, completedOn: reopen ? null : today },
      {
        onSuccess: () => {
          if (!reopen) {
            toast(t('savDoneToast'));
            fireCelebrate();
            buzz([20, 40, 20]);
          }
          setOpenId(null);
        },
      },
    );
  };

  return (
    <div className="space-y-5">
      {active.length === 0 && done.length === 0 ? (
        <div className="space-y-4">
          <section className="hero-card sheen relative overflow-hidden rounded-3xl p-5">
            <div aria-hidden="true" className="absolute -right-10 -bottom-12 size-44 rounded-full bg-white/15" />
            <p className="relative flex items-center gap-1.5 text-footnote font-semibold opacity-80">
              <PiggyBank size={15} aria-hidden="true" /> {t('savHeroEyebrow')}
            </p>
            <h2 className="relative mt-1 text-title">{t('savHeroTitle')}</h2>
            <p className="relative mt-2 text-body opacity-90">{t('savHeroText')}</p>
          </section>
          <KindPicker t={t} onPick={start} />
        </div>
      ) : (
        <>
          <section className="hero-card sheen relative overflow-hidden rounded-3xl p-5">
            <div aria-hidden="true" className="absolute -right-10 -bottom-12 size-44 rounded-full bg-white/15" />
            <p className="relative flex items-center gap-1.5 text-footnote font-semibold opacity-80">
              <PiggyBank size={15} aria-hidden="true" /> {t('savTotal')}
            </p>
            <p className="relative mt-1 text-large-title tabular-nums leading-tight">
              <CountUp value={total} format={formatUsd} ms={1200} />
            </p>
            {planned > 0 && (
              <div className="relative mt-4">
                <div className="flex items-center justify-between text-footnote font-medium opacity-90">
                  <span>{t('savThisMonth')}</span>
                  <span className="tabular-nums">
                    {formatUsd(saved)} / {formatUsd(planned)}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-current bar-stripes transition-[width] duration-[1100ms] ease-out"
                    style={{ width: `${Math.min(100, (saved / planned) * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {covers !== null && <p className="relative mt-3 text-footnote font-medium opacity-90">{t('savCovers').replace('{n}', String(covers))}</p>}
          </section>

          <div className="stagger space-y-3">
            {active.map((g) => (
              <GoalCard
                key={g.id}
                goal={g}
                spending={spending}
                today={today}
                t={t}
                onAdd={() => setMoney({ goalId: g.id, mode: 'in' })}
                onOpen={() => setOpenId(g.id)}
              />
            ))}
          </div>

          <Button variant="outline" icon={<Plus />} className="w-full" onClick={() => setPicking(true)}>
            {t('savAdd')}
          </Button>

          {done.length > 0 && (
            <Section title={t('savCompleted')}>
              <List>
                {done.map((g) => (
                  <ListRow
                    key={g.id}
                    leading={<IconTile icon={<Check />} tone="green" size="sm" />}
                    title={g.title}
                    subtitle={`${t('planDoneOn').replace('{date}', date(g.completedOn ?? today))} · ${formatUsd(balanceOf(g.entries))}`}
                    trailing={
                      <Button variant="ghost" size="sm" icon={<Undo2 />} onClick={() => finish(g, true)}>
                        {t('planReopen')}
                      </Button>
                    }
                    onClick={() => setOpenId(g.id)}
                    chevron={false}
                  />
                ))}
              </List>
            </Section>
          )}
        </>
      )}

      <Celebration show={celebrate} />

      <Modal isOpen={picking} onClose={() => setPicking(false)} title={t('savAdd')}>
        <KindPicker t={t} onPick={start} />
      </Modal>

      {form && (
        <GoalForm
          key={form.draft.id}
          initial={form.draft}
          isNew={form.isNew}
          kids={kids}
          spending={spending}
          balance={balanceOf(goals.find((g) => g.id === form.draft.id)?.entries ?? [])}
          today={today}
          t={t}
          saving={actions.save.isPending}
          onClose={() => setForm(null)}
          onSave={(goal) =>
            actions.save.mutate(goal, {
              onSuccess: () => {
                toast(t('savSaved'));
                setForm(null);
              },
            })
          }
          onDelete={async () => {
            const ok = await ask({
              title: t('savDeleteTitle').replace('{name}', form.draft.title),
              message: t('savDeleteMsg'),
              confirm: t('delete'),
              cancel: t('cancel'),
              tone: 'destructive',
            });
            if (!ok) return;
            actions.remove.mutate(form.draft.id, {
              onSuccess: () => {
                setForm(null);
                setOpenId(null);
              },
            });
          }}
        />
      )}

      {moneyGoal && money && (
        <MoneySheet
          goal={moneyGoal}
          mode={money.mode}
          today={today}
          t={t}
          saving={actions.add.isPending}
          onClose={() => setMoney(null)}
          onSave={(input) => {
            const before = moneyGoal;
            actions.add.mutate(
              { goalId: before.id, entryId: newId('ent'), input },
              {
                onSuccess: (doc) => {
                  const after = doc.goals.find((g) => g.id === before.id);
                  setMoney(null);
                  if (!after || money.mode === 'out') return toast(t('savTookOut'));
                  const target = targetOf(after, doc.monthlySpending);
                  const reached = !!target && balanceOf(after.entries) >= target && balanceOf(before.entries) < target;
                  const paid = monthStatus(after, after.entries, today).state === 'paid' && monthStatus(before, before.entries, today).state !== 'paid';
                  toast(reached ? t('savReached') : paid ? t('savPaidMonth') : t('savSaved'));
                  if (reached || paid) {
                    fireCelebrate();
                    buzz([20, 40, 20]);
                  }
                },
              },
            );
          }}
        />
      )}

      {open && (
        <Modal isOpen onClose={() => setOpenId(null)} size="lg" title={open.title}>
          <GoalDetail
            goal={open}
            spending={spending}
            today={today}
            t={t}
            onTakeOut={() => {
              setOpenId(null);
              setMoney({ goalId: open.id, mode: 'out' });
            }}
            onEdit={() => {
              setOpenId(null);
              setForm({ draft: toDraft(open), isNew: false });
            }}
            onDone={() => finish(open, !!open.completedOn)}
            onUndo={async (entryId, label) => {
              const ok = await ask({ title: t('savUndoTitle'), message: label, confirm: t('planUndo'), cancel: t('cancel'), tone: 'destructive' });
              if (ok) actions.undo.mutate({ goalId: open.id, entryId });
            }}
          />
        </Modal>
      )}
    </div>
  );
};

// ---------- what to start ----------

const KindPicker: React.FC<{ t: BoardTabProps['t']; onPick: (kind: SavingsKind) => void }> = ({ t, onPick }) => (
  <div className="space-y-2.5">
    {SAVINGS_KINDS.map((kind) => (
      <button
        key={kind}
        type="button"
        onClick={() => onPick(kind)}
        className="pop w-full flex items-center gap-3 rounded-2xl bg-raised p-3.5 text-left active:scale-[0.99] transition"
      >
        <IconTile icon={KINDS[kind].icon} tone={KINDS[kind].tone} size="lg" />
        <span className="min-w-0 flex-1">
          <span className="block text-headline text-slate-900 dark:text-white">{t(`savKindTitle_${kind}`)}</span>
          <span className="block text-footnote text-slate-500 dark:text-slate-400">{t(`savKindText_${kind}`)}</span>
        </span>
        <Plus size={18} className="shrink-0 text-slate-500" aria-hidden="true" />
      </button>
    ))}
  </div>
);

// ---------- one goal ----------

/** Everything the screens say about a goal, worked out in one place. */
const describe = (g: SavingsGoalWithEntries, spending: number | null, today: string) => {
  const balance = balanceOf(g.entries);
  const target = targetOf(g, spending);
  return {
    balance,
    target,
    pct: target ? Math.min(100, (balance / target) * 100) : null,
    status: monthStatus(g, g.entries, today),
    streak: monthStreak(g, g.entries, today),
    need: neededPerMonth(target, balance, g.dueDate, today),
    covers: g.kind === 'emergency' ? monthsCovered(balance, spending) : null,
  };
};

const StatusChip: React.FC<{ goal: SavingsGoalWithEntries; today: string; spending: number | null; t: BoardTabProps['t'] }> = ({
  goal,
  today,
  spending,
  t,
}) => {
  const { status } = describe(goal, spending, today);
  const left = formatUsd(Math.max(0, status.planned - status.saved));
  if (status.state === 'none') return null;
  if (status.state === 'paid')
    return (
      <Badge color="green">
        <Check /> {t('savMonthPaid')}
      </Badge>
    );
  if (status.state === 'late') return <Badge color="red">{t('savMonthLate').replace('{amount}', left)}</Badge>;
  if (status.state === 'due') return <Badge color="orange">{t('savMonthDue').replace('{amount}', left)}</Badge>;
  return <Badge color="gray">{t('savPaydayDay').replace('{d}', String(status.paydayDay))}</Badge>;
};

const GoalCard: React.FC<{
  goal: SavingsGoalWithEntries;
  spending: number | null;
  today: string;
  t: BoardTabProps['t'];
  onAdd: () => void;
  onOpen: () => void;
}> = ({ goal, spending, today, t, onAdd, onOpen }) => {
  const d = describe(goal, spending, today);
  const kind = KINDS[goal.kind];
  return (
    <Card className="!rounded-3xl">
      <button type="button" onClick={onOpen} className="w-full flex items-start gap-3 text-left">
        <IconTile icon={kind.icon} tone={kind.tone} size="lg" />
        <span className="min-w-0 flex-1">
          <span className="block text-headline text-slate-900 dark:text-white truncate">{goal.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <StatusChip goal={goal} today={today} spending={spending} t={t} />
            {d.streak > 1 && (
              <Badge color="orange">
                <Flame className="flame" /> {t('savStreak').replace('{n}', String(d.streak))}
              </Badge>
            )}
          </span>
        </span>
      </button>

      <div className="mt-4 flex items-end justify-between gap-3">
        <p className="text-title tabular-nums text-slate-900 dark:text-white">
          <CountUp value={d.balance} format={formatUsd} />
        </p>
        {d.target ? (
          <p className="text-footnote text-slate-500 dark:text-slate-400 text-right">
            {goal.kind === 'emergency' && goal.targetMonths
              ? t('savOfMonths').replace('{amount}', formatUsd(d.target)).replace('{n}', String(goal.targetMonths))
              : t('savOf').replace('{amount}', formatUsd(d.target))}
          </p>
        ) : null}
      </div>
      {d.pct !== null && <ProgressBar grow className="mt-2" value={d.pct} tone="green" label={goal.title} />}

      {d.covers !== null && <p className="mt-2 text-footnote text-slate-600 dark:text-slate-300">{t('savCoversOne').replace('{n}', String(d.covers))}</p>}
      {goal.kind === 'emergency' && goal.targetMonths && spending === null && (
        <p className="mt-2 text-footnote text-amber-700 dark:text-amber-300">{t('savNoSpending')}</p>
      )}
      {d.need !== null && goal.dueDate && (
        <p className="mt-2 text-footnote text-slate-600 dark:text-slate-300">
          {t('savNeed').replace('{amount}', formatUsd(d.need)).replace('{date}', date(goal.dueDate))}
        </p>
      )}

      <Button className="mt-4 w-full" icon={<Plus />} onClick={onAdd}>
        {t('savAddMoney')}
      </Button>
    </Card>
  );
};

const GoalDetail: React.FC<{
  goal: SavingsGoalWithEntries;
  spending: number | null;
  today: string;
  t: BoardTabProps['t'];
  onTakeOut: () => void;
  onEdit: () => void;
  onDone: () => void;
  onUndo: (entryId: string, label: string) => void;
}> = ({ goal, spending, today, t, onTakeOut, onEdit, onDone, onUndo }) => {
  const d = describe(goal, spending, today);
  const entries = [...goal.entries].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <p className="text-large-title tabular-nums text-slate-900 dark:text-white">{formatUsd(d.balance)}</p>
        {d.target ? <p className="text-footnote text-slate-500 dark:text-slate-400">{t('savOf').replace('{amount}', formatUsd(d.target))}</p> : null}
      </div>
      {d.pct !== null && <ProgressBar value={d.pct} tone="green" label={goal.title} />}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" icon={<Minus />} disabled={d.balance <= 0 || !!goal.completedOn} onClick={onTakeOut}>
          {t('savTakeOut')}
        </Button>
        <Button variant="outline" icon={<Pencil />} onClick={onEdit}>
          {t('edit')}
        </Button>
      </div>
      <Button variant={goal.completedOn ? 'outline' : 'secondary'} className="w-full" icon={goal.completedOn ? <Undo2 /> : <Check />} onClick={onDone}>
        {goal.completedOn ? t('planReopen') : t('planMarkDone')}
      </Button>
      <p className="text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('savHistory')}</p>
      {entries.length === 0 ? (
        <p className="text-footnote text-slate-500 dark:text-slate-400">{t('savNoEntries')}</p>
      ) : (
        <List>
          {entries.map((e) => (
            <ListRow
              key={e.id}
              leading={<IconTile icon={e.amount > 0 ? <Plus /> : <Minus />} tone={e.amount > 0 ? 'green' : 'red'} size="sm" />}
              title={`${e.amount > 0 ? '+' : '−'}${formatUsd(Math.abs(e.amount))}`}
              subtitle={[date(e.date), e.by ?? '', e.note ?? ''].filter(Boolean).join(' · ')}
              onClick={() => onUndo(e.id, `${date(e.date)} · ${e.amount > 0 ? '+' : '−'}${formatUsd(Math.abs(e.amount))}`)}
              chevron={false}
            />
          ))}
        </List>
      )}
      <p className="text-caption text-slate-500 dark:text-slate-400">{t('savUndoHint')}</p>
    </div>
  );
};

// ---------- putting money in or taking it out ----------

const MoneySheet: React.FC<{
  goal: SavingsGoalWithEntries;
  mode: 'in' | 'out';
  today: string;
  t: BoardTabProps['t'];
  saving: boolean;
  onClose: () => void;
  onSave: (input: { date: string; amount: number; note: string | null }) => void;
}> = ({ goal, mode, today, t, saving, onClose, onSave }) => {
  const balance = balanceOf(goal.entries);
  const status = monthStatus(goal, goal.entries, today);
  const left = Math.max(0, status.planned - status.saved);
  const [amount, setAmount] = useState(mode === 'in' && left > 0 ? String(left) : '');
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  const out = mode === 'out';
  const tooMuch = out && Number(amount) > balance;
  const valid = positive(amount) && !tooMuch && isRealDate(day) && day <= today;
  const chips = out ? [] : [left, status.planned].filter((v, i, all) => v > 0 && all.indexOf(v) === i);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={out ? t('savTakeOut') : t('savAddMoney')}
      footer={
        <Button
          size="lg"
          className="w-full"
          disabled={!valid || saving}
          onClick={() => onSave({ date: day, amount: out ? -Number(amount) : Number(amount), note: note.trim() || null })}
        >
          {out ? t('savTakeOut') : t('savAddMoney')}
        </Button>
      }
    >
      <p className="mb-4 text-body font-semibold text-slate-900 dark:text-white">
        {goal.title} · {formatUsd(balance)}
      </p>
      <Input
        label={t('planAmount')}
        inputMode="decimal"
        value={amount}
        autoFocus
        onChange={(e) => setAmount(e.target.value)}
        error={amount && !positive(amount) ? t('planErrNumber') : tooMuch ? t('savErrTooMuch') : undefined}
      />
      {chips.length > 0 && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2">
          {chips.map((v) => (
            <Chip key={v} selected={Number(amount) === v} onClick={() => setAmount(String(v))}>
              {formatUsd(v)}
            </Chip>
          ))}
        </div>
      )}
      <DatePicker label={t('savDate')} value={day} onChange={(e) => setDay(e.target.value)} error={day > today ? t('planErrDate') : undefined} />
      <Input label={t('savNote')} value={note} maxLength={200} placeholder={out ? t('savNoteOut') : ''} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
};

// ---------- adding and editing a goal ----------

const PERCENTS = ['10', '15', '20', '30'];
const MONTHS = ['3', '6', '9', '12'];
const DAYS = Array.from({ length: 28 }, (_, i) => String(i + 1));

const GoalForm: React.FC<{
  initial: GoalDraft;
  isNew: boolean;
  kids: BoardTabProps['kids'];
  spending: number | null;
  balance: number;
  today: string;
  t: BoardTabProps['t'];
  saving: boolean;
  onClose: () => void;
  onSave: (goal: SavingsGoal) => void;
  onDelete: () => void;
}> = ({ initial, isNew, kids, spending, balance, today, t, saving, onClose, onSave, onDelete }) => {
  const [d, setD] = useState(initial);
  const set = <K extends keyof GoalDraft>(key: K, value: GoalDraft[K]) => setD((prev) => ({ ...prev, [key]: value }));
  const kind = d.kind;

  const monthsMode = kind === 'emergency' && d.aim === 'months' && spending !== null;
  const monthlyFromIncome =
    positive(d.income) && positive(d.percent) ? plannedMonthly({ kind: 'pay_first', income: Number(d.income), percent: Number(d.percent), monthly: null }) : 0;
  const target = monthsMode ? Number(d.targetMonths) * (spending ?? 0) : orNull(d.target);
  const need = kind === 'sinking' && d.dueDate && isRealDate(d.dueDate) ? neededPerMonth(target, balance, d.dueDate, today) : null;
  const hasPlan = kind === 'pay_first' || positive(d.monthly);

  const errors = {
    title: d.title.trim() ? undefined : t('planErrName'),
    income: kind === 'pay_first' && !positive(d.income) ? t('planErrNumber') : undefined,
    percent: kind === 'pay_first' && !(positive(d.percent) && Number(d.percent) <= 100) ? t('planErrNumber') : undefined,
    target: (kind === 'education' || kind === 'sinking' || (kind === 'emergency' && !monthsMode)) && !positive(d.target) ? t('planErrNumber') : undefined,
    dueDate:
      kind === 'sinking' && !(isRealDate(d.dueDate) && d.dueDate > today)
        ? t('planErrDate')
        : d.dueDate && !isRealDate(d.dueDate)
          ? t('planErrDate')
          : undefined,
    monthly: d.monthly && !positive(d.monthly) ? t('planErrNumber') : undefined,
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = () => {
    if (!valid) return;
    onSave({
      id: d.id,
      kind,
      title: d.title.trim(),
      childId: d.childId || null,
      target: monthsMode ? null : orNull(d.target),
      targetMonths: monthsMode ? Number(d.targetMonths) : null,
      monthly: kind === 'pay_first' ? null : orNull(d.monthly),
      income: kind === 'pay_first' ? Number(d.income) : null,
      percent: kind === 'pay_first' ? Number(d.percent) : null,
      paydayDay: hasPlan ? Number(d.paydayDay) : null,
      dueDate: d.dueDate || null,
      completedOn: d.completedOn || null,
      remind: d.remind,
      note: d.note.trim() || null,
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={isNew ? t(`savKindTitle_${kind}`) : t('edit')}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" size="lg" icon={<Trash2 />} onClick={onDelete}>
              {t('delete')}
            </Button>
          )}
          <Button size="lg" className="flex-1" disabled={!valid || saving} onClick={submit}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-footnote text-slate-500 dark:text-slate-400">{t(`savKindText_${kind}`)}</p>

      <Input label={t('planFieldTitle')} value={d.title} maxLength={120} error={errors.title} onChange={(e) => set('title', e.target.value)} />
      {kind === 'sinking' && isNew && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2">
          {SINKING_IDEAS.map((k) => (
            <Chip key={k} selected={d.title === t(k)} onClick={() => set('title', t(k))}>
              {t(k)}
            </Chip>
          ))}
        </div>
      )}

      {kind === 'pay_first' && (
        <>
          <Input
            label={t('savIncome')}
            inputMode="decimal"
            value={d.income}
            error={d.income ? errors.income : undefined}
            onChange={(e) => set('income', e.target.value)}
          />
          <p className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-2">{t('savPercent')}</p>
          <div className="mb-2 flex flex-wrap gap-2">
            {PERCENTS.map((p) => (
              <Chip key={p} selected={d.percent === p} onClick={() => set('percent', p)}>
                {p}%
              </Chip>
            ))}
          </div>
          <Input inputMode="decimal" value={d.percent} error={errors.percent} onChange={(e) => set('percent', e.target.value)} />
          <p className="-mt-2 mb-4 px-1 text-footnote text-slate-500 dark:text-slate-400">{t('savPercentHint')}</p>
          {monthlyFromIncome > 0 && (
            <Card tone="mint" className="!rounded-2xl mb-4">
              <p className="text-footnote text-ink/70 dark:text-slate-300">{t('savEveryMonth')}</p>
              <p className="text-title tabular-nums text-ink dark:text-white">{formatUsd(monthlyFromIncome)}</p>
              <p className="mt-1 text-footnote text-ink/70 dark:text-slate-300">{t('savAYear').replace('{amount}', formatUsd(monthlyFromIncome * 12))}</p>
            </Card>
          )}
        </>
      )}

      {kind === 'emergency' && (
        <>
          {spending !== null && (
            <>
              <p className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-2">{t('savAim')}</p>
              <div className="mb-2 flex flex-wrap gap-2">
                {MONTHS.map((m) => (
                  <Chip
                    key={m}
                    selected={d.aim === 'months' && d.targetMonths === m}
                    onClick={() => {
                      set('aim', 'months');
                      set('targetMonths', m);
                    }}
                  >
                    {t('savMonthsChip').replace('{n}', m)}
                  </Chip>
                ))}
                <Chip selected={d.aim === 'amount'} onClick={() => set('aim', 'amount')}>
                  {t('savFixedAmount')}
                </Chip>
              </div>
              {monthsMode && (
                <Card tone="sky" className="!rounded-2xl mb-4">
                  <p className="text-footnote text-ink/70 dark:text-slate-300">{t('savSpendsLine').replace('{amount}', formatUsd(spending))}</p>
                  <p className="text-title tabular-nums text-ink dark:text-white">{formatUsd(target ?? 0)}</p>
                </Card>
              )}
            </>
          )}
          {spending === null && <p className="mb-3 px-1 text-footnote text-amber-700 dark:text-amber-300">{t('savNoSpending')}</p>}
        </>
      )}

      {((kind === 'emergency' && !monthsMode) || kind === 'education' || kind === 'sinking' || kind === 'custom') && (
        <Input
          label={t('savTarget')}
          inputMode="decimal"
          value={d.target}
          error={d.target || kind !== 'custom' ? errors.target : undefined}
          onChange={(e) => set('target', e.target.value)}
        />
      )}

      {kind === 'education' && (
        <Select
          label={t('planFieldChild')}
          value={d.childId}
          onChange={(e) => set('childId', e.target.value)}
          options={[{ value: '', label: t('planFieldNoChild') }, ...kids.map((k) => ({ value: k.id, label: k.name }))]}
        />
      )}

      {(kind === 'education' || kind === 'sinking' || kind === 'custom') && (
        <DatePicker
          label={kind === 'sinking' ? t('savDueDate') : t('savDueDateOptional')}
          value={d.dueDate}
          error={errors.dueDate}
          onChange={(e) => set('dueDate', e.target.value)}
        />
      )}
      {need !== null && (
        <Card tone="mint" className="!rounded-2xl mb-4">
          <p className="text-footnote text-ink/70 dark:text-slate-300">{t('savNeedLine')}</p>
          <p className="text-title tabular-nums text-ink dark:text-white">{formatUsd(need)}</p>
        </Card>
      )}

      {kind !== 'pay_first' && (
        <Input
          label={t('savMonthly')}
          inputMode="decimal"
          value={d.monthly}
          placeholder={need ? String(need) : ''}
          error={errors.monthly}
          onChange={(e) => set('monthly', e.target.value)}
        />
      )}
      {hasPlan && (
        <Select
          label={t('savPayday')}
          value={d.paydayDay}
          onChange={(e) => set('paydayDay', e.target.value)}
          options={DAYS.map((v) => ({ value: v, label: t('savDayOfMonth').replace('{d}', v) }))}
        />
      )}

      <TextArea label={t('planFieldNotes')} value={d.note} maxLength={500} onChange={(e) => set('note', e.target.value)} />
      {hasPlan && (
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-body font-medium text-slate-900 dark:text-white">{t('savRemind')}</p>
          <Switch checked={d.remind} onChange={(v) => set('remind', v)} label={t('savRemind')} />
        </div>
      )}
    </Modal>
  );
};
