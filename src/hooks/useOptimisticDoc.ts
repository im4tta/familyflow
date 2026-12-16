import { useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';

/**
 * The pattern every "one document, saved whole" screen shares (family dates, household): a change shows at once, is confirmed when
 * the server answers (the answer is the whole document and replaces the cached copy), and is put back with a message if it fails.
 */
export const useOptimisticDoc = <Doc>(key: readonly unknown[], empty: Doc) => {
  const qc = useQueryClient();
  const current = () => qc.getQueryData<Doc>(key) ?? empty;
  return {
    /** Shows `next(doc)` now and remembers what was there before, for `rollback`. Use as a mutation's `onMutate`. */
    optimistic: async (next: (doc: Doc) => Doc) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<Doc>(key);
      qc.setQueryData<Doc>(key, next(current()));
      return { before };
    },
    /** `onSuccess`: the server's copy replaces the cache. */
    accept: (doc: Doc) => qc.setQueryData(key, doc),
    /** `onError`: puts the old copy back and says what went wrong. */
    rollback: (err: Error, _vars: unknown, ctx?: { before?: Doc }) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      toast(err.message, 'error');
    },
  };
};
