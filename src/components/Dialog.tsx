import { AlertTriangle, CopyCheck, Trash2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock';

/**
 * In-app alerts that ask before something happens (delete, save a likely duplicate, throw away edits). They replace
 * window.confirm/alert, which look foreign in an installed app, can't be translated and block the page.
 *
 *   if (await ask({ title, message, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' })) remove();
 */

interface AskOptions {
  title: string;
  message?: React.ReactNode;
  confirm: string;
  /** Leave out for a plain notice with a single button. */
  cancel?: string;
  /** destructive: red confirm button (delete, discard); warning: amber icon (duplicate, unusual value). */
  tone?: 'default' | 'destructive' | 'warning' | 'duplicate';
}

interface Pending extends AskOptions {
  id: number;
  resolve: (ok: boolean) => void;
}

let queue: Pending[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export const ask = (options: AskOptions): Promise<boolean> =>
  new Promise((resolve) => {
    queue = [...queue, { ...options, id: nextId++, resolve }];
    emit();
  });

const settle = (id: number, ok: boolean) => {
  const item = queue.find((q) => q.id === id);
  queue = queue.filter((q) => q.id !== id);
  emit();
  item?.resolve(ok);
};

const ICONS = {
  destructive: { icon: <Trash2 />, className: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  warning: { icon: <AlertTriangle />, className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  duplicate: { icon: <CopyCheck />, className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
};

export const DialogHost = () => {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => queue,
  );
  const current = list[0];
  const safeButton = useRef<HTMLButtonElement>(null);
  useScrollLock(!!current);

  useEffect(() => {
    if (!current) return;
    // Focus the safe choice, so Enter never deletes by accident.
    safeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        settle(current.id, false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [current]);

  if (!current) return null;
  const tone = current.tone ?? 'default';
  const badge = tone === 'default' ? null : ICONS[tone];
  const confirmClass = tone === 'destructive' ? 'bg-rose-600 text-white active:bg-rose-700' : 'bg-primary text-on-primary active:brightness-95';

  return createPortal(
    <div className="fixed inset-0 z-[10001] flex items-center justify-center p-6" role="presentation">
      <div className="absolute inset-0 bg-slate-950/45 dialog-backdrop" aria-hidden="true" onClick={() => current.cancel && settle(current.id, false)} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`dialog-${current.id}-title`}
        aria-describedby={current.message ? `dialog-${current.id}-message` : undefined}
        className="dialog-pop relative w-full max-w-[320px] rounded-[22px] bg-raised shadow-2xl shadow-black/30 ring-1 ring-black/5 dark:ring-white/10 px-5 pt-5 pb-4 text-center"
      >
        {badge && (
          <div className={`mx-auto mb-3 size-12 rounded-full flex items-center justify-center [&_svg]:size-6 ${badge.className}`} aria-hidden="true">
            {badge.icon}
          </div>
        )}
        <h2 id={`dialog-${current.id}-title`} className="text-headline text-slate-900 dark:text-white">
          {current.title}
        </h2>
        {current.message && (
          <div id={`dialog-${current.id}-message`} className="mt-1.5 text-callout text-slate-600 dark:text-slate-300 break-words">
            {current.message}
          </div>
        )}
        <div className={`mt-5 grid gap-2 ${current.cancel ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {current.cancel && (
            <button
              ref={safeButton}
              type="button"
              onClick={() => settle(current.id, false)}
              className="min-h-[44px] rounded-full bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white text-body font-semibold transition active:scale-[0.97] focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/30"
            >
              {current.cancel}
            </button>
          )}
          <button
            ref={current.cancel ? undefined : safeButton}
            type="button"
            onClick={() => settle(current.id, true)}
            className={`min-h-[44px] rounded-full text-body font-semibold transition active:scale-[0.97] focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 ${confirmClass}`}
          >
            {current.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
