import { type Chore, type ChoreKind, type ChoreRun, choreHealth, daysUntil, nextDue } from '@shared/chores';
import { todayISO } from '@shared/dates';
import { isParent } from '@shared/permissions';
import type { TranslateFn, User } from '@shared/types';
import { Check, ClipboardCheck, Clock, Droplets, GraduationCap, Plus, RotateCcw, SkipForward, UserRound, Users, Wrench } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useChoreActions, useChores } from '../../hooks/useChores';
import { toast } from '../Toast';
import { AddButton, Badge, Button, Card, EmptyState, IconTile, List, ListRow, Modal, PageHero, ProgressBar, Section, type Tone, uiLocale } from '../UI';
import { blankChore, ChoreSheet, scheduleText } from './ChoreSheet';

interface Props {
  user: User;
  t: TranslateFn;
}

const ICON: Record<ChoreKind, React.ReactNode> = {
  chore: <ClipboardCheck />,
  maintenance: <Wrench />,
  supply: <Droplets />,
  school: <GraduationCap />,
  other: <ClipboardCheck />,
};
const TONE: Record<ChoreKind, Tone> = { chore: 'purple', maintenance: 'orange', supply: 'blue', school: 'teal', other: 'gray' };

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' });

/** Tapping a task opens this: done, remind me later, hand it over, or skip it this time. */
const RunSheet: React.FC<{
  run: ChoreRun;
  chore: Chore;
  accounts: { username: string; name: string }[];
  /** Skipping a task and handing it to someone else are for parents; a child can finish it or ask to be reminded. */
  parent: boolean;
  onClose: () => void;
  t: TranslateFn;
}> = ({ run, chore, accounts, parent, onClose, t }) => {
  const actions = useChoreActions();
  const act = (body: Parameters<typeof actions.run.mutate>[0]['body'], message?: string) => {
    actions.run.mutate({ runId: run.id, body });
    if (message) toast(message);
    onClose();
  };
  return (
    <Modal isOpen onClose={onClose} title={chore.title}>
      <div className="space-y-2.5">
        <Button className="w-full" icon={<Check />} onClick={() => act({ action: 'done' })}>
          {t('chDoneBtn')}
        </Button>
        <Button className="w-full" variant="secondary" icon={<Clock />} onClick={() => act({ action: 'snooze', minutes: 30 }, t('chSnoozed'))}>
          {t('chSnoozeBtn')}
        </Button>
        {parent && (
          <Button className="w-full" variant="outline" icon={<SkipForward />} onClick={() => act({ action: 'skip' })}>
            {t('chSkipBtn')}
          </Button>
        )}
      </div>
      {parent && (
        <>
          <p className="mb-2 mt-5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('chPickWho')}</p>
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => (
              <Button
                key={a.username}
                size="sm"
                variant={a.username === run.assignee ? 'primary' : 'outline'}
                icon={<UserRound />}
                onClick={() => act({ action: 'reassign', to: a.username })}
              >
                {a.name}
              </Button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
};

/**
 * Tasks & chores: what needs doing at home now (with a tick to finish it), what is coming, every recurring task with its schedule, and
 * how the household is doing. Reminders arrive in the app, as a push, and in Telegram with Done, Reassign and Remind buttons.
 */
export const ChoresView: React.FC<Props> = ({ user, t }) => {
  const parent = isParent(user.role);
  const { data } = useChores();
  const actions = useChoreActions();
  const today = data?.today || todayISO();
  const chores = data?.chores ?? [];
  const runs = data?.runs ?? [];
  const accounts = data?.accounts ?? [];

  const [editing, setEditing] = useState<{ chore: Chore; isNew: boolean } | null>(null);
  const [acting, setActing] = useState<string | null>(null);

  const byId = useMemo(() => new Map(chores.map((c) => [c.id, c])), [chores]);
  const nameOf = (username: string | null | undefined) => (username ? (accounts.find((a) => a.username === username)?.name ?? username) : t('chUnassigned'));

  const open = runs
    .filter((r) => r.status === 'open' && byId.has(r.choreId))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (byId.get(a.choreId)?.time ?? '').localeCompare(byId.get(b.choreId)?.time ?? ''));
  // Yours first: a task for someone else is shown, but below.
  const mineFirst = [...open.filter((r) => !r.assignee || r.assignee === user.username), ...open.filter((r) => r.assignee && r.assignee !== user.username)];
  const comingUp = chores
    .filter((c) => c.active && !open.some((r) => r.choreId === c.id))
    .map((c) => ({ c, day: nextDue(c, today) }))
    .filter((x): x is { c: Chore; day: string } => !!x.day && daysUntil(today, x.day) <= 7)
    .sort((a, b) => a.day.localeCompare(b.day) || a.c.time.localeCompare(b.c.time));
  const recent = runs.filter((r) => r.status === 'done' && byId.has(r.choreId)).slice(0, 6);
  const health = choreHealth(runs, today);

  const lateText = (r: ChoreRun) => {
    const late = daysUntil(r.dueDate, today);
    return late <= 0 ? '' : late === 1 ? t('chLateByOne') : fill(t('chLateBy'), { n: late });
  };
  const add = () => setEditing({ chore: blankChore(today), isNew: true });
  const actingRun = acting ? runs.find((r) => r.id === acting) : undefined;

  return (
    <div className="space-y-5">
      <PageHero title={t('chores')} subtitle={t('choresDesc')} action={parent ? <AddButton text={t('add')} label={t('chAdd')} onClick={add} /> : undefined} />

      {chores.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck />}
          title={t('chEmptyTitle')}
          message={t('chEmptyMsg')}
          action={
            parent ? (
              <Button icon={<Plus />} onClick={add}>
                {t('chAdd')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Card title={t('chHealth')} icon={<ClipboardCheck />}>
            <div className="px-4 pb-4">
              {health.percent === null ? (
                <p className="text-body text-slate-700 dark:text-slate-200">{t('chHealthNone')}</p>
              ) : (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-title tabular-nums text-slate-900 dark:text-white">{health.percent}%</span>
                    <span className="text-footnote text-slate-600 dark:text-slate-300">
                      {fill(t('chHealthDone'), { done: health.done, total: health.total })}
                    </span>
                  </div>
                  <ProgressBar
                    className="mt-2"
                    value={health.percent}
                    tone={health.percent >= 80 ? 'green' : health.percent >= 50 ? 'amber' : 'red'}
                    label={t('chHealth')}
                  />
                </>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge color="blue">
                  {t('chOpen')}: {health.open}
                </Badge>
                {health.overdue > 0 && (
                  <Badge color="red">
                    {t('chLate')}: {health.overdue}
                  </Badge>
                )}
              </div>
            </div>
          </Card>

          <Section title={t('chToday')}>
            {mineFirst.length === 0 ? (
              <EmptyState icon={<Check />} title={t('chNothingToday')} />
            ) : (
              <List>
                {mineFirst.map((r) => {
                  const c = byId.get(r.choreId) as Chore;
                  const late = lateText(r);
                  return (
                    <ListRow
                      key={r.id}
                      leading={<IconTile icon={ICON[c.kind]} tone={late ? 'red' : TONE[c.kind]} size="sm" />}
                      title={c.title}
                      subtitle={[nameOf(r.assignee), late || c.time].filter(Boolean).join(' · ')}
                      onClick={() => setActing(r.id)}
                      trailing={
                        <Button size="sm" icon={<Check />} onClick={() => actions.run.mutate({ runId: r.id, body: { action: 'done' } })}>
                          {t('chDoneBtn')}
                        </Button>
                      }
                    />
                  );
                })}
              </List>
            )}
          </Section>

          <Section title={t('chComingUp')}>
            {comingUp.length === 0 ? (
              <p className="px-1 text-footnote text-slate-600 dark:text-slate-300">{t('chNothingSoon')}</p>
            ) : (
              <List>
                {comingUp.map(({ c, day }) => (
                  <ListRow
                    key={c.id}
                    leading={<IconTile icon={ICON[c.kind]} tone={TONE[c.kind]} size="sm" />}
                    title={c.title}
                    subtitle={[dayLabel(day), c.time].join(' · ')}
                    trailing={
                      <Button size="sm" variant="outline" onClick={() => actions.doNow.mutate(c.id)}>
                        {t('chDoNow')}
                      </Button>
                    }
                  />
                ))}
              </List>
            )}
          </Section>

          <Section title={t('chAll')}>
            <List>
              {chores.map((c) => (
                <ListRow
                  key={c.id}
                  leading={<IconTile icon={ICON[c.kind]} tone={c.active ? TONE[c.kind] : 'gray'} size="sm" />}
                  title={c.title}
                  subtitle={[
                    scheduleText(t, c.recurrence),
                    c.time,
                    c.assignees.length ? c.assignees.map(nameOf).join(c.rotate ? ' ⇄ ' : ', ') : t('chUnassigned'),
                  ].join(' · ')}
                  trailing={c.assignees.length > 1 ? <Users size={16} aria-hidden="true" /> : undefined}
                  onClick={parent ? () => setEditing({ chore: c, isNew: false }) : undefined}
                />
              ))}
            </List>
          </Section>

          {recent.length > 0 && (
            <Section title={t('chRecent')}>
              <List>
                {recent.map((r) => {
                  const c = byId.get(r.choreId) as Chore;
                  return (
                    <ListRow
                      key={r.id}
                      leading={<IconTile icon={<Check />} tone="green" size="sm" />}
                      title={c.title}
                      subtitle={`${dayLabel(r.dueDate)} · ${fill(t('chDoneBy'), { name: nameOf(r.doneBy) })}`}
                      trailing={
                        parent ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<RotateCcw />}
                            onClick={() => actions.run.mutate({ runId: r.id, body: { action: 'reopen' } })}
                          >
                            {t('chUndoBtn')}
                          </Button>
                        ) : undefined
                      }
                    />
                  );
                })}
              </List>
            </Section>
          )}
        </>
      )}

      {editing && <ChoreSheet key={editing.chore.id} chore={editing.chore} isNew={editing.isNew} accounts={accounts} onClose={() => setEditing(null)} t={t} />}
      {actingRun && byId.get(actingRun.choreId) && (
        <RunSheet
          key={actingRun.id}
          run={actingRun}
          chore={byId.get(actingRun.choreId) as Chore}
          accounts={accounts}
          parent={parent}
          onClose={() => setActing(null)}
          t={t}
        />
      )}
    </div>
  );
};
