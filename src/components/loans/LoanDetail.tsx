import { type Loan, type LoanPayment, loanState, paymentFor, type ScheduleRow } from '@shared/loans';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle, Check, ChevronLeft, Pencil, Plus } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useLoanActions } from '../../hooks/useLoans';
import { Badge, Button, Card, EmptyState, InfoList, List, ListRow, ProgressBar, Section, StatTile, Switch } from '../UI';
import { fmtDate, fmtMoney, fmtMonth } from './format';
import { LoanHealth } from './LoanHealth';
import { KIND_KEY } from './LoanSheet';

export type PayTarget = { installmentNo: number | null } | { payment: LoanPayment };

const when = (days: number, t: TranslateFn) =>
  days === 0
    ? t('datesToday')
    : days === 1
      ? t('datesTomorrow')
      : days > 1
        ? t('datesInDays').replace('{n}', String(days))
        : t('eduDaysAgo').replace('{n}', String(-days));

/** One loan: what is owed and what has been paid, what is due next, the schedule, every payment and the fees. */
export const LoanDetail: React.FC<{
  loan: Loan;
  payments: LoanPayment[];
  today: string;
  monthlyIncome?: number | null;
  t: TranslateFn;
  onBack: () => void;
  onEdit: () => void;
  onPay: (target: PayTarget) => void;
}> = ({ loan, payments, today, monthlyIncome, t, onBack, onEdit, onPay }) => {
  const actions = useLoanActions();
  const state = useMemo(() => loanState(loan, payments, today), [loan, payments, today]);
  const own = useMemo(() => payments.filter((p) => p.loanId === loan.id), [payments, loan.id]);
  const paidNos = useMemo(() => new Set(own.map((p) => p.installmentNo).filter(Boolean)), [own]);
  const byYear = useMemo(() => {
    const years = new Map<string, ScheduleRow[]>();
    for (const r of state.plan) years.set(r.date.slice(0, 4), [...(years.get(r.date.slice(0, 4)) ?? []), r]);
    return [...years.entries()];
  }, [state.plan]);
  const money = (n: number) => fmtMoney(n, loan.currency);
  const nextRow = state.plan.find((r) => r.n === state.next?.n);
  const openYear = (state.next?.date ?? today).slice(0, 4);

  const markPaid = (row: ScheduleRow) => actions.pay.mutate(paymentFor(row, loan.id, today));
  const toggleFee = (id: string) => actions.save.mutate({ ...loan, fees: loan.fees.map((f) => (f.id === id ? { ...f, paid: !f.paid } : f)) });

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-footnote font-semibold text-primary"
      >
        <ChevronLeft size={18} aria-hidden="true" /> {t('loans')}
      </button>

      <Card className="!rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-title text-slate-900 dark:text-white">{loan.name}</h1>
            <p className="text-footnote text-slate-600 dark:text-slate-300">
              {[t(KIND_KEY[loan.kind]) === loan.name ? null : t(KIND_KEY[loan.kind]), loan.lender].filter(Boolean).join(' · ')}
            </p>
          </div>
          <Button variant="ghost" size="sm" icon={<Pencil />} onClick={onEdit}>
            {t('edit')}
          </Button>
        </div>
        <p className="mt-4 text-footnote font-semibold text-slate-500 dark:text-slate-400">{t('loanRemaining')}</p>
        <p className="text-large-title tabular-nums text-slate-900 dark:text-white">{state.closed ? money(0) : money(state.balance)}</p>
        <ProgressBar className="mt-3" value={state.progress} tone="green" striped={false} label={t('loanProgress')} />
        <p className="mt-2 text-footnote text-slate-600 dark:text-slate-300">
          {Math.round(state.progress)}% {t('loanRepaid')}
          {state.totalCount ? ` · ${t('loanInstallmentsOf').replace('{a}', String(state.paidCount)).replace('{b}', String(state.totalCount))}` : ''}
          {state.closed ? ` · ${t('loanClosed')}` : ''}
        </p>
      </Card>

      {state.overdue.length > 0 && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-500/10 p-4 text-rose-800 dark:text-rose-300">
          <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="text-footnote">
            <p className="font-semibold">{t('loanOverdueNote').replace('{n}', String(state.overdue.length))}</p>
            <p>
              {state.overdue
                .slice(0, 3)
                .map((o) => `#${o.n} (${fmtDate(o.date)})`)
                .join(', ')}
              {state.overdue.length > 3 ? ' …' : ''}
            </p>
          </div>
        </div>
      )}

      {state.next && !state.closed && (
        <Card tone="mint" className="!rounded-3xl">
          <p className="text-footnote font-semibold text-ink/70 dark:text-slate-300">{t('loanNext')}</p>
          <div className="mt-1 flex items-end justify-between gap-3">
            <div>
              <p className="text-title tabular-nums text-ink dark:text-white">{money(state.next.payment)}</p>
              <p className="text-footnote text-ink/70 dark:text-slate-300">
                #{state.next.n} · {fmtDate(state.next.date, true)} · {when(state.next.days, t)}
              </p>
            </div>
            {nextRow && (
              <Button size="sm" icon={<Check />} onClick={() => markPaid(nextRow)}>
                {t('loanMarkPaid')}
              </Button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onPay({ installmentNo: state.next?.n ?? null })}>
              {t('loanRecordPayment')}
            </Button>
            <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => onPay({ installmentNo: null })}>
              {t('loanExtraPayment')}
            </Button>
          </div>
        </Card>
      )}
      {!state.next && !state.closed && (
        <Button variant="secondary" icon={<Plus />} onClick={() => onPay({ installmentNo: null })}>
          {t('loanRecordPayment')}
        </Button>
      )}

      <div className="grid grid-cols-2 gap-3">
        {state.monthly !== null && <StatTile label={t('loanMonthly')} value={money(state.monthly)} />}
        <StatTile label={t('loanPrincipalPaid')} value={money(state.principalPaid)} />
        <StatTile label={t('loanInterestPaid')} value={money(state.interestPaid)} />
        <StatTile label={t('loanFeesPaid')} value={money(state.feesPaid)} />
        {state.payoffDate && <StatTile label={t('loanPayoff')} value={fmtMonth(state.payoffDate)} />}
        {state.totalInterest !== null && <StatTile label={t('loanTotalInterest')} value={money(state.totalInterest)} />}
      </div>

      <LoanHealth loan={loan} payments={payments} today={today} monthlyIncome={monthlyIncome} t={t} />

      {(loan.annualRate !== null && loan.annualRate !== undefined) || loan.notes ? (
        <InfoList
          items={[
            ...(loan.annualRate !== null && loan.annualRate !== undefined ? [{ label: t('loanRate'), value: `${loan.annualRate}%` }] : []),
            { label: t('loanPrincipal'), value: money(loan.principal) },
            { label: t('loanFirstPayment'), value: fmtDate(loan.startDate, true) },
            ...(loan.notes ? [{ label: t('eduNotes'), value: loan.notes }] : []),
          ]}
        />
      ) : null}

      {loan.fees.length > 0 && (
        <Section title={t('loanFees')}>
          <List>
            {loan.fees.map((f) => (
              <ListRow
                key={f.id}
                title={f.name}
                subtitle={money(f.amount)}
                trailing={<Switch checked={f.paid} onChange={() => toggleFee(f.id)} label={`${f.name}: ${t('loanFeePaid')}`} />}
              />
            ))}
          </List>
        </Section>
      )}

      {state.plan.length > 0 ? (
        <Section title={t('loanSchedule')}>
          <div className="space-y-2">
            {byYear.map(([year, rows]) => (
              <details key={year} open={year === openYear} className="glass-panel overflow-hidden rounded-2xl">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-headline text-slate-900 dark:text-white">
                  <span>{year}</span>
                  <span className="text-footnote font-normal text-slate-500 dark:text-slate-400">
                    {rows.filter((r) => paidNos.has(r.n)).length}/{rows.length}
                  </span>
                </summary>
                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {rows.map((r) => {
                    const paid = paidNos.has(r.n);
                    const late = !paid && r.date < today;
                    const payment = own.find((p) => p.installmentNo === r.n);
                    return (
                      <button
                        key={r.n}
                        type="button"
                        onClick={() => onPay(payment ? { payment } : { installmentNo: r.n })}
                        className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left active:bg-slate-100 dark:active:bg-white/5"
                      >
                        <span className="w-9 shrink-0 text-footnote tabular-nums text-slate-500 dark:text-slate-400">#{r.n}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-body text-slate-900 dark:text-white">{fmtDate(r.date, true)}</span>
                          <span className="block text-caption text-slate-500 dark:text-slate-400">
                            {t('loanPrincipalPart')} {money(r.principal)} · {t('loanInterestPart')} {money(r.interest)}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-body font-medium tabular-nums text-slate-900 dark:text-white">{money(r.payment)}</span>
                          <Badge color={paid ? 'green' : late ? 'red' : 'gray'}>{paid ? t('loanPaid') : late ? t('eduOverdue') : t('loanUpcoming')}</Badge>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </details>
            ))}
          </div>
        </Section>
      ) : (
        <p className="text-footnote text-slate-500 dark:text-slate-400">{t('loanNoSchedule')}</p>
      )}

      <Section title={t('loanPayments')}>
        {own.length === 0 ? (
          <EmptyState title={t('loanNoPayments')} message={t('loanNoPaymentsHint')} />
        ) : (
          <List>
            {[...own]
              .sort((a, b) => (b.paidOn ?? b.dueDate ?? '').localeCompare(a.paidOn ?? a.dueDate ?? '') || (b.installmentNo ?? 0) - (a.installmentNo ?? 0))
              .map((p) => (
                <ListRow
                  key={p.id}
                  title={p.installmentNo ? `#${p.installmentNo}` : t('loanExtraPayment')}
                  subtitle={[
                    p.paidOn ? fmtDate(p.paidOn, true) : t('loanDateUnknown'),
                    `${t('loanPrincipalPart')} ${money(p.principal)}`,
                    `${t('loanInterestPart')} ${money(p.interest)}`,
                    p.fees ? `${t('loanFeesPart')} ${money(p.fees)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  trailing={money(p.principal + p.interest + p.fees)}
                  onClick={() => onPay({ payment: p })}
                />
              ))}
          </List>
        )}
      </Section>
    </div>
  );
};
