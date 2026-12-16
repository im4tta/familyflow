import { type Estimate, type Task, type TripPlan, taskDue, taskState } from '@shared/tripPlan';
import type { TranslateFn } from '@shared/types';
import { Check, Plus } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { Badge, Button, EmptyState, Input, List, ListRow, Modal } from '../UI';
import { dateText, fill, taskTitle } from './format';
import { NumberField } from './NumberField';

interface Props {
  plan: TripPlan;
  est: Estimate;
  today: string;
  t: TranslateFn;
  change: (next: TripPlan) => void;
}

/** A round tick box with a 44px tap area; the row itself opens the task. */
const Tick: React.FC<{ done: boolean; label: string; onToggle: () => void }> = ({ done, label, onToggle }) => (
  <button
    type="button"
    aria-pressed={done}
    aria-label={label}
    onClick={onToggle}
    className="relative flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 transition after:absolute after:-inset-[11px] after:content-[''] data-[done=true]:border-emerald-600 data-[done=true]:bg-emerald-600 data-[done=false]:border-edge dark:data-[done=false]:border-edge-dark"
    data-done={done}
  >
    {done && <Check size={14} strokeWidth={3} className="text-white" aria-hidden="true" />}
  </button>
);

/** The to-do list in the order things are due, counted back from the departure. A tick is saved at once. */
export const TripChecklist: React.FC<Props> = ({ plan, est, today, t, change }) => {
  const [editing, setEditing] = useState<(Task & { isNew: boolean }) | null>(null);
  const sorted = useMemo(() => [...plan.tasks].sort((a, b) => b.offsetDays - a.offsetDays), [plan.tasks]);
  const open = sorted.filter((x) => !x.done);
  const done = sorted.filter((x) => x.done);

  const toggle = (task: Task) => change({ ...plan, tasks: plan.tasks.map((x) => (x.id === task.id ? { ...x, done: !x.done } : x)) });
  const save = () => {
    if (!editing || !(editing.key ? true : editing.title.trim())) return;
    const { isNew, ...task } = editing;
    // Renaming a built-in task turns it into the family's own wording.
    const original = plan.tasks.find((x) => x.id === task.id);
    const renamed = !!original?.key && task.title.trim() !== '' && task.title !== taskTitle(t, original);
    const next: Task = { ...task, title: task.title.trim(), key: renamed ? undefined : task.key };
    change({ ...plan, tasks: isNew ? [...plan.tasks, next] : plan.tasks.map((x) => (x.id === next.id ? next : x)) });
    setEditing(null);
  };
  const remove = async () => {
    if (!editing || !(await ask({ title: t('deleteTitle'), message: taskTitle(t, editing), confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' })))
      return;
    change({ ...plan, tasks: plan.tasks.filter((x) => x.id !== editing.id) });
    setEditing(null);
  };

  const row = (task: Task) => {
    const state = taskState(task, est.departure, today);
    const title = taskTitle(t, task);
    return (
      <ListRow
        key={task.id}
        leading={<Tick done={task.done} label={`${t('tripDocStatusDone')}: ${title}`} onToggle={() => toggle(task)} />}
        wrap
        title={<span className={task.done ? 'line-through text-slate-500 dark:text-slate-400' : ''}>{title}</span>}
        subtitle={[fill(t('tripTaskDue'), { date: dateText(taskDue(task, est.departure)) }), task.owner].filter(Boolean).join(' · ')}
        trailing={
          state === 'overdue' ? <Badge color="red">{t('tripOverdue')}</Badge> : state === 'soon' ? <Badge color="yellow">{t('tripSoon')}</Badge> : undefined
        }
        onClick={() => setEditing({ ...task, title: title, isNew: false })}
      />
    );
  };

  return (
    <div className="space-y-4">
      <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setEditing({ id: newId(), title: '', offsetDays: 30, done: false, isNew: true })}>
        {t('tripAddTask')}
      </Button>
      {open.length === 0 ? <EmptyState icon={<Check />} title={t('tripNothingDue')} /> : <List>{open.map(row)}</List>}
      {done.length > 0 && <List>{done.map(row)}</List>}

      <Modal
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.isNew ? t('tripAddTask') : t('tripEditTask')}
        footer={
          <div className="flex gap-2">
            {editing && !editing.isNew && (
              <Button variant="danger" onClick={remove}>
                {t('delete')}
              </Button>
            )}
            <Button className="flex-1" onClick={save} disabled={!editing?.title.trim()}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {editing && (
          <div>
            <Input label={t('tripTaskTitle')} value={editing.title} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            <NumberField
              label={t('tripTaskOffset')}
              value={editing.offsetDays}
              integer
              min={0}
              max={1500}
              onCommit={(offsetDays) => setEditing((cur) => (cur ? { ...cur, offsetDays } : cur))}
            />
            <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">
              {fill(t('tripTaskDue'), { date: dateText(taskDue(editing, est.departure)) })}
            </p>
            <Input label={t('tripOwner')} value={editing.owner ?? ''} maxLength={60} onChange={(e) => setEditing({ ...editing, owner: e.target.value })} />
            <Input label={t('dateNote')} value={editing.note ?? ''} maxLength={1000} onChange={(e) => setEditing({ ...editing, note: e.target.value })} />
          </div>
        )}
      </Modal>
    </div>
  );
};
