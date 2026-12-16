import { CHORE_KINDS, type Chore, type ChoreKind, choreProblem, DEFAULT_TIME, isoWeekday, type Recurrence, type Unit } from '@shared/chores';
import { parseISODate } from '@shared/dates';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useChoreActions } from '../../hooks/useChores';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { Button, Chip, DatePicker, Input, Modal, RadioGroup, Switch, uiLocale } from '../UI';

type Draft = Chore & { isNew: boolean };

export const blankChore = (today: string): Draft => ({
  id: newId(),
  title: '',
  kind: 'chore',
  recurrence: { type: 'weekly', days: [isoWeekday(today)] },
  time: DEFAULT_TIME,
  startDate: today,
  endDate: null,
  assignees: [],
  rotate: false,
  remindBefore: 0,
  active: true,
  note: null,
  isNew: true,
});

const KIND_KEY: Record<ChoreKind, string> = {
  chore: 'chKindChore',
  maintenance: 'chKindMaintenance',
  supply: 'chKindSupply',
  school: 'chKindSchool',
  other: 'chKindOther',
};
const UNIT_KEY: Record<Unit, string> = { days: 'chUnitDays', weeks: 'chUnitWeeks', months: 'chUnitMonths' };
const TYPES: Recurrence['type'][] = ['daily', 'weekly', 'monthly', 'every', 'afterDone'];
const TYPE_KEY: Record<Recurrence['type'], string> = { daily: 'chDaily', weekly: 'chWeekly', monthly: 'chMonthly', every: 'chEvery', afterDone: 'chAfterDone' };

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

/** Monday to Sunday, written in the app's language. */
export const weekdayName = (isoDay: number, style: 'short' | 'long' = 'short') =>
  new Date(2026, 9, 11 + isoDay).toLocaleDateString(uiLocale(), { weekday: style }); // 12 October 2026 is a Monday

/** "Every Mon, Thu", "Day 15 of each month", "7 days after it was done". */
export const scheduleText = (t: TranslateFn, r: Recurrence): string => {
  switch (r.type) {
    case 'daily':
      return t('chSchedDaily');
    case 'weekly':
      return fill(t('chSchedWeekly'), {
        days: [...r.days]
          .sort((a, b) => a - b)
          .map((d) => weekdayName(d))
          .join(', '),
      });
    case 'monthly':
      return fill(t('chSchedMonthly'), { n: r.day });
    case 'every':
      return fill(t('chSchedEvery'), { n: r.every, unit: t(UNIT_KEY[r.unit]) });
    case 'afterDone':
      return fill(t('chSchedAfter'), { n: r.every, unit: t(UNIT_KEY[r.unit]) });
  }
};

/** What a schedule becomes when the kind of repeat is changed: the part that still makes sense is kept. */
const recurrenceOf = (type: Recurrence['type'], prev: Recurrence, startDate: string): Recurrence => {
  switch (type) {
    case 'daily':
      return { type };
    case 'weekly':
      return { type, days: prev.type === 'weekly' ? prev.days : [isoWeekday(startDate)] };
    case 'monthly':
      return { type, day: prev.type === 'monthly' ? prev.day : parseISODate(startDate).getDate() };
    case 'every':
      return {
        type,
        every: prev.type === 'every' || prev.type === 'afterDone' ? prev.every : 2,
        unit: prev.type === 'every' || prev.type === 'afterDone' ? prev.unit : 'weeks',
      };
    case 'afterDone':
      return {
        type,
        every: prev.type === 'every' || prev.type === 'afterDone' ? prev.every : 7,
        unit: prev.type === 'every' || prev.type === 'afterDone' ? prev.unit : 'days',
      };
  }
};

/** Add or change a recurring task: what, how often, when to remind, who does it, and an optional heads-up. */
export const ChoreSheet: React.FC<{
  chore: Chore | null;
  isNew: boolean;
  accounts: { username: string; name: string }[];
  onClose: () => void;
  t: TranslateFn;
}> = ({ chore, isNew, accounts, onClose, t }) => {
  const actions = useChoreActions();
  const [draft, setDraft] = useState<Draft | null>(chore ? { ...chore, isNew } : null);
  const [touched, setTouched] = useState(false);
  if (!draft) return null;
  const set = (patch: Partial<Chore>) => setDraft({ ...draft, ...patch });
  const r = draft.recurrence;

  const titleError = touched && !draft.title.trim() ? t('fieldRequired') : undefined;
  const { isNew: _isNew, ...saved } = draft;
  const clean: Chore = { ...saved, title: draft.title.trim(), note: draft.note?.trim() || null, rotate: draft.rotate && draft.assignees.length > 1 };
  const problem = choreProblem(clean);

  const save = () => {
    setTouched(true);
    if (problem) return;
    actions.save.mutate(clean);
    onClose();
  };
  const remove = async () => {
    if (!(await ask({ title: t('chDeleteTitle'), message: draft.title, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.remove.mutate(draft.id);
    onClose();
  };
  const toggleWho = (username: string) =>
    set({ assignees: draft.assignees.includes(username) ? draft.assignees.filter((u) => u !== username) : [...draft.assignees, username] });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={isNew ? t('chAdd') : t('chEdit')}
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
      <Input label={t('chName')} value={draft.title} maxLength={120} error={titleError} onChange={(e) => set({ title: e.target.value })} />
      <RadioGroup
        label={t('chKind')}
        value={draft.kind}
        onChange={(kind) => set({ kind })}
        options={CHORE_KINDS.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))}
      />

      <RadioGroup
        label={t('chRepeat')}
        value={r.type}
        onChange={(type: Recurrence['type']) => set({ recurrence: recurrenceOf(type, r, draft.startDate) })}
        options={TYPES.map((x) => ({ value: x, label: t(TYPE_KEY[x]) }))}
      />
      {r.type === 'weekly' && (
        <fieldset className="m-0 mb-4 flex min-w-0 flex-wrap gap-2 border-0 p-0">
          <legend className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('chWeekdays')}</legend>
          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
            const on = r.days.includes(d);
            return (
              <Chip
                key={d}
                selected={on}
                onClick={() => set({ recurrence: { type: 'weekly', days: on ? r.days.filter((x) => x !== d) : [...r.days, d].sort() } })}
              >
                {weekdayName(d)}
              </Chip>
            );
          })}
        </fieldset>
      )}
      {r.type === 'monthly' && (
        <Input
          label={t('chDayOfMonth')}
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          value={r.day}
          onChange={(e) => set({ recurrence: { type: 'monthly', day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) } })}
        />
      )}
      {(r.type === 'every' || r.type === 'afterDone') && (
        <>
          <Input
            label={t('chEveryN')}
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            value={r.every}
            onChange={(e) => set({ recurrence: { ...r, every: Math.max(1, Math.min(365, Math.floor(Number(e.target.value)) || 1)) } })}
          />
          <RadioGroup
            value={r.unit}
            onChange={(unit: Unit) => set({ recurrence: { ...r, unit } })}
            options={(['days', 'weeks', 'months'] as Unit[]).map((u) => ({ value: u, label: t(UNIT_KEY[u]) }))}
          />
          <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t(r.type === 'afterDone' ? 'chAfterDoneHelp' : 'chEveryHelp')}</p>
        </>
      )}

      <Input label={t('chTime')} type="time" value={draft.time} onChange={(e) => set({ time: e.target.value })} />
      <DatePicker label={t('chStart')} value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} />

      <p className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('chWho')}</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Chip selected={draft.assignees.length === 0} onClick={() => set({ assignees: [], rotate: false })}>
          {t('chAnyone')}
        </Chip>
        {accounts.map((a) => (
          <Chip key={a.username} selected={draft.assignees.includes(a.username)} onClick={() => toggleWho(a.username)}>
            {a.name}
          </Chip>
        ))}
      </div>
      {draft.assignees.length > 1 && (
        <div className="mb-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-body text-slate-800 dark:text-slate-100">{t('chRotate')}</span>
            <Switch checked={draft.rotate} onChange={(rotate) => set({ rotate })} label={t('chRotate')} />
          </div>
          <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{t('chRotateHelp')}</p>
        </div>
      )}

      <p className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('chHeadsUp')}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {[0, 1, 2, 3, 7].map((n) => (
          <Chip key={n} selected={draft.remindBefore === n} onClick={() => set({ remindBefore: n })}>
            {n === 0 ? t('chNoHeadsUp') : fill(t('chDaysBefore'), { n })}
          </Chip>
        ))}
      </div>

      <Input label={t('chNote')} value={draft.note ?? ''} maxLength={500} onChange={(e) => set({ note: e.target.value })} />
      {!isNew && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-body text-slate-800 dark:text-slate-100">{t('chActive')}</span>
          <Switch checked={draft.active} onChange={(active) => set({ active })} label={t('chActive')} />
        </div>
      )}
      {touched && problem && draft.title.trim() && <p className="mt-2 text-footnote text-rose-700 dark:text-rose-400">{problem}</p>}
    </Modal>
  );
};
