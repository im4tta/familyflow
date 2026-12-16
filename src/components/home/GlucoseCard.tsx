import { type GlucoseLog, glucoseLevel, showReading } from '@shared/glucose';
import { clockOf, dayOf } from '@shared/medicine';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { Droplet } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useRecords } from '../../hooks/useRecords';
import { LEVEL_TEXT } from '../glucose/level';
import { dayTitle, timeLabel } from '../medicine/format';
import { Avatar } from '../shell/Avatar';
import { Card } from '../UI';

/** Readings older than this are not "now": the card has nothing to say about them. */
const FRESH_DAYS = 3;

/**
 * Blood sugar on Home: each person's latest reading from the last few days, coloured by whether it is in range, one tap from the
 * log book. Nothing when no one has measured lately, so it never takes room for an empty promise.
 */
export const GlucoseCard: React.FC<{
  caregivers: Caregiver[];
  t: TranslateFn;
  onNavigate: (category: Category, id?: string, type?: string, extra?: Record<string, string>) => void;
}> = ({ caregivers, t, onNavigate }) => {
  const { data } = useRecords(['glucoseLog']);
  const today = dayOf(new Date());
  const rows = useMemo(() => {
    const since = dayOf(new Date(Date.now() - FRESH_DAYS * 86_400_000));
    const latest = new Map<string, GlucoseLog>();
    for (const l of data?.glucoseLog ?? []) {
      if (l.day < since) continue;
      const seen = latest.get(l.memberId);
      if (!seen || seen.at < l.at) latest.set(l.memberId, l);
    }
    return caregivers.flatMap((m) => {
      const log = latest.get(m.id);
      return log ? [{ member: m, log }] : [];
    });
  }, [data, caregivers]);
  if (!rows.length) return null;
  return (
    <Card title={t('gluTab')} icon={<Droplet />} onClick={() => onNavigate(Category.Health, 'glucose')}>
      <ul className="space-y-3 px-4 pb-4">
        {rows.map(({ member, log }) => {
          const level = glucoseLevel(log.mgdl, log.slot);
          return (
            <li key={member.id} className="flex items-center gap-3">
              <Avatar name={member.name} src={member.photoUrl} size={36} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-medium text-slate-900 dark:text-white">{member.name.replace(/\s*\(.*\)$/, '')}</p>
                <p className="truncate text-footnote text-slate-600 dark:text-slate-400">
                  {t(`gluSlot_${log.slot}`)} · {dayTitle(t, log.day, today)} {timeLabel(t, clockOf(new Date(log.at)))}
                </p>
              </div>
              <div className="text-right">
                <p className={`text-title font-bold leading-none tabular-nums ${LEVEL_TEXT[level]}`}>{showReading(log, 'mgdl')}</p>
                <p className={`mt-0.5 text-caption font-semibold ${LEVEL_TEXT[level]}`}>{t(`gluLevel_${level}`)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
