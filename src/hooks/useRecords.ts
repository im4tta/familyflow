import type { CollectionName, RecordsDoc, RecordTypes } from '@shared/records';
import { translate } from '@shared/translate';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { ApiError } from '../services/api';
import { forgetKept, keepDeleteForLater, keepForLater, markUndone, OFFLINE_KINDS, wasUndone, withKept } from '../services/outbox';
import { attachRecordFile, deleteRecord, detachRecordFile, fetchRecords, saveRecord } from '../services/records';

const ROOT = 'records';
/** Records whose save is on its way to the server (so Undo knows not to ask the server to delete what it does not have yet). */
const saving = new Set<string>();

/** The cache key of one request: which kinds, for which child. */
const keyOf = (names: readonly CollectionName[], childId?: string) => [ROOT, [...names].sort().join(','), childId ?? 'all'] as const;

type Cached = readonly [typeof ROOT, string, string];

/** The query keys that hold `collection` for this child (or for everyone). */
const holds = (key: readonly unknown[], collection: CollectionName, childId?: string | null) => {
  const [root, names, child] = key as Cached;
  return root === ROOT && names.split(',').includes(collection) && (child === 'all' || !childId || child === childId);
};

const upsertIn = <K extends CollectionName>(doc: RecordsDoc | undefined, collection: K, record: RecordTypes[K]): RecordsDoc | undefined => {
  const list = doc?.[collection] as RecordTypes[K][] | undefined;
  if (!doc || !list) return doc;
  const next = list.some((r) => r.id === record.id) ? list.map((r) => (r.id === record.id ? record : r)) : [...list, record];
  return { ...doc, [collection]: next };
};

/** Records of the given kinds (for one child when `childId` is given), kept fresh while the screen is open. */
export const useRecords = (names: readonly CollectionName[], childId?: string, enabled = true) =>
  useQuery<RecordsDoc>({
    queryKey: keyOf(names, childId),
    queryFn: () => fetchRecords(names, childId),
    // Doses and temperatures written down with no connection show until they are sent.
    select: withKept,
    enabled,
    staleTime: 30_000,
  });

/**
 * Save, delete and attach files. A change shows at once in every list that holds it and is put back with a message if the server
 * refuses it; the server's answer replaces the optimistic copy.
 */
export const useRecordActions = () => {
  const qc = useQueryClient();
  const keys = (collection: CollectionName, childId?: string | null) =>
    qc
      .getQueriesData<RecordsDoc>({ queryKey: [ROOT] })
      .filter(([key]) => holds(key, collection, childId))
      .map(([key]) => key);
  const snapshot = async (collection: CollectionName, childId?: string | null) => {
    await qc.cancelQueries({ queryKey: [ROOT] });
    return keys(collection, childId).map((key) => [key, qc.getQueryData<RecordsDoc>(key)] as const);
  };
  const restore = (before?: (readonly [readonly unknown[], RecordsDoc | undefined])[]) => {
    for (const [key, data] of before ?? []) qc.setQueryData(key, data);
  };
  const fail = (err: Error, _vars: unknown, ctx?: { before?: (readonly [readonly unknown[], RecordsDoc | undefined])[] }) => {
    restore(ctx?.before);
    toast(err.message, 'error');
  };
  const place = <K extends CollectionName>(collection: K, record: RecordTypes[K]) => {
    for (const key of keys(collection, (record as { childId?: string }).childId))
      qc.setQueryData<RecordsDoc | undefined>(key, (doc) => upsertIn(doc, collection, record));
  };

  type Any = RecordTypes[CollectionName];
  const saveMutation = useMutation({
    mutationFn: (v: { collection: CollectionName; record: Any }) => saveRecord(v.collection, v.record as never),
    onMutate: async (v) => {
      saving.add(v.record.id);
      const before = await snapshot(v.collection, (v.record as { childId?: string }).childId);
      place(v.collection, v.record);
      return { before };
    },
    onSettled: (_r, _e, v) => void saving.delete(v.record.id),
    onSuccess: (res, v) => {
      // Saved: an older copy kept from an offline save must not be sent over it later.
      forgetKept(v.record.id);
      // Undone while this save was on its way: now that the server has it, take it back off.
      // If that delete cannot go through now, it is kept and done later (never left on the server unnoticed).
      if (wasUndone(v.record.id))
        return void deleteRecord(v.collection, v.record.id).catch(() => {
          keepDeleteForLater(v.collection, v.record.id);
        });
      place(v.collection, res.record as Any);
    },
    onError: (err: Error, v, ctx) => {
      // No connection: a dose, a temperature (and a new home medicine's plan) is kept on the phone and sent later, not lost.
      if (err instanceof ApiError && err.code === 'offline' && OFFLINE_KINDS.includes(v.collection)) {
        if (keepForLater(v.collection, v.record as never) && v.collection !== 'medCourse')
          toast(translate(document.documentElement.lang === 'en' ? 'en' : 'km', 'offlineKept'), 'info');
        return;
      }
      fail(err, v, ctx);
    },
  });
  const removeMutation = useMutation({
    // One that was only kept on the phone (Undo before it was sent) is simply forgotten.
    mutationFn: async (v: { collection: CollectionName; id: string }) => {
      // Never kept or sent again, even if its save is still on its way.
      markUndone(v.id);
      if (forgetKept(v.id) || saving.has(v.id)) return { ok: true as const };
      return deleteRecord(v.collection, v.id);
    },
    onMutate: async (v) => {
      const before = await snapshot(v.collection);
      for (const key of keys(v.collection)) {
        qc.setQueryData<RecordsDoc | undefined>(key, (doc) => {
          const list = doc?.[v.collection] as { id: string }[] | undefined;
          return doc && list ? { ...doc, [v.collection]: list.filter((r) => r.id !== v.id) } : doc;
        });
      }
      return { before };
    },
    onError: (err: Error, v, ctx) => {
      // No connection: a dose or temperature taken back stays taken back, and is deleted on the server when back online.
      if (err instanceof ApiError && err.code === 'offline' && OFFLINE_KINDS.includes(v.collection)) return void keepDeleteForLater(v.collection, v.id);
      fail(err, v, ctx);
    },
  });
  const attachMutation = useMutation({
    mutationFn: (v: { collection: CollectionName; id: string; name: string; dataUrl: string }) => attachRecordFile(v.collection, v.id, v.name, v.dataUrl),
    onSuccess: (res, v) => place(v.collection, res.record as Any),
    onError: (err: Error) => toast(err.message, 'error'),
  });
  const detachMutation = useMutation({
    mutationFn: (v: { collection: CollectionName; id: string; fileId: string }) => detachRecordFile(v.collection, v.id, v.fileId),
    onSuccess: (res, v) => place(v.collection, res.record as Any),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  return {
    /** Saves a record; `onDone` runs once the server has accepted it, `onFail` if it did not. */
    save: <K extends CollectionName>(collection: K, record: RecordTypes[K], onDone?: () => void, onFail?: () => void) =>
      saveMutation.mutate({ collection, record }, { onSuccess: onDone, onError: onFail }),
    remove: (collection: CollectionName, id: string, onDone?: () => void) => removeMutation.mutate({ collection, id }, { onSuccess: onDone }),
    attach: (collection: CollectionName, id: string, name: string, dataUrl: string, onDone?: () => void) =>
      attachMutation.mutate({ collection, id, name, dataUrl }, { onSuccess: onDone }),
    detach: (collection: CollectionName, id: string, fileId: string) => detachMutation.mutate({ collection, id, fileId }),
    saving: saveMutation.isPending || removeMutation.isPending,
    uploading: attachMutation.isPending,
  };
};
