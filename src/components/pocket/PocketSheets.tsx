import { type PocketChild, WEEKDAY_NAMES } from '@shared/pocket';
import { MONEYS, type Money } from '@shared/sharedCosts';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { usePocketActions } from '../../hooks/usePocket';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, Input, Modal, RadioGroup, Select, Switch } from '../UI';

const CURRENCIES = MONEYS.map((m) => ({ value: m, label: m === 'USD' ? '$ USD' : '៛ KHR' }));
const POSITIVE = (v: number | undefined): v is number => v !== undefined && v > 0;

/** The weekly allowance: how much, in which money, on which day, and whether it is being credited. */
export const AllowanceSheet: React.FC<{ child: PocketChild; lang: 'en' | 'km'; t: TranslateFn; onClose: () => void }> = ({ child, lang, t, onClose }) => {
  const actions = usePocketActions();
  const [d, setD] = useState({
    amount: child.plan ? String(child.plan.amount) : '',
    currency: (child.plan?.currency ?? 'USD') as Money,
    weekday: String(child.plan?.weekday ?? 6),
    active: child.plan?.active ?? true,
  });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const amount = num(d.amount);

  const save = () => {
    setTouched(true);
    if (!POSITIVE(amount)) return;
    markSaved();
    actions.savePlan.mutate({ owner: child.username, amount, currency: d.currency, weekday: Number(d.weekday), active: d.active });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={`${t('pmAllowanceTitle')}: ${child.name}`}
      footer={
        <Button className="w-full" onClick={save}>
          {t('save')}
        </Button>
      }
    >
      <Input
        label={t('pmAmount')}
        inputMode="decimal"
        value={d.amount}
        error={touched && !POSITIVE(amount) ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, amount: e.target.value })}
      />
      <RadioGroup label={t('currency')} options={CURRENCIES} value={d.currency} onChange={(currency: Money) => setD({ ...d, currency })} gridCols={2} />
      <Select
        label={t('pmWeekday')}
        value={d.weekday}
        onChange={(e) => setD({ ...d, weekday: e.target.value })}
        options={WEEKDAY_NAMES[lang].map((name, i) => ({ value: String(i), label: name }))}
      />
      <Switch label={t('pmActive')} checked={d.active} onChange={(active) => setD({ ...d, active })} />
    </Modal>
  );
};

/** A parent adds money (a bonus) or takes some away. */
export const MoneySheet: React.FC<{ child: PocketChild; kind: 'bonus' | 'deduct'; t: TranslateFn; onClose: () => void }> = ({ child, kind, t, onClose }) => {
  const actions = usePocketActions();
  const [d, setD] = useState({ amount: '', currency: (child.plan?.currency ?? 'USD') as Money, note: '' });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const amount = num(d.amount);

  const save = () => {
    setTouched(true);
    if (!POSITIVE(amount)) return;
    markSaved();
    actions.addEntry.mutate({ owner: child.username, kind, amount, currency: d.currency, note: d.note.trim() || undefined });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={`${kind === 'bonus' ? t('pmAdd') : t('pmTake')}: ${child.name}`}
      footer={
        <Button className="w-full" onClick={save}>
          {t('save')}
        </Button>
      }
    >
      <Input
        label={t('pmAmount')}
        inputMode="decimal"
        value={d.amount}
        error={touched && !POSITIVE(amount) ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, amount: e.target.value })}
      />
      <RadioGroup label={t('currency')} options={CURRENCIES} value={d.currency} onChange={(currency: Money) => setD({ ...d, currency })} gridCols={2} />
      <Input label={t('pmNote')} value={d.note} maxLength={120} placeholder={t('pmNoteHint')} onChange={(e) => setD({ ...d, note: e.target.value })} />
    </Modal>
  );
};

/** A child asks to spend some of what is in their pocket. */
export const AskSheet: React.FC<{ child: PocketChild; t: TranslateFn; onClose: () => void }> = ({ child, t, onClose }) => {
  const actions = usePocketActions();
  const [d, setD] = useState({
    title: '',
    amount: '',
    currency: (child.plan?.currency ?? (child.balances.KHR !== undefined && child.balances.USD === undefined ? 'KHR' : 'USD')) as Money,
  });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const amount = num(d.amount);

  const save = () => {
    setTouched(true);
    if (!d.title.trim() || !POSITIVE(amount)) return;
    markSaved();
    actions.ask.mutate({ title: d.title.trim(), amount, currency: d.currency });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={t('pmAskTitle')}
      footer={
        <Button className="w-full" onClick={save}>
          {t('pmAsk')}
        </Button>
      }
    >
      <Input
        label={t('pmAskWhat')}
        value={d.title}
        maxLength={80}
        placeholder={t('pmAskHint')}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <Input
        label={t('pmAmount')}
        inputMode="decimal"
        value={d.amount}
        error={touched && !POSITIVE(amount) ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, amount: e.target.value })}
      />
      <RadioGroup label={t('currency')} options={CURRENCIES} value={d.currency} onChange={(currency: Money) => setD({ ...d, currency })} gridCols={2} />
    </Modal>
  );
};
