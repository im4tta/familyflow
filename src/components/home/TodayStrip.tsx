import type { TranslateFn } from '@shared/types';
import { CalendarDays, CheckCircle2, ChevronRight } from 'lucide-react';
import type React from 'react';

export interface TodayItem {
  id: string;
  icon: React.ReactNode;
  text: string;
  /** "Now", "Today", "Tomorrow" or a time. */
  when: string;
  tone: 'red' | 'amber' | 'plain';
  onOpen: () => void;
}

const TONE = {
  red: 'bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200',
  amber: 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200',
  plain: 'bg-white text-ink dark:bg-white/[0.06] dark:text-white',
};

/**
 * Today on one glance, at the top of Home: the next dose, appointments, payments and plans for today and tomorrow, each one tap from
 * its screen. When there is nothing, it says so, so a parent knows nothing was missed. Under it, what is overdue and the next thing
 * coming up, opening the calendar (one place for all of it, instead of a second big card saying the same).
 */
export const TodayStrip: React.FC<{ t: TranslateFn; items: TodayItem[]; overdue?: string; nextUp?: string; onOpenCalendar: () => void }> = ({
  t,
  items,
  overdue,
  nextUp,
  onOpenCalendar,
}) => (
  <section aria-label={t('todayStrip')} className="space-y-1.5">
    <h2 className="px-1 text-footnote font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('todayStrip')}</h2>
    {items.length === 0 ? (
      <p className="flex items-center gap-2 rounded-2xl bg-green-50 px-4 py-3 text-footnote font-medium text-green-800 dark:bg-green-500/10 dark:text-green-300">
        <CheckCircle2 size={18} aria-hidden="true" /> {t('todayNothing')}
      </p>
    ) : (
      items.map((i) => (
        <button
          key={i.id}
          type="button"
          onClick={i.onOpen}
          className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left shadow-sm active:scale-[0.99] ${TONE[i.tone]}`}
        >
          <span className="shrink-0 [&_svg]:size-[18px]" aria-hidden="true">
            {i.icon}
          </span>
          <span className="min-w-0 flex-1 truncate text-body font-medium">{i.text}</span>
          <span className="shrink-0 text-footnote font-semibold opacity-80">{i.when}</span>
          <ChevronRight size={16} className="shrink-0 opacity-40" aria-hidden="true" />
        </button>
      ))
    )}
    {overdue && (
      <button
        type="button"
        onClick={onOpenCalendar}
        className={`flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left shadow-sm active:scale-[0.99] ${TONE.amber}`}
      >
        <span className="min-w-0 flex-1 truncate text-body font-medium">{overdue}</span>
        <ChevronRight size={16} className="shrink-0 opacity-40" aria-hidden="true" />
      </button>
    )}
    <button
      type="button"
      onClick={onOpenCalendar}
      className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left text-slate-600 active:scale-[0.99] dark:text-slate-300"
    >
      <CalendarDays size={18} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-footnote font-medium">{nextUp ?? t('nothingComingUp')}</span>
      <span className="shrink-0 text-footnote font-semibold text-primary">{t('openCalendar')}</span>
    </button>
  </section>
);
