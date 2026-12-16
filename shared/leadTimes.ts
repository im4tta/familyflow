import { addDays, parseISODate } from './dates.js';

/** Whole days from `today` to `date` (negative once it has passed). */
export const daysUntil = (date: string, today: string): number => Math.round((parseISODate(date).getTime() - parseISODate(today).getTime()) / 86_400_000);

export interface LeadReminder {
  /** Part of the dedupe key: the same stage of the same item is only ever sent once. */
  stage: string;
  /** Days until the date (0 on the day). */
  days: number;
}

/**
 * The reminder for today about something that falls on `date`, given the lead times chosen for it (days before, 0 = on the day):
 * the nearest lead time that has been reached, so a day the job missed is made up and each lead time is sent once. Nothing once
 * the date has passed.
 */
export const leadReminder = (date: string, leads: readonly number[], today: string): LeadReminder | null => {
  if (date < today) return null;
  const reached = [...new Set(leads)].filter((d) => addDays(date, -d) <= today).sort((a, b) => a - b);
  return reached.length ? { stage: `r${reached[0]}`, days: daysUntil(date, today) } : null;
};
