import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';

/**
 * Something the bot has been asked to do that needs a person's tap before it happens (today: deleting a record). The AI can
 * only *ask*; the action is stored here, bound to the chat that was asked, and runs only when that chat taps the button for
 * it within a few minutes. Taking a pending action removes it, so a button works once.
 */

interface PendingDelete {
  resource: 'expenses' | 'health' | 'trips' | 'milestones' | 'growth';
  id: string;
  /** What the person was shown, so the answer can name it after the record is gone. */
  label: string;
}

export const createPending = async (db: Db, chatId: number, action: 'delete', data: PendingDelete, minutes = 10): Promise<string> => {
  const token = randomBytes(9).toString('base64url');
  await db.query(`INSERT INTO telegram_pending (id, chat_id, action, data, expires_at) VALUES ($1,$2,$3,$4::jsonb, now() + ($5 || ' minutes')::interval)`, [
    token,
    chatId,
    action,
    JSON.stringify(data),
    String(minutes),
  ]);
  return token;
};

/** The action behind a button, removed so it cannot run twice; null when it is unknown, expired, or belongs to another chat. */
export const takePending = async (db: Db, chatId: number, token: string): Promise<{ action: string; data: PendingDelete } | null> => {
  const [row] = await db.query<{ action: string; data: PendingDelete }>(
    `DELETE FROM telegram_pending WHERE id = $1 AND chat_id = $2 AND expires_at > now() RETURNING action, data`,
    [token, chatId],
  );
  return row ?? null;
};

/** "No, keep it": forgets the action without running it. */
export const dropPending = async (db: Db, chatId: number, token: string): Promise<boolean> =>
  (await db.query(`DELETE FROM telegram_pending WHERE id = $1 AND chat_id = $2 RETURNING id`, [token, chatId])).length > 0;
