import { isRecurring, minutesIn, occurrencesIn, weekOf } from '@shared/activities';
import { addDays } from '@shared/dates';
import type { Activity } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { Plus, Repeat, Trophy } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { shortDate } from '../education/shared';
import { Button, EmptyState, List, ListRow, Section, StatTile } from '../UI';
import { ACTIVITY_KEY, weekdayLabel } from './ActivitySheet';

/** The child's activities: this week's sessions, the lessons that repeat, and what happened lately. */
export const ActivitiesTab: React.FC<{ activities: Activity[]; today: string; t: TranslateFn; onAdd: () => void; onOpen: (a: Activity) => void }> = ({
  activities,
  today,
  t,
  onAdd,
  onOpen,
}) => {
  const model = useMemo(() => {
    const week = weekOf(today);
    return {
      week: occurrencesIn(activities, week.from, week.to),
      minutes: minutesIn(activities, week.from, week.to),
      recurring: activities.filter(isRecurring),
      recent: [...activities]
        .filter((a) => !isRecurring(a) && a.date < today)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 8),
      next: occurrencesIn(activities, today, addDays(today, 30))
        .filter((o) => o.date > week.to)
        .slice(0, 3),
    };
  }, [activities, today]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3">
          <StatTile label={t('actThisWeek')} value={model.week.length} />
          <StatTile label={t('actMinutesWeek')} value={model.minutes} />
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" icon={<Plus />} onClick={onAdd}>
          {t('actAdd')}
        </Button>
      </div>

      <Section title={t('actThisWeek')}>
        {model.week.length === 0 ? (
          <EmptyState title={t('actNone')} message={t('actNoneHint')} />
        ) : (
          <List>
            {model.week.map((o) => (
              <ListRow
                key={`${o.activity.id}-${o.date}`}
                title={o.activity.title}
                subtitle={[t(ACTIVITY_KEY[o.activity.kind]), o.activity.location, o.activity.durationMin ? `${o.activity.durationMin} ${t('actMin')}` : null]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={
                  <span className={o.date === today ? 'font-semibold text-primary' : ''}>{o.date === today ? t('datesToday') : shortDate(o.date)}</span>
                }
                onClick={() => onOpen(o.activity)}
              />
            ))}
          </List>
        )}
      </Section>

      {model.recurring.length > 0 && (
        <Section title={t('actRegular')}>
          <List>
            {model.recurring.map((a) => (
              <ListRow
                key={a.id}
                leading={<Repeat size={18} className="text-slate-500" aria-hidden="true" />}
                title={a.title}
                subtitle={[...(a.repeatWeekdays ?? [])]
                  .sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7))
                  .map(weekdayLabel)
                  .join(', ')}
                trailing={a.repeatUntil ? `${t('actUntil')} ${shortDate(a.repeatUntil)}` : undefined}
                onClick={() => onOpen(a)}
              />
            ))}
          </List>
        </Section>
      )}

      {model.recent.length > 0 && (
        <Section title={t('actRecent')}>
          <List>
            {model.recent.map((a) => (
              <ListRow
                key={a.id}
                leading={a.achievement ? <Trophy size={18} className="text-amber-600" aria-hidden="true" /> : undefined}
                title={a.title}
                subtitle={a.achievement || t(ACTIVITY_KEY[a.kind])}
                trailing={shortDate(a.date)}
                onClick={() => onOpen(a)}
              />
            ))}
          </List>
        </Section>
      )}
    </div>
  );
};
