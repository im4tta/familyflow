import { z } from 'zod';
import { verifyReauth } from './auth.js';
import { DATA_TABLES } from './dataTables.js';
import { connect, type Db, databaseRegion } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { ensureSchema } from './schema.js';
import { requireUser } from './session.js';

/**
 * Moving the family's data to a new database (for example a Neon project in Singapore, next to a Vercel function in sin1).
 * Set OLD_DATABASE_URL to the previous connection string and DATABASE_URL to the new one; an admin then runs the copy from
 * Settings. It goes one chunk per request so no single call comes near the function time limit, and it can be re-run.
 */
const sourceUrl = () => process.env.OLD_DATABASE_URL?.trim() || null;

const cursorSchema = z.object({ table: z.string(), offset: z.number().int().min(0) });
type Cursor = z.infer<typeof cursorSchema>;

interface StepResult {
  done: boolean;
  next: Cursor | null;
  table: string | null;
  copied: number;
  progress: number;
}

/** Wipes the family tables in the target and brings the accounts across. Accounts are upserted, never deleted, so the
 * person running the copy can always sign in again even if it stops half way. */
export const startCopy = async (source: Db, target: Db): Promise<StepResult> => {
  await Promise.all([ensureSchema(source), ensureSchema(target)]);
  const [users] = await source.batch([{ text: `SELECT coalesce(json_agg(u), '[]'::json) AS rows FROM users u` }]);
  await target.batch([
    { text: `TRUNCATE ${DATA_TABLES.map((t) => t.name).join(', ')}` },
    {
      text: `INSERT INTO users SELECT * FROM json_populate_recordset(NULL::users, $1::json)
             ON CONFLICT (username) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
      params: [JSON.stringify(users[0]?.rows ?? [])],
    },
  ]);
  return { done: false, next: { table: DATA_TABLES[0].name, offset: 0 }, table: 'users', copied: (users[0]?.rows ?? []).length, progress: 0 };
};

/** Copies the next chunk of one table. Returns the cursor for the following call, or done. */
export const copyStep = async (source: Db, target: Db, cursor: Cursor): Promise<StepResult> => {
  const index = DATA_TABLES.findIndex((t) => t.name === cursor.table);
  if (index < 0) throw new HttpError(400, 'Unknown table');
  const table = DATA_TABLES[index];
  const rows = await source.query<{ rows: unknown[] | null }>(
    `SELECT json_agg(t) AS rows FROM (SELECT * FROM ${table.name} ORDER BY ${table.order} LIMIT ${table.chunk} OFFSET $1) t`,
    [cursor.offset],
  );
  const chunk = rows[0]?.rows ?? [];
  if (chunk.length) {
    await target.query(`INSERT INTO ${table.name} SELECT * FROM json_populate_recordset(NULL::${table.name}, $1::json)`, [JSON.stringify(chunk)]);
  }
  const tableDone = chunk.length < table.chunk;
  if (tableDone && table.name === 'notifications') {
    // Keep new notification ids above the copied ones.
    await target.query(`SELECT setval(pg_get_serial_sequence('notifications', 'id'), GREATEST((SELECT max(id) FROM notifications), 1))`);
  }
  const nextTable = tableDone ? DATA_TABLES[index + 1] : table;
  const next = nextTable ? { table: nextTable.name, offset: tableDone ? 0 : cursor.offset + chunk.length } : null;
  return { done: !next, next, table: table.name, copied: chunk.length, progress: Math.round(((index + (tableDone ? 1 : 0.5)) / DATA_TABLES.length) * 100) };
};

const requireAdmin = async (req: Req) => {
  const session = await requireUser(req);
  if (session.role !== 'Admin') throw new HttpError(403, 'Admins only');
  return session;
};

/** GET: whether a copy can run here. */
export const copyStatus = async (_db: Db, req: Req, res: Res) => {
  await requireAdmin(req);
  const from = sourceUrl();
  sendJson(res, 200, {
    available: !!from && from !== process.env.DATABASE_URL,
    from: from ? databaseRegion(from) : null,
    to: databaseRegion(),
  });
};

/** POST: { password } starts the copy (it replaces the family data here); { cursor } continues it. */
export const copyFromOld = async (db: Db, req: Req, res: Res) => {
  const session = await requireAdmin(req);
  const from = sourceUrl();
  if (!from) throw new HttpError(400, 'OLD_DATABASE_URL is not set', 'not_configured');
  if (from === process.env.DATABASE_URL) throw new HttpError(400, 'OLD_DATABASE_URL is the same database as DATABASE_URL', 'same_database');
  const body = z.object({ password: z.string().max(200).optional(), cursor: cursorSchema.optional() }).parse(req.body);
  const source = connect(from);
  if (!body.cursor) {
    await verifyReauth(db, session.username, body.password ?? '');
    return sendJson(res, 200, await startCopy(source, db));
  }
  sendJson(res, 200, await copyStep(source, db, body.cursor));
};
