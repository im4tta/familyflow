import { countdownTo } from '@shared/familyDates';
import type { TranslateFn } from '@shared/types';
import type React from 'react';

/**
 * Days, hours, minutes and seconds to the start of `date` (Phnom Penh time), ticking with `now`. The digits are hidden from screen
 * readers, which get `spoken` once instead of a number that changes every second.
 */
export const Countdown: React.FC<{ date: string; now: number; t: TranslateFn; spoken: string; className?: string }> = ({
  date,
  now,
  t,
  spoken,
  className = '',
}) => {
  const c = countdownTo(date, now);
  const cell = (n: number, label: string) => (
    <div className="flex-1 min-w-0 rounded-2xl bg-white/70 dark:bg-white/10 py-2 text-center">
      <div className="text-[1.6rem] leading-none font-extrabold tabular-nums text-ink dark:text-white">{String(n).padStart(2, '0')}</div>
      <div className="mt-1 text-caption font-medium text-ink/70 dark:text-slate-300">{label}</div>
    </div>
  );
  return (
    <>
      <span className="sr-only">{spoken}</span>
      <div className={`flex gap-2 ${className}`} aria-hidden="true" role="timer">
        {cell(c.days, t('cdDays'))}
        {cell(c.hours, t('cdHours'))}
        {cell(c.minutes, t('cdMinutes'))}
        {cell(c.seconds, t('cdSeconds'))}
      </div>
    </>
  );
};
