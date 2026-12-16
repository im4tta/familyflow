import { todayISO } from '@shared/dates';
import { type Settlement, settlementSchema } from '@shared/records';
import { MONEYS, type Money, nameKey } from '@shared/sharedCosts';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, RadioGroup } from '../UI';
import { AddPerson, uniqueNames } from './CostSheet';

export const blankPayment = (): Settlement => ({ id: newId(), date: todayISO(), from: '', to: '', amount: 0, currency: 'USD' });

const fieldLabel = 'mb-1.5 block text-footnote font-medium text-slate-600 dark:text-slate-300';

/** Record that someone paid someone back (all or part of what they owe). */
export const PaymentSheet: React.FC<{ initial: Settlement; isNew: boolean; people: string[]; t: TranslateFn; onClose: () => void }> = ({
  initial,
  isNew,
  people,
  t,
  onClose,
}) => {
  const actions = useRecordActions();
  const [d, setD] = useState({
    from: initial.from,
    to: initial.to,
    amount: initial.amount ? String(initial.amount) : '',
    currency: initial.currency as Money,
    date: initial.date,
  });
  const [extra, setExtra] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const names = uniqueNames([...people, ...extra, initial.from, initial.to, d.from, d.to]);

  const amount = num(d.amount);
  const draft: Settlement = { id: initial.id, date: d.date, from: d.from, to: d.to, amount: amount ?? 0, currency: d.currency, note: initial.note ?? null };
  const invalid = !d.from.trim() || !d.to.trim() || !amount || amount <= 0 || !settlementSchema.safeParse(draft).success;
  const same = !!d.from && !!d.to && nameKey(d.from) === nameKey(d.to);

  const save = () => {
    setTouched(true);
    if (invalid) return;
    markSaved();
    actions.save('settlement', draft);
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('scPaidTo').replace('{from}', d.from).replace('{to}', d.to),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('settlement', initial.id);
    onClose();
  };
  const pick = (field: 'from' | 'to', label: string) => (
    <fieldset className="m-0 mb-4 min-w-0 border-0 p-0">
      <legend className={fieldLabel}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {names.map((n) => (
          <Chip key={nameKey(n)} selected={nameKey(n) === nameKey(d[field])} onClick={() => setD({ ...d, [field]: n })}>
            {n}
          </Chip>
        ))}
      </div>
    </fieldset>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={t('scPayTitle')}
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
      {pick('from', t('scPayFrom'))}
      {pick('to', t('scPayTo'))}
      <AddPerson t={t} onAdd={(name) => setExtra([...extra, name])} />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('scAmount')}
          inputMode="decimal"
          value={d.amount}
          error={touched && !amount ? t('fieldRequired') : undefined}
          onChange={(e) => setD({ ...d, amount: e.target.value })}
        />
        <DatePicker label={t('date')} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
      </div>
      <RadioGroup
        label={t('currency')}
        options={MONEYS.map((m) => ({ value: m, label: m === 'USD' ? '$ USD' : '៛ KHR' }))}
        value={d.currency}
        onChange={(currency: Money) => setD({ ...d, currency })}
        gridCols={2}
      />
      {touched && invalid && (
        <p role="alert" className="text-footnote text-rose-700 dark:text-rose-400">
          {same ? t('scPayTo') : t('scErrPrecision')}
        </p>
      )}
    </Modal>
  );
};
