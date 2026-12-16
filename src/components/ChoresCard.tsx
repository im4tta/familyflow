import { daysUntil } from '@shared/chores';
import type { TranslateFn, User } from '@shared/types';
import { Check, ClipboardCheck } from 'lucide-react';
import type React from 'react';
import { useChoreActions, useChores } from '../hooks/useChores';
import { Button, Card } from './UI';

/** Home's shortcut to the tasks that are waiting for you (or for anyone): up to three, each with a Done button. Nothing when there are none. */
export const ChoresCard: React.FC<{ user: User; t: TranslateFn; onOpen: () => void }> = ({ user, t, onOpen }) => {
  const { data } = useChores();
  const actions = useChoreActions();
  if (!data) return null;
  const byId = new Map(data.chores.map((c) => [c.id, c]));
  const mine = data.runs
    .filter((r) => r.status === 'open' && byId.has(r.choreId) && (!r.assignee || r.assignee === user.username))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  if (!mine.length) return null;
  return (
    <Card title={t('chHomeCard')} icon={<ClipboardCheck />} onClick={onOpen}>
      <ul className="space-y-2 px-4 pb-4">
        {mine.slice(0, 3).map((r) => {
          const c = byId.get(r.choreId);
          const late = daysUntil(r.dueDate, data.today);
          return (
            <li key={r.id} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-slate-900 dark:text-white">
                {c?.title}
                <span className={`font-normal ${late > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'}`}>
                  {' '}
                  · {late > 0 ? t(late === 1 ? 'chLateByOne' : 'chLateBy').replace('{n}', String(late)) : c?.time}
                </span>
              </span>
              <Button size="sm" icon={<Check />} onClick={() => actions.run.mutate({ runId: r.id, body: { action: 'done' } })}>
                {t('chDoneBtn')}
              </Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
