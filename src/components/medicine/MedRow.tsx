import { ChevronRight } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';

/**
 * A row like ListRow, but every line under the title wraps instead of being cut off: a medicine's dose and where it stands (what is
 * due, what it is waiting for) must be read in full. The row opens by a transparent button laid over it, so the controls on its right
 * are real buttons of their own.
 */
export const MedRow: React.FC<{
  leading: React.ReactNode;
  title: React.ReactNode;
  lines?: React.ReactNode[];
  trailing?: React.ReactNode;
  onClick?: () => void;
  /** 'warn': not to be given yet, shown in amber so it is not missed. */
  tone?: 'warn';
}> = ({ leading, title, lines = [], trailing, onClick, tone }) => {
  const id = useId();
  return (
    <div
      className={`relative flex w-full items-center gap-3 px-4 py-3 min-h-[60px] text-left ${tone === 'warn' ? 'bg-amber-50 dark:bg-amber-500/10' : ''} ${onClick ? 'transition-colors hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-white/[0.03] dark:active:bg-white/5' : ''}`}
    >
      {onClick && (
        <button
          type="button"
          onClick={onClick}
          data-cover=""
          aria-labelledby={id}
          className="absolute inset-0 z-0 h-full w-full cursor-pointer focus-visible:[outline-offset:-3px]"
        />
      )}
      <div className="shrink-0">{leading}</div>
      <div className="min-w-0 flex-1">
        <div id={id} className="text-body font-medium text-slate-900 dark:text-white">
          {title}
        </div>
        {lines.map((line, i) => (
          // The lines are fixed by position (dose, then status): nothing reorders them.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} className="text-footnote text-slate-600 dark:text-slate-400">
            {line}
          </div>
        ))}
      </div>
      {trailing && <div className={`shrink-0 ${onClick ? 'relative z-10 pointer-events-none [&_button]:pointer-events-auto' : ''}`}>{trailing}</div>}
      {onClick && <ChevronRight size={18} className="shrink-0 -mr-1 text-slate-500 dark:text-slate-600" aria-hidden="true" />}
    </div>
  );
};
