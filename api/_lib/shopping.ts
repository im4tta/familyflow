import { z } from 'zod';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { openItems, type ShoppingItem, type Supply, shoppingItemSchema, supplyItemId, supplyState } from '../../shared/shopping.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireParent } from './session.js';
import { randomToken } from './token.js';

/**
 * The shopping list and the home supplies behind it (shared/shopping.ts), kept as family records, so the generic records routes add,
 * change and delete them. What needs the server is buying: ticking an item off also starts the next round of the supply it was added
 * for, and the daily job puts a supply on the list a few days before it is probably gone.
 */

const today = () => toISODate(phnomPenhDate());

const rowsOf = async <T>(db: Db, collection: string): Promise<T[]> =>
  (await db.query<{ data: T }>(`SELECT data FROM family_records WHERE collection = $1`, [collection])).map((r) => r.data);

/** What is still to buy, in the order it was added. */
export const loadOpenItems = async (db: Db): Promise<ShoppingItem[]> => openItems(await rowsOf<ShoppingItem>(db, 'shoppingItem'));

const save = (db: Db, item: ShoppingItem, by: string) =>
  db.query(
    `INSERT INTO family_records (id, collection, date, data, updated_by) VALUES ($1,'shoppingItem',$2,$3::jsonb,$4) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [item.id, item.addedOn, JSON.stringify(item), by],
  );

/** Puts things on the list (a name already waiting on it is not added twice, whatever its case). Returns what was added. */
export const addShoppingItems = async (db: Db, titles: string[], by: string): Promise<ShoppingItem[]> => {
  const waiting = new Set((await loadOpenItems(db)).map((i) => i.title.toLowerCase()));
  const added: ShoppingItem[] = [];
  const start = Date.now();
  for (const title of titles) {
    if (waiting.has(title.toLowerCase())) continue;
    // A millisecond apart, so a list typed at once keeps the order it was typed in.
    const addedAt = new Date(start + added.length).toISOString();
    const item = shoppingItemSchema.parse({ id: randomToken(12), title, done: false, addedBy: by, addedOn: today(), addedAt });
    await save(db, item, by);
    waiting.add(title.toLowerCase());
    added.push(item);
  }
  return added;
};

/**
 * Ticks an item bought (or puts it back on the list). Buying an item added for a supply starts that supply's next round: it was bought
 * today. Ticking an item that is already ticked changes nothing, so two people at the shop do no harm.
 */
export const markBought = async (db: Db, id: string, bought: boolean, by: string): Promise<{ item: ShoppingItem; supply?: Supply } | null> => {
  const [row] = await db.query<{ data: ShoppingItem }>(`SELECT data FROM family_records WHERE id = $1 AND collection = 'shoppingItem'`, [id]);
  if (!row) return null;
  if (row.data.done === bought) return { item: row.data };
  const item: ShoppingItem = { ...row.data, done: bought, doneOn: bought ? today() : null, doneBy: bought ? by : null };
  await db.query(`UPDATE family_records SET data = $2::jsonb, updated_at = now(), updated_by = $3 WHERE id = $1`, [id, JSON.stringify(item), by]);
  if (!bought || !item.supplyId) return { item };
  const [supplyRow] = await db.query<{ data: Supply }>(`SELECT data FROM family_records WHERE id = $1 AND collection = 'supply'`, [item.supplyId]);
  if (!supplyRow) return { item };
  const supply: Supply = { ...supplyRow.data, lastBought: today() };
  await db.query(`UPDATE family_records SET data = $2::jsonb, date = $3, updated_at = now(), updated_by = $4 WHERE id = $1`, [
    supply.id,
    JSON.stringify(supply),
    supply.lastBought,
    by,
  ]);
  return { item, supply };
};

const boughtInput = z.object({ bought: z.boolean() });

/** POST /shopping/<item>/bought: tick an item bought, or put it back. */
export const postBought = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireParent(req);
  const done = await markBought(db, id, boughtInput.parse(req.body).bought, user.username);
  if (!done) throw new HttpError(404, 'That item is no longer on the list');
  sendJson(res, 200, done);
};

/**
 * Daily: a supply that is probably running out within a few days goes on the list (once for that round) and the parents are told. The
 * list item's id is made from the supply and the day it runs out, so the job never adds or announces a round twice.
 */
export const remindSupplies = async (db: Db, day: string): Promise<string[]> => {
  const sent: string[] = [];
  for (const supply of await rowsOf<Supply>(db, 'supply')) {
    if (!supply.remind) continue;
    const { state, due } = supplyState(supply, day);
    if (state === 'ok') continue;
    const item: ShoppingItem = {
      id: supplyItemId(supply.id, due),
      title: supply.name,
      done: false,
      addedBy: null,
      addedOn: day,
      supplyId: supply.id,
    };
    if (!(await save(db, item, 'system')).length) continue;
    const key = `supply:${supply.id}:${due}`;
    if (await notify(db, { kind: 'supplyLow', params: { title: supply.name, days: supply.everyDays, module: 'Shopping' }, url: '/shopping', dedupeKey: key }))
      sent.push(key);
  }
  return sent;
};
