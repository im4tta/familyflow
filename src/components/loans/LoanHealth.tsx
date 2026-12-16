import { extraPaymentImpact, loanHealth } from '@shared/loanHealth';
import type { Loan, LoanPayment } from '@shared/loans';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { Card, Chip, InfoList, Input, Section } from '../UI';
import { fmtMoney, fmtMonth, num } from './format';

/** Quick amounts for the extra-payment estimate, in the loan's own currency. */
const QUICK = { USD: [100, 250, 500, 1000], KHR: [400_000, 1_000_000, 2_000_000, 4_000_000] } as const;

const span = (months: number, t: TranslateFn) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return y === 0 ? t('loanHMonths').replace('{m}', String(m)) : t('loanHYearsMonths').replace('{y}', String(y)).replace('{m}', String(m));
};

/** What a loan costs and how it is going: the cost of borrowing, what is left, each year's split, punctuality, and what paying extra would save. */
export const LoanHealth: React.FC<{ loan: Loan; payments: LoanPayment[]; today: string; monthlyIncome?: number | null; t: TranslateFn }> = ({
  loan,
  payments,
  today,
  monthlyIncome,
  t,
}) => {
  const [extra, setExtra] = useState('');
  const health = useMemo(() => loanHealth(loan, payments, today, monthlyIncome), [loan, payments, today, monthlyIncome]);
  const extraValue = num(extra) ?? 0;
  const impact = useMemo(() => (extraValue > 0 ? extraPaymentImpact(loan, payments, today, extraValue) : null), [loan, payments, today, extraValue]);
  if (!health) return null;
  const money = (n: number) => fmtMoney(n, loan.currency);
  const canEstimate = loan.annualRate !== null && loan.annualRate !== undefined && health.monthsLeft > 0;
  const widest = Math.max(...health.years.map((y) => y.payments), 1);
  const tracked = health.onTime.onTime + health.onTime.late;

  return (
    <div className="space-y-5">
      <Section title={t('loanHealth')}>
        <InfoList
          items={[
            {
              label: t('loanHCost'),
              value: t('loanHCostValue').replace('{interest}', fmtMoney(health.costPer100, loan.currency)).replace('{hundred}', money(100)),
            },
            { label: t('loanHInterestShare'), value: `${Math.round(health.interestShare)}%` },
            { label: t('loanHStillToPay'), value: money(health.stillToPay) },
            { label: t('loanHInterestLeft'), value: money(health.interestLeft) },
            { label: t('loanHTimeLeft'), value: health.monthsLeft > 0 ? span(health.monthsLeft, t) : '–' },
            ...(health.monthsLeft > 12
              ? [
                  {
                    label: t('loanHNext12'),
                    value: `${money(health.next12.payments)} · ${t('loanHOfWhichInterest').replace('{x}', money(health.next12.interest))}`,
                  },
                ]
              : []),
            ...(health.incomeShare !== null ? [{ label: t('loanHIncome'), value: `${Math.round(health.incomeShare)}%` }] : []),
            ...(tracked > 0
              ? [{ label: t('loanHOnTime'), value: t('loanInstallmentsOf').replace('{a}', String(health.onTime.onTime)).replace('{b}', String(tracked)) }]
              : []),
          ]}
        />
        {health.scheduleGap > (loan.currency === 'KHR' ? 1 : 0.1) && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-footnote text-amber-900 dark:text-amber-200">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{t('loanHGapWarn').replace('{gap}', money(health.scheduleGap))}</p>
          </div>
        )}
      </Section>

      {health.years.length > 1 && (
        <Section title={t('loanHYearly')}>
          <Card className="!rounded-3xl space-y-3">
            {health.years.map((y) => (
              <div key={y.year} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-footnote">
                  <span className="font-semibold text-slate-900 dark:text-white">{y.year}</span>
                  <span className="tabular-nums text-slate-600 dark:text-slate-300">
                    {money(y.payments)} · {y.paid}/{y.total}
                  </span>
                </div>
                <div
                  role="img"
                  aria-label={`${y.year}: ${t('loanPrincipalPart')} ${money(y.principal)}, ${t('loanInterestPart')} ${money(y.interest)}`}
                  className={`flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10 ${y.paid === y.total ? '' : 'opacity-70'}`}
                  style={{ width: `${Math.max(8, (y.payments / widest) * 100)}%` }}
                >
                  <span className="bg-emerald-500" style={{ width: `${(y.principal / y.payments) * 100}%` }} />
                  <span className="bg-amber-400" style={{ width: `${(y.interest / y.payments) * 100}%` }} />
                </div>
              </div>
            ))}
            <div className="flex gap-4 pt-1 text-caption text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden="true" /> {t('loanPrincipalPart')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-amber-400" aria-hidden="true" /> {t('loanInterestPart')}
              </span>
            </div>
          </Card>
        </Section>
      )}

      {canEstimate && (
        <Section title={t('loanHWhatIf')}>
          <Card className="!rounded-3xl space-y-3">
            <p className="text-footnote text-slate-600 dark:text-slate-300">{t('loanHWhatIfHint')}</p>
            <div className="flex flex-wrap gap-2">
              {QUICK[loan.currency].map((n) => (
                <Chip key={n} selected={extraValue === n} onClick={() => setExtra(String(n))}>
                  {money(n)}
                </Chip>
              ))}
            </div>
            <Input label={t('loanHExtraAmount')} inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} />
            {impact && (
              <div aria-live="polite" className="space-y-1 rounded-2xl bg-emerald-500/10 p-3 text-footnote text-emerald-900 dark:text-emerald-200">
                {impact.monthsSaved > 0 ? (
                  <p className="font-semibold">
                    {t(impact.monthsSaved === 1 ? 'loanHSoonerOne' : 'loanHSooner')
                      .replace('{n}', String(impact.monthsSaved))
                      .replace('{date}', fmtMonth(impact.payoffDate))}
                  </p>
                ) : null}
                <p className={impact.monthsSaved > 0 ? '' : 'font-semibold'}>
                  {t(impact.monthsSaved > 0 ? 'loanHSave' : 'loanHSaveOnly').replace('{amount}', money(impact.interestSaved))}
                </p>
              </div>
            )}
            <p className="text-caption text-slate-500 dark:text-slate-400">{t('loanHWhatIfNote')}</p>
          </Card>
        </Section>
      )}
    </div>
  );
};
