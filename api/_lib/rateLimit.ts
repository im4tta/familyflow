import type { Db } from './db.js';
import { HttpError } from './http.js';

/**
 * Fixed-window counters in the `login_attempts` table (one row per key), shared by every server instance. A key names what is
 * being limited, for example `login|kosal|203.0.113.9` or `pwchange|kosal`.
 */

/** Counts one more attempt for `key` and returns how many there have been in the current window. */
export const hit = async (db: Db, key: string, windowMinutes = 15): Promise<number> => {
  const window = String(windowMinutes);
  const rows = await db.query<{ count: number }>(
    `INSERT INTO login_attempts (key, count, window_start) VALUES ($1, 1, now())
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN login_attempts.window_start < now() - ($2 || ' minutes')::interval THEN 1 ELSE login_attempts.count + 1 END,
       window_start = CASE WHEN login_attempts.window_start < now() - ($2 || ' minutes')::interval THEN now() ELSE login_attempts.window_start END
     RETURNING count`,
    [key, window],
  );
  return Number(rows[0].count);
};

/** Counts an attempt and refuses with 429 once there have been more than `max` in the window. */
export const throttle = async (db: Db, key: string, opts: { max: number; windowMinutes?: number; message?: string }): Promise<void> => {
  if ((await hit(db, key, opts.windowMinutes)) > opts.max)
    throw new HttpError(429, opts.message ?? 'Too many attempts. Try again in 15 minutes.', 'rate_limited');
};

/** True when `key` has already had `max` or more attempts in the current window (without counting a new one). */
export const over = async (db: Db, key: string, max: number, windowMinutes = 15): Promise<boolean> => {
  const [row] = await db.query<{ count: number }>(`SELECT count FROM login_attempts WHERE key = $1 AND window_start > now() - ($2 || ' minutes')::interval`, [
    key,
    String(windowMinutes),
  ]);
  return !!row && Number(row.count) >= max;
};

export const clear = async (db: Db, key: string): Promise<void> => {
  await db.query(`DELETE FROM login_attempts WHERE key = $1`, [key]);
};

/** Removes counters whose window ended long ago, so the table does not grow with every address that ever tried. */
export const prune = async (db: Db): Promise<void> => {
  await db.query(`DELETE FROM login_attempts WHERE window_start < now() - interval '1 day'`);
};
