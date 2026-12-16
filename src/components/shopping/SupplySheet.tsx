import { todayISO } from '@shared/dates';
import type { Supply } from '@shared/shopping';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, DatePicker, Input, Modal, Switch } from '../UI';

export const blankSupply = (): Supply => ({ id: newId(), name: '', everyDays: 30, lastBought: todayISO(), remind: true });

/** Add or change a home supply: what it is, about how long one lot lasts, when it was last bought, and whether to put it on the list in time. */
export const SupplySheet: React.FC<{ initial: Supply; isNew: boolean; t: TranslateFn; onClose: () => void }> = ({ initial, isNew, t, onClose }) => {
  const actions = useRecordActions();
  const [d, setD] = useState({ name: initial.name, everyDays: String(initial.everyDays), lastBought: initial.lastBought, remind: initial.remind });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const every = num(d.everyDays);
  const everyOk = every !== undefined && Number.isInteger(every) && every >= 1 && every <= 730;

  const save = () => {
    setTouched(true);
    if (!d.name.trim() || !everyOk || !d.lastBought) return;
    markSaved();
    actions.save('supply', { id: initial.id, name: d.name.trim(), everyDays: every, lastBought: d.lastBought, remind: d.remind });
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', d.name),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('supply', initial.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={isNew ? t('shSupplyAdd') : t('shSupplyEdit')}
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
        label={t('shSupplyName')}
        value={d.name}
        maxLength={60}
        placeholder={t('shSupplyNameHint')}
        error={touched && !d.name.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, name: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('shEveryDays')}
          inputMode="numeric"
          value={d.everyDays}
          error={touched && !everyOk ? t('fieldRequired') : undefined}
          onChange={(e) => setD({ ...d, everyDays: e.target.value })}
        />
        <DatePicker label={t('shLastBought')} value={d.lastBought} onChange={(e) => setD({ ...d, lastBought: e.target.value })} />
      </div>
      <Switch label={t('shRemind')} checked={d.remind} onChange={(remind) => setD({ ...d, remind })} />
    </Modal>
  );
};
