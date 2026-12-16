import type { TranslateFn } from '@shared/types';

/** "Due in 79 days", "Due today", "Overdue by 3 days": where a premium stands, from the days until it is due (negative when late). */
export const dueLabel = (t: TranslateFn, days: number): string =>
  days < 0
    ? days === -1
      ? t('planOverdueOne')
      : t('planOverdueDays').replace('{n}', String(-days))
    : days === 0
      ? t('planDueToday')
      : days === 1
        ? t('planDueTomorrow')
        : t('planDueInDays').replace('{n}', String(days));

/** The short form for a sentence: "due today", "due in 7 days". */
export const whenLabel = (t: TranslateFn, days: number): string =>
  days <= 0 ? t('planWhenToday') : days === 1 ? t('planWhenTomorrow') : t('planWhenDays').replace('{n}', String(days));
