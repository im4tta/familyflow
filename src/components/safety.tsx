import type { TranslateFn } from '@shared/types';
import { useCallback, useEffect, useRef } from 'react';
import { ask } from './Dialog';
import { haptic } from './haptics';
import { toast } from './Toast';

/**
 * The questions the app asks before data changes for good: deleting, saving something that looks like a duplicate,
 * saving an unusual value, and closing a form with unsaved edits. One wording everywhere, in both languages.
 */

const confirmDelete = (t: TranslateFn, name?: string) =>
  ask({
    title: name ? t('deleteNamedTitle').replace('{name}', name) : t('deleteTitle'),
    message: t('deleteMessage'),
    confirm: t('delete'),
    cancel: t('cancel'),
    tone: 'destructive',
  });

/**
 * Asks, deletes, and offers Undo for a few seconds. `restore` puts the record back exactly as it was.
 * Resolves true when the record was deleted.
 */
export const deleteWithUndo = async (t: TranslateFn, name: string | undefined, remove: () => unknown, restore: () => unknown): Promise<boolean> => {
  if (!(await confirmDelete(t, name))) return false;
  try {
    await remove();
  } catch {
    return false; // the write already rolled back and said why
  }
  haptic([12, 40, 12]);
  toast(name ? t('deletedNamed').replace('{name}', name) : t('deleted'), 'info', {
    label: t('undo'),
    onClick: () => {
      Promise.resolve(restore()).then(
        () => toast(t('restored')),
        () => toast(t('networkError'), 'error'),
      );
    },
  });
  return true;
};

/** Resolves true when there is nothing similar, or the person wants to save anyway. */
export const confirmNotDuplicate = async (t: TranslateFn, similar: string[]) =>
  similar.length === 0 ||
  ask({
    title: t('duplicateTitle'),
    message: (
      <>
        <p>{t('duplicateMessage')}</p>
        <ul className="mt-2 space-y-1 text-left rounded-xl bg-slate-100 dark:bg-white/[0.06] px-3 py-2">
          {similar.slice(0, 3).map((s) => (
            <li key={s} className="text-footnote font-medium text-slate-900 dark:text-white truncate">
              {s}
            </li>
          ))}
          {similar.length > 3 && <li className="text-footnote text-slate-500 dark:text-slate-400">+{similar.length - 3}</li>}
        </ul>
      </>
    ),
    confirm: t('saveAnyway'),
    cancel: t('cancel'),
    tone: 'duplicate',
  });

/** A value that is allowed but probably a typo (a very large amount, a date far in the future). */
export const confirmUnusual = (t: TranslateFn, title: string, message: string) =>
  ask({ title, message, confirm: t('saveAnyway'), cancel: t('goBackAndCheck'), tone: 'warning' });

/**
 * For a form in a sheet: remembers what it held when the sheet opened, and asks "Discard changes?" before the sheet
 * closes with edits. Pass the result to Modal's `guard`; call `markSaved` right before closing after a save.
 */
export const useDiscardGuard = (t: TranslateFn, isOpen: boolean, value: unknown) => {
  const latest = useRef(value);
  latest.current = value;
  const snapshot = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the snapshot is taken only when the sheet opens
  useEffect(() => {
    snapshot.current = isOpen ? JSON.stringify(value) : null;
  }, [isOpen]);

  const guard = useCallback(async () => {
    if (snapshot.current === null || snapshot.current === JSON.stringify(latest.current)) return true;
    return ask({ title: t('discardTitle'), message: t('discardMessage'), confirm: t('discard'), cancel: t('keepEditing'), tone: 'destructive' });
  }, [t]);
  const markSaved = useCallback(() => {
    snapshot.current = null;
  }, []);
  return { guard, markSaved };
};
