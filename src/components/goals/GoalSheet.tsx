import { childrenOf } from '@shared/children';
import type { Loan } from '@shared/loans';
import { GOAL_CATEGORIES, GOAL_STATUSES, type Goal, type GoalCategory } from '@shared/records';
import type { SavingsGoalWithEntries } from '@shared/schemas';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { personName } from '../documents/DocumentSheet';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, DatePicker, Input, Modal, Select, TextArea } from '../UI';

export const GOAL_CATEGORY_KEY: Record<GoalCategory, string> = {
  family: 'goalCatFamily',
  education: 'goalCatEducation',
  health: 'goalCatHealth',
  travel: 'goalCatTravel',
  home: 'goalCatHome',
  finance: 'goalCatFinance',
  other: 'goalCatOther',
};

export const blankGoal = (): Goal => ({ id: newId(), title: '', category: 'family', status: 'active', steps: [] });

/** Add or change a goal: what, whose, by when, and what its progress follows (its steps, a savings goal, a loan, or a figure typed in). */
export const GoalSheet: React.FC<{
  initial: Goal;
  isNew: boolean;
  caregivers: Caregiver[];
  savings: SavingsGoalWithEntries[];
  loans: Loan[];
  t: TranslateFn;
  onClose: () => void;
}> = ({ initial, isNew, caregivers, savings, loans, t, onClose }) => {
  const actions = useRecordActions();
  const [d, setD] = useState({
    ...initial,
    steps: initial.steps ?? [],
    manual: initial.progress === null || initial.progress === undefined ? '' : String(initial.progress),
  });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const manual = num(d.manual);
  const manualError = manual !== undefined && (manual < 0 || manual > 100) ? t('eduPercentRange') : undefined;
  const follows = d.steps.length > 0 || !!d.savingsGoalId || !!d.loanId;

  const save = () => {
    setTouched(true);
    if (!d.title.trim() || manualError) return;
    const done = d.status === 'done';
    markSaved();
    actions.save('goal', {
      id: d.id,
      title: d.title.trim(),
      category: d.category,
      childId: d.childId || null,
      targetDate: d.targetDate || null,
      status: d.status,
      progress: manual ?? null,
      steps: d.steps.filter((s) => s.title.trim()).map((s) => ({ ...s, title: s.title.trim() })),
      savingsGoalId: d.savingsGoalId || null,
      loanId: d.loanId || null,
      notes: d.notes?.trim() || null,
      completedOn: done ? (initial.completedOn ?? new Date().toLocaleDateString('sv-SE')) : null,
    });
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
    actions.remove('goal', d.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('goalAdd') : t('goalEdit')}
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
        label={t('eduTitle')}
        value={d.title}
        placeholder={t('goalTitleHint')}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('docCategory')}
          value={d.category}
          onChange={(e) => setD({ ...d, category: e.target.value as GoalCategory })}
          options={GOAL_CATEGORIES.map((c) => ({ value: c, label: t(GOAL_CATEGORY_KEY[c]) }))}
        />
        <Select
          label={t('eduStatus')}
          value={d.status}
          onChange={(e) => setD({ ...d, status: e.target.value as Goal['status'] })}
          options={GOAL_STATUSES.map((s) => ({ value: s, label: t(`goalSt${s[0].toUpperCase()}${s.slice(1)}`) }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('goalTargetDate')} value={d.targetDate ?? ''} onChange={(e) => setD({ ...d, targetDate: e.target.value })} />
        <Select
          label={t('goalAbout')}
          value={d.childId ?? ''}
          onChange={(e) => setD({ ...d, childId: e.target.value })}
          options={[{ value: '', label: t('docWholeFamily') }, ...childrenOf(caregivers).map((c) => ({ value: c.id, label: personName(c) }))]}
        />
      </div>

      <fieldset className="mb-4">
        <legend className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('goalSteps')}</legend>
        <div className="space-y-2">
          {d.steps.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={s.done}
                aria-label={`${s.title || t('goalSteps')}: ${t('eduDone')}`}
                onChange={() => setD({ ...d, steps: d.steps.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })}
                className="size-6 shrink-0 accent-primary"
              />
              <input
                aria-label={t('goalStepName')}
                value={s.title}
                maxLength={120}
                onChange={(e) => setD({ ...d, steps: d.steps.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-edge bg-white px-3 text-base dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              <button
                type="button"
                aria-label={`${t('delete')} ${s.title}`}
                onClick={() => setD({ ...d, steps: d.steps.filter((_, j) => j !== i) })}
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
          onClick={() => setD({ ...d, steps: [...d.steps, { id: newId(), title: '', done: false }] })}
        >
          {t('goalAddStep')}
        </Button>
      </fieldset>

      {savings.length > 0 && (
        <Select
          label={t('goalFollowSavings')}
          value={d.savingsGoalId ?? ''}
          onChange={(e) => setD({ ...d, savingsGoalId: e.target.value })}
          options={[{ value: '', label: '—' }, ...savings.map((s) => ({ value: s.id, label: s.title }))]}
        />
      )}
      {loans.length > 0 && (
        <Select
          label={t('goalFollowLoan')}
          value={d.loanId ?? ''}
          onChange={(e) => setD({ ...d, loanId: e.target.value })}
          options={[{ value: '', label: '—' }, ...loans.map((l) => ({ value: l.id, label: l.name }))]}
        />
      )}
      {!follows && (
        <Input label={t('goalProgress')} inputMode="decimal" value={d.manual} error={manualError} onChange={(e) => setD({ ...d, manual: e.target.value })} />
      )}
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
    </Modal>
  );
};
