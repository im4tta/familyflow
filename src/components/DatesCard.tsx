import type { Occurrence } from '@shared/familyDates';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Cake, CalendarHeart, Gem } from 'lucide-react';
import type React from 'react';
import { useOccurrences } from '../hooks/useFamilyDates';
import { Card, IconTile, type Tone } from './UI';

const ICON = { birthday: <Cake />, wedding: <Gem />, anniversary: <CalendarHeart />, other: <CalendarHeart /> } as const;
const TONE: Record<Occurrence['kind'], Tone> = { birthday: 'pink', wedding: 'purple', anniversary: 'red', other: 'blue' };

const when = (t: TranslateFn, days: number) => (days === 0 ? t('datesToday') : days === 1 ? t('datesTomorrow') : t('datesInDays').replace('{n}', String(days)));

/** The next birthdays and anniversaries on Home: up to two within the next six weeks. Nothing is shown when there is nothing near. */
export const DatesCard: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onOpen: () => void }> = ({ caregivers, t, onOpen }) => {
  const soon = useOccurrences(caregivers, 42).slice(0, 2);
  if (!soon.length) return null;
  return (
    <Card title={t('datesSoon')} onClick={onOpen} icon={<CalendarHeart />}>
      <ul className="px-4 pb-4 space-y-2">
        {soon.map((o) => (
          <li key={o.id + o.date} className="flex items-center gap-3">
            <IconTile icon={ICON[o.kind]} tone={TONE[o.kind]} size="sm" />
            <span className="min-w-0 flex-1 truncate text-body font-medium text-slate-900 dark:text-white">
              {o.title}
              {o.years ? (
                <span className="font-normal text-slate-600 dark:text-slate-300">
                  {' '}
                  · {o.kind === 'birthday' ? t('datesTurns').replace('{n}', String(o.years)) : t('datesYears').replace('{n}', String(o.years))}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-footnote font-semibold tabular-nums text-slate-700 dark:text-slate-200">{when(t, o.days)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};
