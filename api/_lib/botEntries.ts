import { EXPENSE_CATEGORIES } from '../../shared/types.js';
import { COPY, categoryLabel, type Lang, type Linked, usd } from './botCommon.js';
import type { Db } from './db.js';
import { remove } from './models.js';
import type { Buttons } from './telegram.js';

/**
 * Entries the bot saved (a quick expense, a growth measurement) and what can be done to them afterwards: undo, change the
 * category. The chat log remembers each saved entry as a "ref" (see splitRef), so only an entry this chat made can be touched.
 */

export const categoryButtons = (lang: Lang, ref: string): Buttons => {
  const rows: Buttons = [];
  EXPENSE_CATEGORIES.forEach((c, i) => {
    if (i % 3 === 0) rows.push([]);
    rows[rows.length - 1].push({ text: categoryLabel(c, lang), data: `s:${ref}:${c}` });
  });
  rows.push([{ text: COPY[lang].backButton, data: `b:${ref}` }]);
  return rows;
};

/** A remembered entry: "growth:<id>" for growth, a bare id for expenses (as earlier versions stored them). */
export const splitRef = (ref: string): ['expenses' | 'growth', string] => (ref.startsWith('growth:') ? ['growth', ref.slice(7)] : ['expenses', ref]);

/** Short description of a remembered entry, for "Removed: …". */
export const describeRef = async (db: Db, resource: 'expenses' | 'growth', id: string) => {
  if (resource === 'growth') {
    const [g] = await db.query(`SELECT heightcm, weightkg FROM growth_records WHERE id = $1`, [id]);
    return g ? `${Number(g.heightcm)} cm · ${Number(g.weightkg)} kg` : null;
  }
  const [e] = await db.query(`SELECT title, amount FROM expenses WHERE id = $1`, [id]);
  return e ? `${e.title} ${usd(Number(e.amount))}` : null;
};

/** /undo: removes the last quick entry from this chat, within an hour. */
export const undo = async (db: Db, chatId: number, user: Linked) => {
  const t = COPY[user.lang];
  const [last] = await db.query<{ id: string; text: string }>(
    `SELECT id, text FROM telegram_log WHERE chat_id = $1 AND role = 'saved' AND created_at > now() - interval '1 hour' ORDER BY id DESC LIMIT 1`,
    [chatId],
  );
  if (!last) return t.nothingToUndo;
  const [resource, id] = splitRef(last.text);
  const what = await describeRef(db, resource, id);
  await remove(db, resource, id);
  await db.query(`DELETE FROM telegram_log WHERE id = $1`, [last.id]);
  return what ? t.undone(what) : t.nothingToUndo;
};
