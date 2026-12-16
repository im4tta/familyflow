import { ChevronLeft, ChevronRight } from 'lucide-react';
import type React from 'react';
import { Button, uiLocale } from './UI';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * One month calendar for every screen that has one, styled like the native calendar: weekday initials, a filled circle
 * for the selected day, a tinted one for today, and up to three dots for that day's events.
 */
export const MonthCalendar: React.FC<{
  month: Date;
  onMonthChange: (d: Date) => void;
  selected: string;
  onSelect: (iso: string) => void;
  /** Dot colours (CSS colours) for each ISO date that has events. */
  dots?: Record<string, string[]>;
  todayLabel: string;
  /** Optional small line under the day number (e.g. the Khmer lunar day). */
  sublabel?: (iso: string) => string | undefined;
}> = ({ month, onMonthChange, selected, onSelect, dots = {}, todayLabel, sublabel }) => {
  const year = month.getFullYear();
  const m = month.getMonth();
  const days = new Date(year, m + 1, 0).getDate();
  const lead = new Date(year, m, 1).getDay();
  const today = (() => {
    const n = new Date();
    return iso(n.getFullYear(), n.getMonth(), n.getDate());
  })();
  // 1–7 Jan 2023 run Sunday to Saturday; the long name is a stable key, the narrow one the label.
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i)).map((d) => ({
    id: d.toLocaleDateString('en', { weekday: 'long' }),
    label: d.toLocaleDateString(uiLocale(), { weekday: 'narrow' }),
  }));
  const cells: (number | string)[] = [...Array.from({ length: lead }, (_, i) => `lead-${i + 1}`), ...Array.from({ length: days }, (_, i) => i + 1)];

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-headline text-slate-900 dark:text-white">{month.toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' })}</h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onMonthChange(new Date());
              onSelect(today);
            }}
          >
            {todayLabel}
          </Button>
          <button
            type="button"
            aria-label={new Date(year, m - 1, 1).toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' })}
            onClick={() => onMonthChange(new Date(year, m - 1, 1))}
            className="size-9 rounded-full flex items-center justify-center text-primary hover:bg-primary/10 active:scale-95"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            aria-label={new Date(year, m + 1, 1).toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' })}
            onClick={() => onMonthChange(new Date(year, m + 1, 1))}
            className="size-9 rounded-full flex items-center justify-center text-primary hover:bg-primary/10 active:scale-95"
          >
            <ChevronRight size={22} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center mb-1">
        {weekdays.map((d) => (
          <span key={d.id} className="text-caption font-semibold text-slate-500 dark:text-slate-400 py-1">
            {d.label}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((day) => {
          if (typeof day === 'string') return <div key={day} />;
          const date = iso(year, m, day);
          const isSelected = date === selected;
          const isToday = date === today;
          const marks = dots[date] ?? [];
          const sub = sublabel?.(date);
          return (
            <button key={date} type="button" onClick={() => onSelect(date)} className="flex flex-col items-center gap-0.5 py-0.5 active:scale-95 transition">
              <span
                className={`size-9 rounded-full flex items-center justify-center text-body tabular-nums ${
                  isSelected
                    ? 'bg-primary text-on-primary font-semibold'
                    : isToday
                      ? 'text-primary font-semibold bg-primary/10'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {day}
              </span>
              {sub && <span className="text-[10px] leading-3 text-slate-500 dark:text-slate-400 truncate max-w-full">{sub}</span>}
              <span className="h-1.5 flex items-center gap-0.5">
                {[...new Set(marks)].slice(0, 3).map((c) => (
                  <span key={c} className="size-1.5 rounded-full" style={{ backgroundColor: c }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
