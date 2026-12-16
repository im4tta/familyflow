import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'error';
  action?: ToastAction;
}

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

const dismiss = (id: number) => {
  items = items.filter((i) => i.id !== id);
  emit();
};

/** A short message at the top of the screen. With an action (Undo), it stays a little longer. */
export const toast = (message: string, tone: ToastItem['tone'] = 'info', action?: ToastAction) => {
  const id = nextId++;
  items = [...items.slice(-2), { id, message, tone, action }];
  emit();
  setTimeout(() => dismiss(id), action ? 7000 : 4500);
};

export const ToastHost = () => {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
  );
  if (!list.length) return null;
  return (
    <div
      className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[10000] flex flex-col items-center gap-2 px-4 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {list.map((i) => (
        <div
          key={i.id}
          className={`pointer-events-auto max-w-sm flex items-center gap-2 rounded-full pl-3.5 ${i.action ? 'pr-1.5' : 'pr-4'} py-1.5 min-h-[44px] text-footnote font-semibold shadow-lg shadow-black/10 backdrop-blur-xl view-enter ${i.tone === 'error' ? 'bg-rose-600/95 text-white' : 'bg-slate-900/90 text-white dark:bg-white/90 dark:text-slate-900'}`}
        >
          {i.tone === 'error' ? (
            <AlertCircle size={18} className="shrink-0" />
          ) : (
            <CheckCircle2 size={18} className="shrink-0 text-emerald-400 dark:text-emerald-600" />
          )}
          <span className="min-w-0">{i.message}</span>
          {i.action && (
            <button
              type="button"
              onClick={() => {
                dismiss(i.id);
                i.action?.onClick();
              }}
              className="ml-1 shrink-0 h-8 px-3.5 rounded-full bg-white/15 dark:bg-slate-900/10 text-amber-300 dark:text-primary font-bold active:scale-95 transition"
            >
              {i.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
