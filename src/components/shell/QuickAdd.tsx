import { formatAmount } from '@shared/constants';
import { todayISO } from '@shared/dates';
import { similarExpenses, similarHealthRecords, similarMilestones, similarTrips } from '@shared/duplicates';
import type { TranslateFn } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import type React from 'react';
import { useState } from 'react';
import { BOOTSTRAP_KEY } from '../../hooks';
import type { Bootstrap } from '../../services/api';
import { ApiError, saveExpense, saveHealthRecord, saveMilestone, saveTrip } from '../../services/api';
import { newId } from '../../services/id';
import { confirmNotDuplicate, useDiscardGuard } from '../safety';
import { toast } from '../Toast';
import { Button, DatePicker, Input, Modal, Select } from '../UI';

export type QuickAddType = 'Expense' | 'Health' | 'Trip' | 'Milestone';

interface Props {
  type: QuickAddType;
  initial?: Record<string, string>;
  t: TranslateFn;
  onClose: () => void;
}

/** One small sheet for "add something quickly" from the Dashboard and Calendar. */
export const QuickAdd: React.FC<Props> = ({ type, initial, t, onClose }) => {
  const qc = useQueryClient();
  const [data, setData] = useState<Record<string, string>>({ date: todayISO(), ...initial });
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: string) => setData((d) => ({ ...d, [k]: v }));

  const { guard, markSaved } = useDiscardGuard(t, true, data);
  const [errors, setErrors] = useState<{ title?: string; amount?: string }>({});

  const submit = async () => {
    const amount = Number.parseFloat(data.amount ?? '');
    const found: typeof errors = {};
    if (!data.title?.trim()) found.title = t('fieldRequired');
    if (type === 'Expense' && !(amount > 0)) found.amount = t('amountInvalid');
    setErrors(found);
    if (found.title || found.amount || !data.title) return;
    const id = newId();
    const date = data.date || todayISO();
    const title = data.title.trim();
    // Same duplicate check as the full forms, against what is already loaded.
    const existing = qc.getQueryData<Bootstrap>(BOOTSTRAP_KEY)?.data;
    if (existing) {
      const similar =
        type === 'Expense'
          ? similarExpenses({ id, title, amount, category: (data.category as any) || 'Other', date, isSubscription: false }, existing.expenses).map(
              (e) => `${e.title} · ${e.date} · ${formatAmount(e)}`,
            )
          : type === 'Health'
            ? similarHealthRecords({ id, title, type: (data.type || 'Visit') as 'Visit', date, status: 'Scheduled' }, existing.health).map(
                (r) => `${r.title} · ${r.date}`,
              )
            : type === 'Trip'
              ? similarTrips({ id, title, location: '', startDate: data.startDate || date, endDate: date, status: 'Planning', todos: [] }, existing.trips).map(
                  (x) => `${x.title} · ${x.startDate}`,
                )
              : similarMilestones({ id, title, category: 'Physical', ageMonth: 0, completed: true }, existing.milestones).map((m) => m.title);
      if (!(await confirmNotDuplicate(t, similar))) return;
    }
    setSaving(true);
    try {
      if (type === 'Expense') {
        await saveExpense({ id, title, amount, category: (data.category as any) || 'Other', date, isSubscription: false });
      } else if (type === 'Health') {
        const kind = (data.type || 'Visit') as 'Visit';
        await saveHealthRecord({
          id,
          title: data.title.trim(),
          type: kind,
          date,
          status: kind === ('Medication' as string) || kind === ('Illness' as string) ? 'Active' : 'Scheduled',
          notes: data.notes,
          time: data.time ?? '',
        });
      } else if (type === 'Trip') {
        await saveTrip({
          id,
          title: data.title.trim(),
          location: data.location ?? '',
          startDate: data.startDate || date,
          endDate: data.endDate || data.startDate || date,
          status: 'Planning',
          todos: [],
        });
      } else {
        await saveMilestone({
          id,
          title: data.title.trim(),
          category: (data.category as any) || 'Physical',
          ageMonth: Number.parseInt(data.ageMonth || '0', 10),
          completed: true,
          dateCompleted: todayISO(),
        });
      }
      await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
      markSaved();
      toast(t('saved'));
      onClose();
    } catch (e) {
      toast(
        e instanceof ApiError && e.issues?.[0] ? `${e.issues[0].path}: ${e.issues[0].message}` : e instanceof Error ? e.message : t('networkError'),
        'error',
      );
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} guard={guard} title={`${t('quickAdd')} ${t(type.toLowerCase() as any)}`}>
      <div className="space-y-4">
        <Input
          label={t('title')}
          value={data.title ?? ''}
          error={errors.title}
          onChange={(e) => {
            set('title', e.target.value);
            setErrors((x) => ({ ...x, title: undefined }));
          }}
          autoFocus
          enterKeyHint="done"
        />
        {type === 'Expense' && (
          <Input
            label={t('amount')}
            type="number"
            inputMode="decimal"
            min={0}
            value={data.amount ?? ''}
            error={errors.amount}
            onChange={(e) => {
              set('amount', e.target.value);
              setErrors((x) => ({ ...x, amount: undefined }));
            }}
          />
        )}
        {type === 'Health' && (
          <Select
            label={t('category')}
            options={['Visit', 'Vaccine', 'Medication', 'Illness', 'Grooming'].map((v) => ({ value: v, label: t(v.toLowerCase() as any) || v }))}
            value={data.type || 'Visit'}
            onChange={(e) => set('type', e.target.value)}
          />
        )}
        <DatePicker label={t('date')} value={data.date ?? todayISO()} onChange={(e) => set('date', e.target.value)} />
        <div className="flex justify-end pt-2">
          <Button size="lg" onClick={submit} disabled={saving}>
            {saving ? t('saving') : t('save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
