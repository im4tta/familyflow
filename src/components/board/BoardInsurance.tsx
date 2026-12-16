import { jobsForPhase, PHASE_STARTS } from '@shared/board';
import { parseISODate } from '@shared/dates';
import { daysBetween, formatUsd, isRealDate, paidTotal, payoutDateOf, remainingDues, spanBetween } from '@shared/policy';
import type { Policy, PolicyWithPayments } from '@shared/schemas';
import { Bell, BellOff, CalendarClock, Check, Pencil, Plus, ShieldCheck, Trash2, Trophy, Undo2, Wallet } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { type PolicyView, policyViews, usePolicies, usePolicyActions } from '../../hooks/usePolicies';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import {
  Button,
  Card,
  DatePicker,
  EmptyState,
  IconTile,
  InfoList,
  Input,
  List,
  ListRow,
  Modal,
  Section,
  Select,
  StatTile,
  Switch,
  TextArea,
  uiLocale,
} from '../UI';
import type { BoardTabProps } from '../views/Board';
import { buzz, Celebration, CountUp, useCelebrate } from './motion';
import { PolicyExtras } from './PolicyExtras';
import { type BoardChild, ChildPicker, GoalRing, newId } from './parts';
import { dueLabel } from './policyText';

const date = (iso: string) => parseISODate(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const span = (t: BoardTabProps['t'], from: string, to: string) => {
  const s = spanBetween(from, to);
  return t('planSpan').replace('{y}', String(s.years)).replace('{m}', String(s.months)).replace('{d}', String(s.days));
};
/** The age in whole years on a day, or null when the birthday is unknown. */
const ageOn = (dob: string | undefined, day: string): number | null => {
  if (!dob) return null;
  const s = spanBetween(dob, day);
  return s.years;
};

/** The journey ends at 15, the age the family is building towards. */
const JOURNEY_END_AGE = 15;

interface PolicyDraft {
  id: string;
  title: string;
  provider: string;
  policyNumber: string;
  childId: string;
  premium: string;
  intervalMonths: string;
  firstDueDate: string;
  lastDueDate: string;
  payoutAmount: string;
  payoutAge: string;
  payoutDate: string;
  notes: string;
  callNotes: string;
  payerUsername: string;
  backupAfterDays: string;
  completedOn: string;
  remind: boolean;
}

/** A policy as the form edits it, back to what the API takes. */
const fieldsOf = (p: PolicyWithPayments): Policy => {
  const { payments: _payments, attachments: _attachments, ...fields } = p;
  return fields;
};

const toDraft = (p: Policy): PolicyDraft => ({
  id: p.id,
  title: p.title,
  provider: p.provider ?? '',
  policyNumber: p.policyNumber ?? '',
  childId: p.childId ?? '',
  premium: String(p.premium),
  intervalMonths: String(p.intervalMonths),
  firstDueDate: p.firstDueDate,
  lastDueDate: p.lastDueDate ?? '',
  payoutAmount: p.payoutAmount != null ? String(p.payoutAmount) : '',
  payoutAge: p.payoutAge != null ? String(p.payoutAge) : '',
  payoutDate: p.payoutDate ?? '',
  notes: p.notes ?? '',
  callNotes: p.callNotes ?? '',
  payerUsername: p.payerUsername ?? '',
  backupAfterDays: String(p.backupAfterDays ?? 3),
  completedOn: p.completedOn ?? '',
  remind: p.remind,
});

const positive = (v: string) => Number.isFinite(Number(v)) && Number(v) > 0 && v.trim() !== '';

/** Family Board → Plan: the insurance that pays into the child's future, and the years ahead. */
export const BoardInsurance: React.FC<BoardTabProps> = ({ board, kids, childId, onChildChange, accounts, t, today }) => {
  const query = usePolicies();
  const actions = usePolicyActions();
  const views = policyViews(query.data?.policies, today);
  const live = views.filter((v) => !v.policy.completedOn);
  const finished = views.filter((v) => v.policy.completedOn);
  const [editing, setEditing] = useState<{ draft: PolicyDraft; isNew: boolean } | null>(null);
  const [paying, setPaying] = useState<PolicyView | null>(null);
  const [celebrate, fireCelebrate] = useCelebrate();
  const [justPaid, setJustPaid] = useState<string | null>(null);
  const kid = kids.find((k) => k.id === childId) ?? kids[0];

  const newPolicy = () =>
    setEditing({
      isNew: true,
      draft: {
        id: newId('pol'),
        title: '',
        provider: '',
        policyNumber: '',
        childId: kid.id,
        premium: '',
        intervalMonths: '6',
        firstDueDate: today,
        lastDueDate: '',
        payoutAmount: '',
        payoutAge: String(JOURNEY_END_AGE),
        payoutDate: '',
        notes: '',
        callNotes: '',
        payerUsername: '',
        backupAfterDays: '3',
        completedOn: '',
        remind: true,
      },
    });

  const markDone = async (v: PolicyView, reopen: boolean) => {
    if (!reopen) {
      const ok = await ask({
        title: t('planDoneTitle').replace('{name}', v.policy.title),
        message: t('planDoneMsg'),
        confirm: t('planMarkDone'),
        cancel: t('cancel'),
      });
      if (!ok) return;
    }
    actions.save.mutate(
      { ...fieldsOf(v.policy), completedOn: reopen ? null : today },
      {
        onSuccess: () => {
          if (reopen) return;
          toast(t('planDoneToast'));
          fireCelebrate();
          buzz([20, 40, 20]);
        },
      },
    );
  };

  if (!query.data) {
    return query.isError ? (
      <div className="glass-panel rounded-3xl">
        <EmptyState title={t('serverError')} message={query.error.message} action={<Button onClick={() => query.refetch()}>{t('retry')}</Button>} />
      </div>
    ) : (
      <div className="space-y-3" role="status" aria-label={t('loading')}>
        <div className="h-44 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
        <div className="h-32 rounded-3xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {views.length === 0 ? (
        <div className="glass-panel rounded-3xl">
          <EmptyState icon={<ShieldCheck />} title={t('planNone')} message={t('planNoneMsg')} action={<Button onClick={newPolicy}>{t('planAdd')}</Button>} />
        </div>
      ) : (
        live.map((v) => (
          <PolicyCard
            key={v.policy.id}
            view={v}
            justPaid={justPaid}
            kids={kids}
            t={t}
            today={today}
            actions={actions}
            onDone={() => markDone(v, false)}
            onPay={() => setPaying(v)}
            onEdit={() => setEditing({ draft: toDraft(v.policy), isNew: false })}
            onUndo={async (dueDate) => {
              const ok = await ask({
                title: t('planUndoTitle'),
                message: `${v.policy.title} · ${date(dueDate)}. ${t('planUndoMsg')}`,
                confirm: t('planUndo'),
                cancel: t('cancel'),
                tone: 'destructive',
              });
              if (ok) actions.undo.mutate({ policyId: v.policy.id, dueDate });
            }}
          />
        ))
      )}

      {views.length > 0 && (
        <Button variant="outline" icon={<Plus />} className="w-full" onClick={newPolicy}>
          {t('planAdd')}
        </Button>
      )}

      {finished.length > 0 && (
        <Section title={t('planCompleted')}>
          <List>
            {finished.map((v) => (
              <ListRow
                key={v.policy.id}
                leading={<IconTile icon={<Check />} tone="green" size="sm" />}
                title={v.policy.title}
                subtitle={`${t('planDoneOn').replace('{date}', date(v.policy.completedOn ?? today))} · ${formatUsd(paidTotal(v.policy.payments))}`}
                trailing={
                  <Button variant="ghost" size="sm" icon={<Undo2 />} onClick={() => markDone(v, true)}>
                    {t('planReopen')}
                  </Button>
                }
                onClick={() => setEditing({ draft: toDraft(v.policy), isNew: false })}
                chevron={false}
              />
            ))}
          </List>
        </Section>
      )}

      <Journey
        board={board}
        kids={kids}
        kid={kid}
        childId={childId}
        onChildChange={onChildChange}
        t={t}
        today={today}
        policies={query.data.policies.filter((p) => !p.completedOn)}
      />

      <Celebration show={celebrate} />

      {paying && (
        <PaySheet
          view={paying}
          t={t}
          today={today}
          saving={actions.pay.isPending}
          onClose={() => setPaying(null)}
          onSave={(dueDate, input) =>
            actions.pay.mutate(
              { policyId: paying.policy.id, dueDate, input },
              {
                onSuccess: () => {
                  toast(t('planRecorded'));
                  setPaying(null);
                  setJustPaid(dueDate);
                  fireCelebrate();
                  buzz([20, 40, 20]);
                },
              },
            )
          }
        />
      )}

      {editing && (
        <PolicyForm
          key={editing.draft.id}
          initial={editing.draft}
          isNew={editing.isNew}
          kids={kids}
          accounts={accounts}
          t={t}
          saving={actions.save.isPending}
          onClose={() => setEditing(null)}
          onSave={(policy) =>
            actions.save.mutate(policy, {
              onSuccess: () => {
                toast(t('planSaved'));
                setEditing(null);
              },
            })
          }
          onDelete={async () => {
            const ok = await ask({
              title: t('planDeleteTitle').replace('{name}', editing.draft.title),
              message: t('planDeleteMsg'),
              confirm: t('delete'),
              cancel: t('cancel'),
              tone: 'destructive',
            });
            if (!ok) return;
            actions.remove.mutate(editing.draft.id, { onSuccess: () => setEditing(null) });
          }}
        />
      )}
    </div>
  );
};

// ---------- one policy ----------

const PolicyCard: React.FC<{
  view: PolicyView;
  /** The premium date just recorded as paid, whose row lands with a stamp. */
  justPaid: string | null;
  kids: BoardChild[];
  t: BoardTabProps['t'];
  today: string;
  actions: ReturnType<typeof usePolicyActions>;
  onDone: () => void;
  onPay: () => void;
  onEdit: () => void;
  onUndo: (dueDate: string) => void;
}> = ({ view, justPaid, kids, t, today, actions, onDone, onPay, onEdit, onUndo }) => {
  const { policy, status } = view;
  const kid = kids.find((k) => k.id === policy.childId);
  const payout = payoutDateOf(policy, kid?.dateOfBirth);
  const paidSoFar = paidTotal(policy.payments);
  const left = remainingDues(policy, policy.payments);
  const history = [...policy.payments].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const late = status.state === 'overdue';
  const tone = late ? 'rose' : status.state === 'complete' ? 'mint' : (status.focusDays ?? 99) <= 30 ? 'lavender' : 'sky';

  // How far the child is along the way to the payout, for the ring.
  const total = kid?.dateOfBirth && payout ? daysBetween(kid.dateOfBirth, payout) : 0;
  const gone = kid?.dateOfBirth ? daysBetween(kid.dateOfBirth, today) : 0;
  const pct = total > 0 ? Math.max(0, Math.min(100, (gone / total) * 100)) : 0;
  const name = kid?.short ?? '';

  return (
    <section className="stagger space-y-3">
      <div className="hero-card sheen relative overflow-hidden rounded-3xl p-5">
        <div aria-hidden="true" className="absolute -right-10 -bottom-12 size-44 rounded-full bg-white/15" />
        <div className="relative flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-footnote font-semibold opacity-80">
              <ShieldCheck size={15} aria-hidden="true" /> {name ? t('planFundTitle').replace('{name}', name) : policy.provider || t('boardTabPlan')}
            </p>
            <h2 className="mt-1 text-title line-clamp-2">{policy.title}</h2>
            {policy.payoutAmount ? (
              <p className="mt-2 text-large-title tabular-nums leading-tight">
                <CountUp value={policy.payoutAmount} format={formatUsd} ms={1400} />
              </p>
            ) : null}
            {policy.payoutAmount && policy.payoutAge ? (
              <p className="text-footnote font-medium opacity-85">{t('planPayoutAt').replace('{age}', String(policy.payoutAge))}</p>
            ) : null}
          </div>
          {payout && total > 0 && (
            <GoalRing pct={pct}>
              <span className="text-title">{ageOn(kid?.dateOfBirth, today) ?? 0}</span>
              <span className="text-caption font-medium opacity-80 max-w-[64px] text-center leading-tight">
                {t('planOfYears').replace('{n}', String(policy.payoutAge ?? JOURNEY_END_AGE))}
              </span>
            </GoalRing>
          )}
        </div>
        {payout && (
          <p className="relative mt-4 text-footnote font-medium opacity-90">
            {policy.payoutAge ? t('planTurns').replace('{age}', String(policy.payoutAge)).replace('{date}', date(payout)) : date(payout)}
            {payout > today ? ` · ${t('planToGo').replace('{span}', span(t, today, payout))}` : ''}
          </p>
        )}
      </div>

      <Card tone={tone} className="!rounded-3xl">
        <div className="flex items-start gap-3">
          <IconTile icon={status.state === 'complete' ? <Check /> : <CalendarClock />} tone={late ? 'red' : 'primary'} />
          <div key={status.focus ?? 'done'} className="view-enter min-w-0 flex-1">
            <p className="text-footnote text-ink/70 dark:text-slate-300">{t('planNext')}</p>
            {status.focus ? (
              <>
                <p className="text-title text-ink dark:text-white">{date(status.focus)}</p>
                <p className={`text-body font-semibold ${late ? 'text-rose-700 dark:text-rose-300' : 'text-ink/80 dark:text-slate-200'}`}>
                  {dueLabel(t, status.focusDays ?? 0)}
                </p>
                {status.overdue.length > 1 && (
                  <p className="mt-0.5 text-footnote text-rose-700 dark:text-rose-300">{t('planBehind').replace('{n}', String(status.overdue.length))}</p>
                )}
              </>
            ) : (
              <p className="text-title text-ink dark:text-white">{t('planAllPaid')}</p>
            )}
          </div>
          {status.focus && <p className="text-title tabular-nums text-ink dark:text-white">{formatUsd(policy.premium)}</p>}
        </div>
        {status.focus && (
          <Button className="mt-4 w-full" size="lg" icon={<Check />} onClick={onPay}>
            {t('planMarkPaid')}
          </Button>
        )}
        <p className="mt-3 flex items-start gap-1.5 text-footnote text-ink/70 dark:text-slate-300">
          {policy.remind ? (
            <Bell size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <BellOff size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          )}
          {policy.remind ? t('planRemindersOn') : t('planRemindersOff')}
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <StatTile
          icon={<Wallet />}
          tone="green"
          label={t('planPaidSoFar')}
          value={<CountUp value={paidSoFar} format={formatUsd} />}
          hint={t('planPaymentsCount').replace('{n}', String(policy.payments.length))}
        />
        {left !== null ? (
          <StatTile
            icon={<CalendarClock />}
            tone="amber"
            label={t('planLeft')}
            value={<CountUp value={left * policy.premium} format={formatUsd} />}
            hint={t('planLeftValue').replace('{n}', String(left)).replace('{amount}', formatUsd(policy.premium))}
          />
        ) : (
          <StatTile icon={<Trophy />} tone="purple" label={t('planPremium')} value={formatUsd(policy.premium)} hint={t(`planEvery_${policy.intervalMonths}`)} />
        )}
      </div>

      {history.length > 0 && (
        <Section title={t('planPaymentsTitle')}>
          <List>
            {history.map((p) => (
              <ListRow
                key={p.dueDate}
                leading={<IconTile icon={<Check />} tone="green" size="sm" className={p.dueDate === justPaid ? 'stamp' : ''} />}
                title={date(p.dueDate)}
                subtitle={[
                  p.paidOn ? t('planPaidLine').replace('{date}', date(p.paidOn)) : t('planPaid'),
                  p.paidBy ? t('planByWho').replace('{name}', p.paidBy) : '',
                  p.note ?? '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={formatUsd(p.amount)}
                onClick={() => onUndo(p.dueDate)}
              />
            ))}
          </List>
        </Section>
      )}

      <PolicyExtras policy={policy} kidName={kid?.name} t={t} actions={actions} onEdit={onEdit} />

      <Section
        title={t('planDetails')}
        action={
          <Button variant="ghost" size="sm" icon={<Pencil />} onClick={onEdit}>
            {t('planEdit')}
          </Button>
        }
      >
        <InfoList
          items={[
            { label: t('planProvider'), value: policy.provider },
            { label: t('planNumber'), value: policy.policyNumber },
            { label: t('planFor'), value: kid?.name },
            { label: t('planPremium'), value: `${formatUsd(policy.premium)} · ${t(`planEvery_${policy.intervalMonths}`)}` },
            { label: t('planTrackedFrom'), value: date(policy.firstDueDate) },
            { label: t('planLastPremium'), value: policy.lastDueDate ? date(policy.lastDueDate) : '' },
            { label: t('planPayout'), value: policy.payoutAmount ? formatUsd(policy.payoutAmount) : '' },
            { label: t('planPayoutDate'), value: payout ? date(payout) : '' },
            { label: t('planNotes'), value: policy.notes },
          ]}
        />
        <Button variant="secondary" className="mt-3 w-full" icon={<Check />} onClick={onDone}>
          {t('planMarkDone')}
        </Button>
      </Section>
    </section>
  );
};

// ---------- the years ahead ----------

const PHASE_KEYS = { early: 'planPhaseEarly', junior: 'planPhaseJunior', senior: 'planPhaseSenior', teen: 'planPhaseTeen' } as const;
const PHASE_NAMES = { early: 'boardPhaseEarly', junior: 'boardPhaseJunior', senior: 'boardPhaseSenior', teen: 'boardPhaseTeen' } as const;

/** The child's way to 15 on the board's age phases: where they are now, what each stage offers, and the payout day. */
const Journey: React.FC<
  Pick<BoardTabProps, 'board' | 'kids' | 'childId' | 'onChildChange' | 't' | 'today'> & { kid: BoardChild; policies: PolicyWithPayments[] }
> = ({ board, kids, kid, childId, onChildChange, t, today, policies }) => {
  const policy = policies.find((p) => p.childId === kid.id);
  const endAge = policy?.payoutAge ?? JOURNEY_END_AGE;
  const payout = policy ? payoutDateOf(policy, kid.dateOfBirth) : null;
  const age = kid.age ?? ageOn(kid.dateOfBirth, today);
  const steps = PHASE_STARTS.filter((p) => p.from < endAge).map((p, i, all) => ({ ...p, to: Math.min(all[i + 1] ? all[i + 1].from - 1 : endAge, endAge) }));

  return (
    <Section title={t('planJourney')}>
      <p className="px-1 -mt-1 mb-3 text-footnote text-slate-500 dark:text-slate-400">{t('planJourneyHint')}</p>
      <ChildPicker kids={kids} value={childId} onChange={onChildChange} />
      <ol className="stagger mt-3 glass-panel rounded-3xl p-4">
        {steps.map((step, i) => {
          const here = age !== null && age >= step.from && age <= step.to;
          const done = age !== null && age > step.to;
          const last = i === steps.length - 1 && !payout && !policy;
          return (
            <li key={step.phase} className="relative flex gap-3 pb-5 last:pb-0">
              {!last && (
                <span aria-hidden="true" className={`absolute left-[11px] top-6 bottom-0 w-0.5 ${done ? 'bg-emerald-400' : 'bg-slate-200 dark:bg-white/10'}`} />
              )}
              <span
                className={`relative z-10 mt-0.5 size-6 shrink-0 rounded-full flex items-center justify-center ${
                  here ? 'pop-sm bg-fill text-on-fill' : done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500 dark:bg-white/10'
                }`}
              >
                {here && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-fill opacity-70 animate-ping" />}
                {done ? (
                  <Check size={14} strokeWidth={3} aria-hidden="true" className="relative" />
                ) : (
                  <span className="relative size-2 rounded-full bg-current" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 text-body font-semibold text-slate-900 dark:text-white">
                  {t(PHASE_NAMES[step.phase]).replace(/\s*\(.*\)$/, '')}
                  {here && <span className="inline-flex h-5 items-center rounded-full bg-fill px-2 text-caption font-bold text-on-fill">{t('planNow')}</span>}
                </p>
                <p className="text-footnote text-slate-500 dark:text-slate-400">
                  {t('planAges').replace('{a}', String(step.from)).replace('{b}', String(step.to))} · {t(PHASE_KEYS[step.phase])} ·{' '}
                  {t('planJobsCount').replace('{n}', String(jobsForPhase(board.jobs, step.phase).length))}
                </p>
              </div>
            </li>
          );
        })}
        {policy && (
          <li className="relative flex gap-3 pt-5">
            <span aria-hidden="true" className="absolute left-[11px] -top-0 h-5 w-0.5 bg-slate-200 dark:bg-white/10" />
            <span className="relative z-10 mt-0.5 size-6 shrink-0 rounded-full bg-amber-400 text-white flex items-center justify-center">
              <Trophy size={13} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-slate-900 dark:text-white">{t('planPayoutDay')}</p>
              <p className="text-footnote text-slate-500 dark:text-slate-400">
                {[policy.title, policy.payoutAmount ? formatUsd(policy.payoutAmount) : '', payout ? date(payout) : ''].filter(Boolean).join(' · ')}
              </p>
            </div>
          </li>
        )}
      </ol>
    </Section>
  );
};

// ---------- recording a payment ----------

const PaySheet: React.FC<{
  view: PolicyView;
  t: BoardTabProps['t'];
  today: string;
  saving: boolean;
  onClose: () => void;
  onSave: (dueDate: string, input: { paidOn: string; amount: number; note: null; alsoExpense: boolean }) => void;
}> = ({ view, t, today, saving, onClose, onSave }) => {
  const { policy, status } = view;
  const dues = [...status.overdue, ...(status.next ? [status.next] : [])];
  const [dueDate, setDueDate] = useState(status.focus ?? dues[0]);
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(String(policy.premium));
  const [alsoExpense, setAlsoExpense] = useState(true);
  const valid = positive(amount) && isRealDate(paidOn) && paidOn <= today;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('planPaySheet')}
      footer={
        <Button
          size="lg"
          className="w-full"
          disabled={!valid || saving}
          onClick={() => onSave(dueDate, { paidOn, amount: Number(amount), note: null, alsoExpense })}
        >
          {t('planRecord')}
        </Button>
      }
    >
      <p className="mb-4 text-body font-semibold text-slate-900 dark:text-white">{policy.title}</p>
      <Select
        label={t('planWhich')}
        value={dueDate}
        onChange={(e) => setDueDate(e.target.value)}
        options={dues.map((d) => ({ value: d, label: `${date(d)}${d < today ? ` · ${t('planOverdue')}` : ''}` }))}
      />
      <DatePicker label={t('planPaidOn')} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} error={paidOn > today ? t('planErrDate') : undefined} />
      <Input
        label={t('planAmount')}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        error={positive(amount) ? undefined : t('planErrNumber')}
      />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium text-slate-900 dark:text-white">{t('planAlsoExpense')}</p>
          <p className="mt-0.5 text-footnote text-slate-500 dark:text-slate-400">{t('planAlsoExpenseHint')}</p>
        </div>
        <Switch checked={alsoExpense} onChange={setAlsoExpense} label={t('planAlsoExpense')} />
      </div>
    </Modal>
  );
};

// ---------- adding and editing a policy ----------

const PolicyForm: React.FC<{
  initial: PolicyDraft;
  isNew: boolean;
  kids: BoardChild[];
  accounts: BoardTabProps['accounts'];
  t: BoardTabProps['t'];
  saving: boolean;
  onClose: () => void;
  onSave: (policy: Policy) => void;
  onDelete: () => void;
}> = ({ initial, isNew, kids, accounts, t, saving, onClose, onSave, onDelete }) => {
  const [d, setD] = useState(initial);
  const set = <K extends keyof PolicyDraft>(key: K, value: PolicyDraft[K]) => setD((prev) => ({ ...prev, [key]: value }));

  const errors = {
    title: d.title.trim() ? undefined : t('planErrName'),
    premium: positive(d.premium) ? undefined : t('planErrNumber'),
    firstDueDate: isRealDate(d.firstDueDate) ? undefined : t('planErrDate'),
    lastDueDate: !d.lastDueDate ? undefined : !isRealDate(d.lastDueDate) ? t('planErrDate') : d.lastDueDate < d.firstDueDate ? t('planErrLast') : undefined,
    payoutAmount: !d.payoutAmount || positive(d.payoutAmount) ? undefined : t('planErrNumber'),
    payoutAge:
      !d.payoutAge || (Number.isInteger(Number(d.payoutAge)) && Number(d.payoutAge) >= 1 && Number(d.payoutAge) <= 100) ? undefined : t('planErrNumber'),
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = () => {
    if (!valid) return;
    onSave({
      id: d.id,
      title: d.title.trim(),
      provider: d.provider.trim() || null,
      policyNumber: d.policyNumber.trim() || null,
      childId: d.childId || null,
      premium: Number(d.premium),
      intervalMonths: Number(d.intervalMonths) as Policy['intervalMonths'],
      firstDueDate: d.firstDueDate,
      lastDueDate: d.lastDueDate || null,
      payoutAmount: d.payoutAmount ? Number(d.payoutAmount) : null,
      payoutAge: d.payoutAge ? Number(d.payoutAge) : null,
      payoutDate: d.payoutDate || null,
      remind: d.remind,
      notes: d.notes.trim() || null,
      callNotes: d.callNotes.trim() || null,
      payerUsername: d.payerUsername || null,
      backupAfterDays: d.payerUsername ? Number(d.backupAfterDays) : null,
      completedOn: d.completedOn || null,
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={isNew ? t('planNew') : t('planEdit')}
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
      <Input
        label={t('planFieldTitle')}
        value={d.title}
        maxLength={120}
        placeholder="Education Saver"
        error={initial.title || d.title ? errors.title : undefined}
        onChange={(e) => set('title', e.target.value)}
      />
      <Input label={t('planFieldProvider')} value={d.provider} maxLength={120} placeholder="Insurer" onChange={(e) => set('provider', e.target.value)} />
      <Input label={t('planFieldNumber')} value={d.policyNumber} maxLength={60} onChange={(e) => set('policyNumber', e.target.value)} />
      <Select
        label={t('planFieldChild')}
        value={d.childId}
        onChange={(e) => set('childId', e.target.value)}
        options={[{ value: '', label: t('planFieldNoChild') }, ...kids.map((k) => ({ value: k.id, label: k.name }))]}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('planFieldPremium')}
          inputMode="decimal"
          value={d.premium}
          error={d.premium ? errors.premium : undefined}
          onChange={(e) => set('premium', e.target.value)}
        />
        <Select
          label={t('planFieldEvery')}
          value={d.intervalMonths}
          onChange={(e) => set('intervalMonths', e.target.value)}
          options={[1, 3, 6, 12].map((n) => ({ value: String(n), label: t(`planEvery_${n}`) }))}
        />
      </div>
      <DatePicker label={t('planFieldFirst')} value={d.firstDueDate} error={errors.firstDueDate} onChange={(e) => set('firstDueDate', e.target.value)} />
      <p className="-mt-2 mb-4 px-1 text-footnote text-slate-500 dark:text-slate-400">{t('planFieldFirstHint')}</p>
      <DatePicker label={t('planFieldLast')} value={d.lastDueDate} error={errors.lastDueDate} onChange={(e) => set('lastDueDate', e.target.value)} />
      <p className="-mt-2 mb-4 px-1 text-footnote text-slate-500 dark:text-slate-400">{t('planFieldLastHint')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('planFieldPayout')}
          inputMode="decimal"
          value={d.payoutAmount}
          error={errors.payoutAmount}
          onChange={(e) => set('payoutAmount', e.target.value)}
        />
        <Input label={t('planFieldAge')} inputMode="numeric" value={d.payoutAge} error={errors.payoutAge} onChange={(e) => set('payoutAge', e.target.value)} />
      </div>
      <TextArea label={t('planFieldNotes')} value={d.notes} maxLength={1000} onChange={(e) => set('notes', e.target.value)} />
      <TextArea
        label={t('planFieldCall')}
        value={d.callNotes}
        maxLength={1000}
        placeholder={t('planFieldCallHint')}
        onChange={(e) => set('callNotes', e.target.value)}
      />
      {accounts.length > 0 && (
        <>
          <Select
            label={t('planFieldPayer')}
            value={d.payerUsername}
            onChange={(e) => set('payerUsername', e.target.value)}
            options={[{ value: '', label: t('planPayerEveryone') }, ...accounts.map((a) => ({ value: a.username, label: a.name }))]}
          />
          {d.payerUsername ? (
            <Select
              label={t('planFieldBackup')}
              value={d.backupAfterDays}
              onChange={(e) => set('backupAfterDays', e.target.value)}
              options={[1, 3, 5, 7, 14].map((n) => ({ value: String(n), label: t('planBackupDays').replace('{n}', String(n)) }))}
            />
          ) : null}
          <p className="-mt-2 mb-4 px-1 text-footnote text-slate-500 dark:text-slate-400">{t('planFieldPayerHint')}</p>
        </>
      )}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-body font-medium text-slate-900 dark:text-white">{t('planFieldRemind')}</p>
        <Switch checked={d.remind} onChange={(v) => set('remind', v)} label={t('planFieldRemind')} />
      </div>
    </Modal>
  );
};
