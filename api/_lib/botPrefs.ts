import { COPY, type Lang, type Pref } from './botCommon.js';
import type { Db } from './db.js';
import type { Buttons } from './telegram.js';

/** Notification settings (/notify): one toggle per kind of message the bot sends; everything is on until turned off. */

const PREFS: Pref[] = ['digest', 'alerts', 'medicine', 'budget', 'weekly', 'monthly', 'backup'];

/** The backup file is for admins: it is not offered to anyone else. */
const offered = (role: string) => PREFS.filter((key) => key !== 'backup' || role === 'Admin');

export const isPref = (key: string): key is Pref => (PREFS as string[]).includes(key);

export const prefsOf = async (db: Db, chatId: number): Promise<Record<string, unknown>> => {
  const [row] = await db.query(`SELECT prefs FROM telegram_chats WHERE chat_id = $1`, [chatId]);
  return row?.prefs ?? {};
};

export const prefButtons = (lang: Lang, prefs: Record<string, unknown>, role = 'User'): Buttons =>
  offered(role).map((key) => [{ text: `${prefs[key] === false ? '⬜' : '✅'} ${COPY[lang].prefs[key]}`, data: `n:${key}` }]);

export const togglePref = async (db: Db, chatId: number, key: Pref): Promise<Record<string, unknown>> => {
  const [row] = await db.query(
    `UPDATE telegram_chats SET prefs = prefs || jsonb_build_object($2::text, NOT coalesce((prefs->>$2::text)::boolean, true))
     WHERE chat_id = $1 RETURNING prefs`,
    [chatId, key],
  );
  return row?.prefs ?? {};
};
