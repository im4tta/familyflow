import { todayISO } from '@shared/dates';
import type { SharedCost } from '@shared/records';
import { MONEYS, type Money, moneyText, nameKey, type SplitProblem, splitProblem, toMinor } from '@shared/sharedCosts';
import type { TranslateFn } from '@shared/types';
import { Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, RadioGroup } from '../UI';

const PROBLEM_KEY: Record<SplitProblem, string> = {
  precision: 'scErrPrecision',
  nobody: 'scErrNobody',
  duplicate: 'scErrDuplicate',
  amounts: 'scErrAmounts',
};

/** Names, once each however they are spelled, in the order first given. */
export const uniqueNames = (names: readonly string[]): string[] => {
  const seen = new Set<string>();
  return names.map((n) => n.trim()).filter((n) => n && !seen.has(nameKey(n)) && seen.add(nameKey(n)));
};

const fieldLabel = 'mb-1.5 block text-footnote font-medium text-slate-600 dark:text-slate-300';

/** Who can be picked: the family and anyone already used. Another person can be added by name (an uncle, a neighbour). */
const PeopleChips: React.FC<{
  label: string;
  names: string[];
  selected: (name: string) => boolean;
  onPick: (name: string) => void;
}> = ({ label, names, selected, onPick }) => (
  <fieldset className="m-0 mb-4 min-w-0 border-0 p-0">
    <legend className={fieldLabel}>{label}</legend>
    <div className="flex flex-wrap gap-2">
      {names.map((n) => (
        <Chip key={nameKey(n)} selected={selected(n)} onClick={() => onPick(n)}>
          {n}
        </Chip>
      ))}
    </div>
  </fieldset>
);

export const AddPerson: React.FC<{ t: TranslateFn; onAdd: (name: string) => void }> = ({ t, onAdd }) => {
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    onAdd(name.trim());
    setName('');
  };
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <Input
          label={t('scAddPerson')}
          value={name}
          maxLength={40}
          placeholder={t('scPersonName')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
      </div>
      <Button variant="secondary" className="mb-4" icon={<Plus />} onClick={add} aria-label={t('scAddPerson')} />
    </div>
  );
};

export const blankCost = (people: string[]): SharedCost => ({
  id: newId(),
  title: '',
  date: todayISO(),
  amount: 0,
  currency: 'USD',
  paidBy: people[0] ?? '',
  split: 'equal',
  parts: people.map((name) => ({ name })),
});

/** Add or change a shared cost: what, how much, who paid, who shares it and whether equally or by amounts. */
export const CostSheet: React.FC<{ initial: SharedCost; isNew: boolean; people: string[]; t: TranslateFn; onClose: () => void }> = ({
  initial,
  isNew,
  people,
  t,
  onClose,
}) => {
  const actions = useRecordActions();
  const [d, setD] = useState({
    title: initial.title,
    amount: initial.amount ? String(initial.amount) : '',
    currency: initial.currency as Money,
    date: initial.date,
    paidBy: initial.paidBy,
    split: initial.split,
    members: initial.parts.map((p) => p.name),
    amounts: Object.fromEntries(initial.parts.map((p) => [nameKey(p.name), p.amount ? String(p.amount) : ''])),
  });
  const [extra, setExtra] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const names = uniqueNames([...people, ...extra, ...initial.parts.map((p) => p.name), initial.paidBy, ...d.members, d.paidBy]);

  const total = num(d.amount);
  const record = (): SharedCost => ({
    id: initial.id,
    title: d.title.trim(),
    date: d.date,
    amount: total ?? 0,
    currency: d.currency,
    paidBy: d.paidBy,
    split: d.split,
    parts: d.members.map((name) => ({ name, amount: d.split === 'amounts' ? (num(d.amounts[nameKey(name)] ?? '') ?? 0) : null })),
    note: initial.note ?? null,
  });
  const draft = record();
  const problem = total === undefined || total <= 0 ? null : splitProblem(draft);
  const missing = !d.title.trim() || !total || total <= 0 || !d.paidBy.trim() || !d.date;
  const left = toMinor(draft.amount, d.currency) - draft.parts.reduce((s, p) => s + toMinor(p.amount ?? 0, d.currency), 0);

  const toggle = (name: string) =>
    setD({ ...d, members: d.members.some((m) => nameKey(m) === nameKey(name)) ? d.members.filter((m) => nameKey(m) !== nameKey(name)) : [...d.members, name] });
  const add = (name: string) => {
    setExtra([...extra, name]);
    setD({ ...d, members: uniqueNames([...d.members, name]), paidBy: d.paidBy || name });
  };

  const save = () => {
    setTouched(true);
    if (missing || problem) return;
    markSaved();
    actions.save('sharedCost', draft);
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', d.title),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('sharedCost', initial.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('scAdd') : t('scEdit')}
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
      <Input
        label={t('scTitleLabel')}
        value={d.title}
        maxLength={120}
        placeholder={t('scTitleHint')}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('scAmount')}
          inputMode="decimal"
          value={d.amount}
          error={touched && !total ? t('fieldRequired') : undefined}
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

      <PeopleChips label={t('scWhoPaid')} names={names} selected={(n) => nameKey(n) === nameKey(d.paidBy)} onPick={(n) => setD({ ...d, paidBy: n })} />
      <PeopleChips label={t('scWhoShares')} names={names} selected={(n) => d.members.some((m) => nameKey(m) === nameKey(n))} onPick={toggle} />
      <AddPerson t={t} onAdd={add} />

      <RadioGroup
        label={t('scSplit')}
        options={[
          { value: 'equal', label: t('scSplitEqual') },
          { value: 'amounts', label: t('scSplitAmounts') },
        ]}
        value={d.split}
        onChange={(split: 'equal' | 'amounts') => setD({ ...d, split })}
        gridCols={2}
      />
      {d.split === 'amounts' && d.members.length > 0 && (
        <div className="mb-4 space-y-2">
          {d.members.map((name) => (
            <Input
              key={nameKey(name)}
              label={name}
              inputMode="decimal"
              value={d.amounts[nameKey(name)] ?? ''}
              onChange={(e) => setD({ ...d, amounts: { ...d.amounts, [nameKey(name)]: e.target.value } })}
            />
          ))}
          {total !== undefined && total > 0 && left !== 0 && (
            <p className="text-footnote text-amber-800 dark:text-amber-300">
              {(left > 0 ? t('scLeft') : t('scOver')).replace('{amount}', moneyText(Math.abs(left), d.currency))}
            </p>
          )}
        </div>
      )}
      {touched && problem && (
        <p role="alert" className="text-footnote text-rose-700 dark:text-rose-400">
          {t(PROBLEM_KEY[problem])}
        </p>
      )}
    </Modal>
  );
};
