import type { CollectionName, RecordsDoc, RecordTypes } from '@shared/records';

/**
 * Doses and temperatures written down with no connection (at night, on bad Wi-Fi) are kept on this phone and sent when it is back
 * online, instead of being lost. They show in the lists meanwhile. A dose taken back (Undo, delete) with no connection is kept the
 * same way and deleted when back online. Kept in localStorage, so closing the app does not lose them, and kept per account: what
 * one parent wrote down is only ever sent as them, never by whoever signs in next on the same phone.
 */

const KEY = 'ff-outbox-v2';
/** A home medicine given for the first time is a new plan (medCourse) and its dose: both are kept, the plan first. */
export const OFFLINE_KINDS: readonly CollectionName[] = ['medCourse', 'doseLog', 'symptomLog', 'glucoseLog', 'vitalLog'];

/** Records undone (Undo) while their save was still on its way: never kept or sent afterwards. */
const undone = new Set<string>();
export const markUndone = (id: string) => void undone.add(id);
export const wasUndone = (id: string) => undone.has(id);

/** The account things are kept for and sent as (set when someone signs in). */
let owner = '';
export const setOutboxOwner = (username: string | null | undefined) => {
  owner = username ?? '';
};

interface Item {
  op: 'put' | 'delete';
  collection: CollectionName;
  id: string;
  /** The record to save (op put). */
  record?: { id: string } & Record<string, unknown>;
  owner: string;
}

const readAll = (): Item[] => {
  try {
    const items = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
};
const write = (items: Item[]) => {
  try {
    if (items.length) localStorage.setItem(KEY, JSON.stringify(items));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: nothing more can be done here.
  }
};
/** What the person signed in now has waiting. */
const mine = () => readAll().filter((i) => i.owner === owner);
/** Replaces (in its place) or adds this person's item for a record. */
const put = (item: Item) => {
  const all = readAll();
  const at = all.findIndex((i) => i.id === item.id && i.owner === item.owner);
  write(at >= 0 ? all.map((i, n) => (n === at ? item : i)) : [...all, item]);
};

/** Keeps a record to send later (a newer copy of the same record replaces the older, in its place). False when it was undone. */
export const keepForLater = <K extends CollectionName>(collection: K, record: RecordTypes[K]): boolean => {
  const r = record as unknown as { id: string } & Record<string, unknown>;
  if (undone.has(r.id)) return false;
  put({ op: 'put', collection, id: r.id, record: r, owner });
  return true;
};

/** Keeps a delete to do later (a dose taken back with no connection). */
export const keepDeleteForLater = (collection: CollectionName, id: string) => put({ op: 'delete', collection, id, owner });

/** Forgets a kept save (it was undone before it could be sent). True when there was one. */
export const forgetKept = (id: string): boolean => {
  const all = readAll();
  const rest = all.filter((i) => !(i.id === id && i.owner === owner && i.op === 'put'));
  write(rest);
  return rest.length !== all.length;
};

export const keptCount = () => mine().length;

/** The records waiting to be sent, added to what the server sent back (and the ones waiting to be deleted taken out), so they show. */
export const withKept = (doc: RecordsDoc): RecordsDoc => {
  const items = mine();
  if (!items.length) return doc;
  const out = { ...doc } as Record<string, { id: string }[] | undefined>;
  for (const i of items) {
    const list = out[i.collection];
    if (!list) continue;
    if (i.op === 'delete') out[i.collection] = list.filter((r) => r.id !== i.id);
    else if (i.record && !list.some((r) => r.id === i.id)) out[i.collection] = [...list, i.record];
  }
  return out as unknown as RecordsDoc;
};

/**
 * Why a send failed decides what happens to the record: offline, signed out, too many requests or a server error keep it for the next
 * try; only a record the server says is not valid (400, 404, 409, 422) is dropped, as it can never be sent. A delete of a record the
 * server does not have (404) is done.
 */
const keepTrying = (e: unknown) => {
  const { code, status } = e as { code?: string; status?: number };
  return code === 'offline' || status == null || status === 0 || status === 401 || status === 403 || status === 408 || status === 429 || status >= 500;
};

type Send = (collection: CollectionName, record: { id: string } & Record<string, unknown>) => Promise<unknown>;
type Remove = (collection: CollectionName, id: string) => Promise<unknown>;

let sending: Promise<{ sent: number; dropped: number }> | null = null;

/**
 * Sends what this person has waiting, in order; it stops at the first one that cannot be sent yet and keeps it and the rest for the
 * next time. One send at a time: a second call while one runs gets the same answer.
 */
export const sendKept = (send: Send, remove: Remove = async () => {}): Promise<{ sent: number; dropped: number }> => {
  sending ??= (async () => {
    let sent = 0;
    let dropped = 0;
    const done = (i: Item) => write(readAll().filter((x) => !(x.id === i.id && x.owner === i.owner && x.op === i.op)));
    try {
      for (const item of mine()) {
        try {
          if (item.op === 'delete') await remove(item.collection, item.id);
          else if (item.record) await send(item.collection, item.record);
          done(item);
          sent++;
        } catch (e) {
          if (keepTrying(e)) break;
          done(item);
          // A delete the server cannot do is already done (it does not have it); a save it refuses is lost, and said so.
          if (item.op === 'put') dropped++;
        }
      }
    } finally {
      sending = null;
    }
    return { sent, dropped };
  })();
  return sending;
};
