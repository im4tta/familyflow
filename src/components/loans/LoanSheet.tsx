import { buildSchedule, DEFAULT_LOAN_REMIND_DAYS, LOAN_CURRENCIES, LOAN_KINDS, type Loan, type LoanKind, regularPayment, round } from '@shared/loans';
import type { TranslateFn } from '@shared/types';
import { Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useLoanActions } from '../../hooks/useLoans';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, Select, Switch, TextArea } from '../UI';
import { fmtMoney, num } from './format';

export const KIND_KEY: Record<LoanKind, string> = { home: 'loanKindHome', car: 'loanKindCar', personal: 'loanKindPersonal', other: 'loanKindOther' };

export const blankLoan = (kind: LoanKind, today: string): Loan => ({
  id: newId(),
  kind,
  name: '',
  lender: null,
  currency: 'USD',
  principal: undefined as unknown as number,
  annualRate: null,
  termMonths: null,
  startDate: today,
  paymentAmount: null,
  fees: [],
  remindDays: DEFAULT_LOAN_REMIND_DAYS,
});

const REMIND_CHOICES = [7, 3, 1, 0];

/** Add or change a loan. Nothing is filled in for the family: the figures are the ones on the loan agreement. */
export const LoanSheet: React.FC<{ initial: Loan; isNew: boolean; t: TranslateFn; onClose: () => void; onDeleted?: () => void }> = ({
  initial,
  isNew,
  t,
  onClose,
  onDeleted,
}) => {
  const actions = useLoanActions();
  const bank = !!initial.schedule?.length;
  const [d, setD] = useState({
    ...initial,
    principal: initial.principal ? String(initial.principal) : '',
    rate: initial.annualRate === null || initial.annualRate === undefined ? '' : String(initial.annualRate),
    term: initial.termMonths ? String(initial.termMonths) : '',
    payment: initial.paymentAmount ? String(initial.paymentAmount) : '',
    closed: !!initial.closedOn,
  });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);

  const principal = num(d.principal);
  const rate = num(d.rate);
  const term = num(d.term);
  const payment = num(d.payment);
  const half = !bank && (rate === undefined) !== (term === undefined);
  const khrWhole = d.currency === 'KHR' && principal !== undefined && !Number.isInteger(principal);
  const errors = {
    name: touched && !d.name.trim() ? t('fieldRequired') : undefined,
    principal: touched ? (principal === undefined || principal <= 0 ? t('fieldRequired') : khrWhole ? t('loanWholeRiel') : undefined) : undefined,
    rate: touched && !bank && rate !== undefined && (rate < 0 || rate > 100) ? t('eduPercentRange') : undefined,
    term: touched && !bank && term !== undefined && (!Number.isInteger(term) || term < 1 || term > 720) ? t('loanTermRange') : undefined,
    pair: touched && half ? t('loanRateAndTerm') : undefined,
  };

  // What the figures come to, shown while they are typed
  const preview =
    !bank && principal && principal > 0 && rate !== undefined && term && Number.isInteger(term) && term >= 1 && term <= 720 && rate >= 0 && rate <= 100
      ? (() => {
          const plan = buildSchedule({ principal, annualRate: rate, termMonths: term, startDate: d.startDate, currency: d.currency, payment: payment ?? null });
          return {
            monthly: payment ?? round(regularPayment(principal, rate, term), d.currency),
            interest: round(
              plan.reduce((s, r) => s + r.interest, 0),
              d.currency,
            ),
            months: plan.length,
          };
        })()
      : null;

  const save = () => {
    setTouched(true);
    if (!d.name.trim() || principal === undefined || principal <= 0 || khrWhole || half || errors.rate || errors.term || !d.startDate) return;
    const loan: Loan = {
      id: d.id,
      kind: d.kind,
      name: d.name.trim(),
      lender: d.lender?.trim() || null,
      currency: d.currency,
      principal,
      annualRate: bank ? (initial.annualRate ?? null) : (rate ?? null),
      termMonths: bank ? (initial.termMonths ?? null) : term ? Math.round(term) : null,
      startDate: d.startDate,
      paymentAmount: payment && payment > 0 ? payment : null,
      schedule: initial.schedule ?? null,
      fees: d.fees.filter((f) => f.name.trim()).map((f) => ({ ...f, name: f.name.trim() })),
      stage: initial.stage ?? null,
      remindDays: d.remindDays,
      closedOn: d.closed ? (initial.closedOn ?? new Date().toLocaleDateString('sv-SE')) : null,
      notes: d.notes?.trim() || null,
    };
    markSaved();
    actions.save.mutate(loan);
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', d.name),
        message: t('loanDeleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove.mutate(d.id);
    onClose();
    onDeleted?.();
  };
  const toggle = (n: number) =>
    setD({ ...d, remindDays: d.remindDays.includes(n) ? d.remindDays.filter((x) => x !== n) : [...d.remindDays, n].sort((a, b) => b - a) });

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('loanAdd') : t('loanEdit')}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('loanKind')}
          value={d.kind}
          onChange={(e) => setD({ ...d, kind: e.target.value as LoanKind })}
          options={LOAN_KINDS.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))}
        />
        <Select
          label={t('loanCurrency')}
          value={d.currency}
          disabled={!isNew}
          onChange={(e) => setD({ ...d, currency: e.target.value as Loan['currency'] })}
          options={LOAN_CURRENCIES.map((c) => ({ value: c, label: c === 'USD' ? 'USD ($)' : 'KHR (៛)' }))}
        />
      </div>
      <Input label={t('loanName')} value={d.name} error={errors.name} placeholder={t('loanNameHint')} onChange={(e) => setD({ ...d, name: e.target.value })} />
      <Input label={t('loanLender')} value={d.lender ?? ''} onChange={(e) => setD({ ...d, lender: e.target.value })} />
      <Input
        label={t('loanPrincipal')}
        inputMode="decimal"
        value={d.principal}
        error={errors.principal}
        onChange={(e) => setD({ ...d, principal: e.target.value })}
      />
      {bank ? (
        <p className="mb-4 rounded-2xl bg-slate-100 px-4 py-3 text-footnote text-slate-700 dark:bg-white/[0.06] dark:text-slate-200">{t('loanBankSchedule')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('loanRate')} inputMode="decimal" value={d.rate} error={errors.rate} onChange={(e) => setD({ ...d, rate: e.target.value })} />
            <Input label={t('loanTerm')} inputMode="numeric" value={d.term} error={errors.term} onChange={(e) => setD({ ...d, term: e.target.value })} />
          </div>
          {errors.pair && <p className="-mt-2 mb-3 text-footnote font-medium text-rose-700 dark:text-rose-400">{errors.pair}</p>}
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('loanFirstPayment')} value={d.startDate} onChange={(e) => setD({ ...d, startDate: e.target.value })} />
        <Input
          label={t('loanPaymentAmount')}
          inputMode="decimal"
          value={d.payment}
          placeholder={preview && !payment ? String(preview.monthly) : ''}
          onChange={(e) => setD({ ...d, payment: e.target.value })}
        />
      </div>
      {preview && (
        <p className="-mt-2 mb-4 rounded-2xl bg-slate-100 px-4 py-3 text-footnote text-slate-700 dark:bg-white/[0.06] dark:text-slate-200" aria-live="polite">
          {t('loanPreview')
            .replace('{monthly}', fmtMoney(preview.monthly, d.currency))
            .replace('{interest}', fmtMoney(preview.interest, d.currency))
            .replace('{n}', String(preview.months))}
        </p>
      )}
      {!bank && !preview && !payment && <p className="-mt-2 mb-4 text-footnote text-slate-500 dark:text-slate-400">{t('loanNoSchedule')}</p>}

      <div className="mb-4">
        <p className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('eduRemind')}</p>
        <div className="flex flex-wrap gap-2">
          {REMIND_CHOICES.map((n) => (
            <Chip key={n} selected={d.remindDays.includes(n)} onClick={() => toggle(n)}>
              {n === 0 ? t('eduRemindOnDay') : t('eduRemindBefore').replace('{n}', String(n))}
            </Chip>
          ))}
        </div>
      </div>

      <fieldset className="mb-4">
        <legend className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('loanFees')}</legend>
        <div className="space-y-2">
          {d.fees.map((f, i) => (
            <div key={f.id} className="flex items-center gap-2">
              <input
                aria-label={t('loanFeeName')}
                value={f.name}
                maxLength={80}
                onChange={(e) => setD({ ...d, fees: d.fees.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-edge bg-white px-3 text-base dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              <input
                aria-label={t('loanFeeAmount')}
                inputMode="decimal"
                value={String(f.amount)}
                onChange={(e) => setD({ ...d, fees: d.fees.map((x, j) => (j === i ? { ...x, amount: num(e.target.value) ?? 0 } : x)) })}
                className="min-h-[44px] w-24 rounded-xl border border-edge bg-white px-3 text-base dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              <button
                type="button"
                aria-label={`${t('delete')} ${f.name}`}
                onClick={() => setD({ ...d, fees: d.fees.filter((_, j) => j !== i) })}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-rose-600"
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          icon={<Plus />}
          onClick={() => setD({ ...d, fees: [...d.fees, { id: newId(), name: '', amount: 0, paid: false }] })}
        >
          {t('loanAddFee')}
        </Button>
      </fieldset>

      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
      {!isNew && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-100 px-4 py-3 dark:bg-white/[0.06]">
          <span className="text-body text-slate-900 dark:text-white">{t('loanClosed')}</span>
          <Switch checked={d.closed} onChange={(closed) => setD({ ...d, closed })} label={t('loanClosed')} />
        </div>
      )}
    </Modal>
  );
};
