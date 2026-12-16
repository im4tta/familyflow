import { type Loan, type LoanPayment, loanState, paymentTotal } from '@shared/loans';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useLoanActions } from '../../hooks/useLoans';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { useDiscardGuard } from '../safety';
import { Button, DatePicker, Input, Modal, Select } from '../UI';
import { fmtDate, fmtMoney, num } from './format';

/**
 * Record a payment: one of the loan's instalments (what is due is filled in from the schedule when there is one) or an extra
 * payment towards the principal. Principal, interest and fees are kept apart, so the loan's balance and what it costs stay true.
 */
export const PaymentSheet: React.FC<{
  loan: Loan;
  payments: LoanPayment[];
  /** Pay this instalment (a number), make an extra payment (null), or change a payment already recorded. */
  target: { installmentNo: number | null } | { payment: LoanPayment };
  today: string;
  t: TranslateFn;
  onClose: () => void;
}> = ({ loan, payments, target, today, t, onClose }) => {
  const actions = useLoanActions();
  const existing = 'payment' in target ? target.payment : null;
  const state = useMemo(() => loanState(loan, payments, today), [loan, payments, today]);
  const unpaid = state.plan.filter((r) => !payments.some((p) => p.loanId === loan.id && p.installmentNo === r.n && p.id !== existing?.id));
  const first = existing ? existing.installmentNo : 'installmentNo' in target ? target.installmentNo : null;
  const [no, setNo] = useState<number | null>(first ?? null);
  const row = no
    ? (state.plan.find((r) => r.n === no) ?? (state.next?.n === no ? { ...state.next, principal: 0, interest: 0, balance: 0 } : undefined))
    : undefined;
  const fromSchedule = !!row && state.plan.length > 0;

  const [d, setD] = useState(() => ({
    id: existing?.id ?? newId(),
    paidOn: existing ? (existing.paidOn ?? '') : today,
    principal: existing ? String(existing.principal) : fromSchedule && row ? String(row.principal) : '',
    interest: existing ? String(existing.interest) : fromSchedule && row ? String(row.interest) : '',
    fees: existing ? String(existing.fees) : '',
    note: existing?.note ?? '',
  }));
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const pick = (value: string) => {
    const n = value ? Number(value) : null;
    setNo(n);
    const r = n ? state.plan.find((x) => x.n === n) : undefined;
    if (r) setD({ ...d, principal: String(r.principal), interest: String(r.interest) });
    else setD({ ...d, principal: '', interest: '' });
  };

  const principal = num(d.principal) ?? 0;
  const interest = num(d.interest) ?? 0;
  const fees = num(d.fees) ?? 0;
  const total = paymentTotal({ principal, interest, fees }, loan.currency);
  const owed = state.balance + (existing?.principal ?? 0);
  const errors = {
    amount: touched && total <= 0 ? t('loanPaymentAmountNeeded') : undefined,
    principal: touched && principal > owed + 0.005 ? t('loanMoreThanOwed') : undefined,
    date: touched && d.paidOn && d.paidOn > today ? t('loanFutureDate') : undefined,
  };

  const save = () => {
    setTouched(true);
    if (total <= 0 || principal > owed + 0.005 || (d.paidOn && d.paidOn > today)) return;
    const dueDate = no ? (state.plan.find((r) => r.n === no)?.date ?? (state.next?.n === no ? state.next.date : null)) : null;
    markSaved();
    actions.pay.mutate({
      id: existing?.id ?? (no ? `${loan.id}-${no}` : d.id),
      loanId: loan.id,
      installmentNo: no,
      dueDate: dueDate ?? existing?.dueDate ?? null,
      paidOn: d.paidOn || null,
      principal,
      interest,
      fees,
      note: d.note.trim() || null,
    });
    onClose();
  };
  const remove = async () => {
    if (!existing) return;
    if (!(await ask({ title: t('loanUnpayTitle'), message: t('loanUnpayMessage'), confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.unpay.mutate({ loanId: loan.id, id: existing.id });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={existing ? t('loanEditPayment') : no ? t('loanPayInstallment') : t('loanExtraPayment')}
      footer={
        <div className="flex gap-2">
          {existing && (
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
      {!existing && (
        <Select
          label={t('loanPays')}
          value={no ? String(no) : ''}
          onChange={(e) => pick(e.target.value)}
          options={[
            { value: '', label: t('loanExtraPayment') },
            ...unpaid.slice(0, 60).map((r) => ({ value: String(r.n), label: `#${r.n} · ${fmtDate(r.date, true)} · ${fmtMoney(r.payment, loan.currency)}` })),
            ...(unpaid.length === 0 && state.next ? [{ value: String(state.next.n), label: `#${state.next.n} · ${fmtDate(state.next.date, true)}` }] : []),
          ]}
        />
      )}
      {fromSchedule && row && (
        <p className="-mt-2 mb-3 text-footnote text-slate-500 dark:text-slate-400">
          {t('loanFromSchedule').replace('{amount}', fmtMoney(row.payment, loan.currency))}
        </p>
      )}
      <DatePicker label={t('loanPaidOn')} value={d.paidOn} error={errors.date} onChange={(e) => setD({ ...d, paidOn: e.target.value })} />
      <div className="grid grid-cols-3 gap-3">
        <Input
          label={t('loanPrincipalPart')}
          inputMode="decimal"
          value={d.principal}
          error={errors.principal}
          onChange={(e) => setD({ ...d, principal: e.target.value })}
        />
        <Input label={t('loanInterestPart')} inputMode="decimal" value={d.interest} onChange={(e) => setD({ ...d, interest: e.target.value })} />
        <Input label={t('loanFeesPart')} inputMode="decimal" value={d.fees} onChange={(e) => setD({ ...d, fees: e.target.value })} />
      </div>
      <p className="-mt-2 mb-4 text-footnote text-slate-700 dark:text-slate-200" aria-live="polite">
        {t('loanTotalPaid')}: <b>{fmtMoney(total, loan.currency)}</b>
        {errors.amount ? <span className="ml-2 font-medium text-rose-700 dark:text-rose-400">{errors.amount}</span> : null}
      </p>
      <Input label={t('eduNotes')} value={d.note} maxLength={300} onChange={(e) => setD({ ...d, note: e.target.value })} />
    </Modal>
  );
};
