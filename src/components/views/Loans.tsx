import { todayISO } from '@shared/dates';
import { type Loan, type LoanKind, loanState, nextDue, portfolio } from '@shared/loans';
import type { AppSettings, TranslateFn } from '@shared/types';
import { AlertTriangle, Car, Home, Landmark, Wallet } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useLoans } from '../../hooks/useLoans';
import { saveSettings } from '../../services/api';
import { fmtDate, fmtMoney, num } from '../loans/format';
import { LoanDetail, type PayTarget } from '../loans/LoanDetail';
import { blankLoan, KIND_KEY, LoanSheet } from '../loans/LoanSheet';
import { PaymentSheet } from '../loans/PaymentSheet';
import { Skeleton } from '../Skeleton';
import { toast } from '../Toast';
import { AddButton, Badge, Button, Card, EmptyState, IconTile, Input, List, ListRow, Modal, PageHero, ProgressBar, Section, StatTile } from '../UI';

const KIND_ICON: Record<LoanKind, React.ReactNode> = { home: <Home />, car: <Car />, personal: <Wallet />, other: <Landmark /> };

/**
 * Loans & installments: the house loan, the car loan and anything else paid back in instalments, in one place. What is owed, what is
 * due next, what has been paid (principal, interest and fees apart) and what is late. A loan is not an expense: nothing here is
 * added into spending.
 */
export const LoansView: React.FC<{
  settings: AppSettings;
  onUpdateSettings: (s: AppSettings) => void;
  t: TranslateFn;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
}> = ({ settings, onUpdateSettings, t, deepLink, onConsumeDeepLink }) => {
  const { data, isPending, isError, refetch } = useLoans();
  const today = todayISO();
  const [openId, setOpenId] = useState<string | null>(deepLink?.id || null);
  const [sheet, setSheet] = useState<{ loan: Loan; isNew: boolean } | null>(null);
  const [paying, setPaying] = useState<{ loanId: string; target: PayTarget } | null>(null);
  const [income, setIncome] = useState<string | null>(null);
  useEffect(() => {
    if (deepLink) onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink]);

  const loans = data?.loans ?? [];
  const payments = data?.payments ?? [];
  const states = useMemo(() => new Map(loans.map((l) => [l.id, loanState(l, payments, today)])), [loans, payments, today]);
  const open = loans.filter((l) => !states.get(l.id)?.closed);
  const closed = loans.filter((l) => states.get(l.id)?.closed);
  const totals = useMemo(() => portfolio(loans, payments, today), [loans, payments, today]);
  const soonest = useMemo(() => nextDue(loans, payments, today), [loans, payments, today]);
  const usd = totals.find((x) => x.currency === 'USD');
  const detail = loans.find((l) => l.id === openId);
  const hasCar = loans.some((l) => l.kind === 'car');

  const saveIncome = async () => {
    const value = num(income ?? '');
    if (value === undefined || value < 0) return;
    const next = { ...settings, monthlyIncome: value };
    onUpdateSettings(next);
    setIncome(null);
    try {
      await saveSettings(next);
      toast(t('saved'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('networkError'), 'error');
    }
  };

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-28 w-full !rounded-3xl" />
        <Skeleton className="h-24 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  const payingLoan = paying ? loans.find((l) => l.id === paying.loanId) : undefined;
  const sheets = (
    <>
      {sheet && (
        <LoanSheet key={sheet.loan.id} initial={sheet.loan} isNew={sheet.isNew} t={t} onClose={() => setSheet(null)} onDeleted={() => setOpenId(null)} />
      )}
      {paying && payingLoan && (
        <PaymentSheet
          key={`${paying.loanId}-${JSON.stringify(paying.target)}`}
          loan={payingLoan}
          payments={payments}
          target={paying.target}
          today={today}
          t={t}
          onClose={() => setPaying(null)}
        />
      )}
    </>
  );

  if (detail)
    return (
      <>
        <LoanDetail
          loan={detail}
          payments={payments}
          today={today}
          monthlyIncome={settings.monthlyIncome}
          t={t}
          onBack={() => setOpenId(null)}
          onEdit={() => setSheet({ loan: detail, isNew: false })}
          onPay={(target) => setPaying({ loanId: detail.id, target })}
        />
        {sheets}
      </>
    );

  const loanCard = (loan: Loan) => {
    const s = states.get(loan.id);
    if (!s) return null;
    return (
      <Card key={loan.id} noPadding className="!rounded-3xl" onClick={() => setOpenId(loan.id)}>
        <div className="p-4">
          <div className="flex items-center gap-3">
            <IconTile icon={KIND_ICON[loan.kind]} tone={loan.kind === 'home' ? 'green' : loan.kind === 'car' ? 'blue' : 'purple'} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-headline text-slate-900 dark:text-white">{loan.name}</p>
              <p className="truncate text-footnote text-slate-600 dark:text-slate-300">
                {[t(KIND_KEY[loan.kind]) === loan.name ? null : t(KIND_KEY[loan.kind]), loan.lender].filter(Boolean).join(' · ')}
              </p>
            </div>
            {s.overdue.length > 0 && (
              <Badge color="red">
                <AlertTriangle /> {s.overdue.length}
              </Badge>
            )}
          </div>
          <div className="mt-3 flex items-end justify-between gap-3">
            <div>
              <p className="text-caption text-slate-500 dark:text-slate-400">{t('loanRemaining')}</p>
              <p className="text-title tabular-nums text-slate-900 dark:text-white">{fmtMoney(s.closed ? 0 : s.balance, loan.currency)}</p>
            </div>
            {s.next && (
              <div className="text-right">
                <p className="text-caption text-slate-500 dark:text-slate-400">{t('loanNext')}</p>
                <p className="text-body font-semibold tabular-nums text-slate-900 dark:text-white">
                  {fmtMoney(s.next.payment, loan.currency)} · {fmtDate(s.next.date)}
                </p>
              </div>
            )}
          </div>
          <ProgressBar className="mt-3" value={s.progress} tone="green" striped={false} label={`${loan.name}: ${t('loanProgress')}`} />
        </div>
      </Card>
    );
  };

  const soonestLoan = soonest?.loan;
  return (
    <div className="space-y-5">
      <PageHero
        title={t('loans')}
        subtitle={t('loansSubtitle')}
        action={<AddButton text={t('add')} label={t('loanAdd')} onClick={() => setSheet({ loan: blankLoan('other', today), isNew: true })} />}
      />

      {open.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {totals.map((c) => (
            <StatTile key={`${c.currency}-m`} label={`${t('loanMonthlyTotal')} (${c.currency})`} value={fmtMoney(c.monthly, c.currency)} />
          ))}
          {totals.map((c) => (
            <StatTile key={`${c.currency}-b`} label={`${t('loanRemaining')} (${c.currency})`} value={fmtMoney(c.balance, c.currency)} />
          ))}
        </div>
      )}

      {open.length > 0 && usd && usd.monthly > 0 && (
        <Card className="!rounded-3xl">
          {settings.monthlyIncome ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-footnote text-slate-700 dark:text-slate-200">
                {t('loanIncomeShare')
                  .replace('{pct}', String(Math.round((usd.monthly / settings.monthlyIncome) * 100)))
                  .replace('{income}', fmtMoney(settings.monthlyIncome, 'USD'))}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setIncome(String(settings.monthlyIncome))}>
                {t('edit')}
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-footnote text-slate-600 dark:text-slate-300">{t('loanIncomeHint')}</p>
              <Button variant="ghost" size="sm" onClick={() => setIncome('')}>
                {t('loanIncomeAdd')}
              </Button>
            </div>
          )}
        </Card>
      )}

      {soonest && soonestLoan && (
        <Card tone="mint" className="!rounded-3xl" onClick={() => setOpenId(soonestLoan.id)}>
          <p className="text-footnote font-semibold text-ink/70 dark:text-slate-300">{t('loanNextDue')}</p>
          <p className="mt-1 text-title tabular-nums text-ink dark:text-white">{fmtMoney(soonest.due.payment, soonestLoan.currency)}</p>
          <p className="text-footnote text-ink/70 dark:text-slate-300">
            {soonestLoan.name} · #{soonest.due.n} · {fmtDate(soonest.due.date, true)}
            {soonest.due.days < 0 ? ` · ${t('eduOverdue')}` : ''}
          </p>
        </Card>
      )}

      <Section title={t('loansOpen')}>
        {open.length === 0 ? (
          <EmptyState icon={<Landmark />} title={t('loansNone')} message={t('loansNoneHint')} />
        ) : (
          <div className="space-y-3">{open.map(loanCard)}</div>
        )}
      </Section>

      {!hasCar && (
        <button
          type="button"
          onClick={() => setSheet({ loan: { ...blankLoan('car', today), name: t('loanKindCar') }, isNew: true })}
          className="flex w-full items-center gap-3 rounded-3xl border border-dashed border-slate-300 p-4 text-left dark:border-white/15"
        >
          <IconTile icon={<Car />} tone="blue" />
          <span>
            <span className="block text-headline text-slate-900 dark:text-white">{t('loanAddCar')}</span>
            <span className="block text-footnote text-slate-600 dark:text-slate-300">{t('loanAddCarHint')}</span>
          </span>
        </button>
      )}

      {closed.length > 0 && (
        <Section title={t('loansClosed')}>
          <List>
            {closed.map((l) => (
              <ListRow
                key={l.id}
                leading={<IconTile icon={KIND_ICON[l.kind]} tone="gray" size="sm" />}
                title={l.name}
                subtitle={t(KIND_KEY[l.kind])}
                onClick={() => setOpenId(l.id)}
              />
            ))}
          </List>
        </Section>
      )}

      {sheets}
      <Modal
        isOpen={income !== null}
        onClose={() => setIncome(null)}
        title={t('loanIncome')}
        footer={
          <Button className="w-full" onClick={saveIncome}>
            {t('save')}
          </Button>
        }
      >
        <Input label={t('loanIncomeLabel')} inputMode="decimal" value={income ?? ''} onChange={(e) => setIncome(e.target.value)} />
        <p className="-mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('loanIncomeNote')}</p>
      </Modal>
    </div>
  );
};
