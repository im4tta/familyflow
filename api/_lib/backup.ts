import { Buffer } from 'node:buffer';
import { type ArchiveFile, buildArchive } from '../../shared/backupFormat.js';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { DATA_TABLES, type DataTable } from './dataTables.js';
import type { Db, Row } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { requireUser } from './session.js';
import { sendDocument, sendMessage, telegramConfigured } from './telegram.js';

/**
 * Backups of the family's data (the archive layout is in shared/backupFormat.ts). Three ways to get one: Settings → Download everything
 * (the browser asks for the data a piece at a time, so no single answer is too big), Settings → Send a backup to Telegram, and a copy
 * sent to each admin's Telegram on the first daily job of every month. Admins only: it holds addresses, documents and health notes.
 */

/** Left out of a backup: secrets, and what belongs to one device or one Telegram connection (people connect again after a restore). */
const SKIP = new Set(['passkey_credentials', 'push_subscriptions', 'telegram_chats', 'notification_reads']);

/** Columns left out of a table's rows: passwords, and the file bytes (the files go in the archive as files). */
const OMIT: Record<string, string[]> = { users: ['password_hash'], attachments: ['data'] };

/** What a backup holds: the family's tables plus the list of people (without passwords). */
export const BACKUP_TABLES: DataTable[] = [...DATA_TABLES.filter((t) => !SKIP.has(t.name)), { name: 'users', order: 'username', chunk: 200 }];

/** Telegram accepts a bot's file up to 50 MB; a little less is used so the message around it fits. */
export const TELEGRAM_LIMIT = 48_000_000;

/** A table's rows, from `offset`, at most `table.chunk` of them (without the omitted columns). */
const readChunk = async (db: Db, table: DataTable, offset: number): Promise<Row[]> => {
  const rows = await db.query<{ rows: Row[] | null }>(
    `SELECT json_agg(to_jsonb(t) - $1::text[]) AS rows FROM (SELECT * FROM ${table.name} ORDER BY ${table.order} LIMIT ${table.chunk} OFFSET $2) t`,
    [OMIT[table.name] ?? [], offset],
  );
  return rows[0]?.rows ?? [];
};

const readTable = async (db: Db, table: DataTable): Promise<Row[]> => {
  const out: Row[] = [];
  for (let offset = 0; ; offset += table.chunk) {
    const chunk = await readChunk(db, table, offset);
    out.push(...chunk);
    if (chunk.length < table.chunk) return out;
  }
};

const dataUrl = /^data:([^;]+);base64,(.*)$/s;

/** The attached photos and PDFs, a few at a time (each can weigh a few megabytes). */
const readFiles = async (db: Db): Promise<ArchiveFile[]> => {
  const out: ArchiveFile[] = [];
  for (let offset = 0; ; offset += 3) {
    const rows = await db.query<{ id: string; name: string; data: string }>(`SELECT id, name, data FROM attachments ORDER BY id LIMIT 3 OFFSET $1`, [offset]);
    for (const r of rows) {
      const m = dataUrl.exec(r.data);
      if (m) out.push({ id: r.id, name: r.name, mime: m[1], bytes: new Uint8Array(Buffer.from(m[2], 'base64')) });
    }
    if (rows.length < 3) return out;
  }
};

interface BackupResult {
  bytes: Uint8Array;
  fileName: string;
  tables: Record<string, number>;
  files: number;
  omittedFiles: number;
}

/**
 * Builds a backup. When the whole thing is bigger than `maxBytes` the attached files are left out (and the README says so), so a
 * backup that has to fit somewhere (Telegram) still arrives; the browser download has no such limit.
 */
export const buildBackup = async (db: Db, now = new Date(), maxBytes = Number.POSITIVE_INFINITY): Promise<BackupResult> => {
  const date = toISODate(phnomPenhDate(now));
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) tables[t.name] = await readTable(db, t);
  const files = await readFiles(db);
  const fileName = `familyflow-backup-${date}.zip`;
  const counts = () => Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  const full = buildArchive({ date, tables, files });
  if (full.length <= maxBytes || files.length === 0) return { bytes: full, fileName, tables: counts(), files: files.length, omittedFiles: 0 };
  const light = buildArchive({ date, tables, files: [], omittedFiles: files.length });
  return { bytes: light, fileName, tables: counts(), files: 0, omittedFiles: files.length };
};

// ---------- the monthly backup, and sending one now ----------

interface LastBackup {
  at: string;
  bytes: number;
  files: number;
  omittedFiles: number;
  sentTo: number;
  ok: boolean;
  error?: string;
}

const LAST_KEY = 'backup_last';

const readLast = async (db: Db): Promise<LastBackup | null> => {
  const [row] = await db.query<{ value: string }>(`SELECT value FROM schema_meta WHERE key = $1`, [LAST_KEY]);
  try {
    return row ? (JSON.parse(row.value) as LastBackup) : null;
  } catch {
    return null;
  }
};

const writeLast = (db: Db, last: LastBackup) =>
  db.query(`INSERT INTO schema_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [LAST_KEY, JSON.stringify(last)]);

const megabytes = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;

/** The chats of admins (or of the admin named) that want the backup; a chat can turn it off in /notify. */
const adminChats = async (db: Db, username?: string): Promise<{ chat_id: string; language: string | null }[]> =>
  db.query(
    `SELECT t.chat_id, a.language FROM telegram_chats t JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
     WHERE u.role = 'Admin' AND ($1::text IS NULL OR t.username = $1) AND coalesce((t.prefs->>'backup')::boolean, true)`,
    [username ?? null],
  );

const caption = (lang: 'en' | 'km', r: BackupResult) => {
  const rows = Object.values(r.tables).reduce((a, b) => a + b, 0);
  const size = megabytes(r.bytes.length);
  if (lang === 'km')
    return `🗄 ការបម្រុងទុកទិន្នន័យគ្រួសារ (${size})។ ${rows} ជួរ${r.files ? ` និងឯកសារ ${r.files}` : ''}។${r.omittedFiles ? ` ឯកសារ ${r.omittedFiles} មិនបានដាក់បញ្ចូលទេ ព្រោះធំពេក៖ ទាញយកទាំងអស់ពីការកំណត់។` : ''} សូមរក្សាទុកនៅកន្លែងសុវត្ថិភាព។`;
  return `🗄 Family data backup (${size}): ${rows} rows${r.files ? ` and ${r.files} files` : ''}.${r.omittedFiles ? ` ${r.omittedFiles} files were left out because it would be too large: download everything from Settings.` : ''} Keep it somewhere safe.`;
};

/**
 * Sends a backup to admins' Telegram chats. `monthly` skips a chat that already got this month's (so the daily job can call it every
 * day), and a failure is said in the chat instead of being lost. Returns how many chats got the file.
 */
const sendBackups = async (db: Db, opts: { now?: Date; username?: string; monthly?: boolean } = {}): Promise<number> => {
  if (!telegramConfigured()) return 0;
  const now = opts.now ?? new Date();
  const month = toISODate(phnomPenhDate(now)).slice(0, 7);
  let chats = await adminChats(db, opts.username);
  // Which chats already have this month's, kept in schema_meta (the chat log is cleared after 30 days, which a long month outlasts).
  const sentKey = `backup_sent:${month}`;
  const done = new Set<string>();
  if (opts.monthly) {
    const [row] = await db.query<{ value: string }>(`SELECT value FROM schema_meta WHERE key = $1`, [sentKey]);
    for (const id of (JSON.parse(row?.value ?? '[]') as string[]) ?? []) done.add(String(id));
    chats = chats.filter((c) => !done.has(String(c.chat_id)));
  }
  if (!chats.length) return 0;
  try {
    const result = await buildBackup(db, now, TELEGRAM_LIMIT);
    if (result.bytes.length > TELEGRAM_LIMIT) throw new Error(`the data alone is ${megabytes(result.bytes.length)}, more than Telegram accepts`);
    let delivered = 0;
    for (const c of chats) {
      const lang = c.language === 'en' ? 'en' : 'km';
      try {
        await sendDocument(Number(c.chat_id), result.fileName, result.bytes, caption(lang, result), 'application/zip');
        delivered++;
        if (opts.monthly) {
          done.add(String(c.chat_id));
          await db.query(`INSERT INTO schema_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [
            sentKey,
            JSON.stringify([...done]),
          ]);
        }
      } catch (e) {
        console.error('Backup could not be sent to a chat', e);
      }
    }
    await writeLast(db, {
      at: now.toISOString(),
      bytes: result.bytes.length,
      files: result.files,
      omittedFiles: result.omittedFiles,
      sentTo: delivered,
      ok: delivered > 0,
    });
    return delivered;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error('Backup failed', e);
    await writeLast(db, { at: now.toISOString(), bytes: 0, files: 0, omittedFiles: 0, sentTo: 0, ok: false, error });
    for (const c of chats)
      await sendMessage(
        Number(c.chat_id),
        c.language === 'en' ? `⚠️ The monthly backup could not be made: ${error}` : `⚠️ មិនអាចបម្រុងទុកទិន្នន័យប្រចាំខែបានទេ៖ ${error}`,
      ).catch(() => {});
    return 0;
  }
};

// ---------- the endpoints ----------

const requireAdmin = async (req: Req) => {
  const user = await requireUser(req);
  if (user.role !== 'Admin') throw new HttpError(403, 'Only an admin can use backups', 'forbidden');
  return user;
};

/** GET /api/backup: when the last backup went out and whether a Telegram chat is connected to receive one. */
export const getBackupStatus = async (db: Db, req: Req, res: Res) => {
  const user = await requireAdmin(req);
  const chats = await adminChats(db, user.username);
  sendJson(res, 200, { last: await readLast(db), telegram: telegramConfigured(), chats: chats.length });
};

/** POST /api/backup/telegram: a backup now, to this admin's own connected chats. */
export const postBackupNow = async (db: Db, req: Req, res: Res) => {
  const user = await requireAdmin(req);
  if (!telegramConfigured()) throw new HttpError(503, 'The Telegram bot is not set up', 'telegram_unconfigured');
  if (!(await adminChats(db, user.username)).length) throw new HttpError(400, 'Connect Telegram first (Settings → Telegram)', 'no_chat');
  const delivered = await sendBackups(db, { username: user.username });
  const last = await readLast(db);
  if (!delivered) throw new HttpError(502, last?.error ?? 'The backup could not be sent', 'send_failed');
  sendJson(res, 200, { last, telegram: true, chats: delivered });
};

/** GET /api/export: what a full download consists of: each table with its row count and chunk size, and the files. */
export const getExportManifest = async (db: Db, req: Req, res: Res) => {
  await requireAdmin(req);
  const tables = await Promise.all(
    BACKUP_TABLES.map(async (t) => ({
      name: t.name,
      chunk: t.chunk,
      rows: Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.name}`))[0].n),
    })),
  );
  const files = await db.query(`SELECT id, name, mime, size FROM attachments ORDER BY id`);
  sendJson(res, 200, { date: toISODate(phnomPenhDate()), tables, files });
};

/** GET /api/export/table/<name>?offset=N: the next chunk of one table. */
export const getExportChunk = async (db: Db, req: Req, res: Res, name: string) => {
  await requireAdmin(req);
  const table = BACKUP_TABLES.find((t) => t.name === name);
  if (!table) throw new HttpError(404, 'Unknown table', 'unknown_table');
  const offset = Math.max(0, Number.parseInt(new URL(req.url ?? '/', 'http://localhost').searchParams.get('offset') ?? '0', 10) || 0);
  sendJson(res, 200, { rows: await readChunk(db, table, offset) });
};

/** The first of each month the daily job sends the backup; one missed (the bot was off) goes out on the next run. */
export const runMonthlyBackup = async (db: Db, now: Date) => {
  await db.query(`DELETE FROM schema_meta WHERE key LIKE 'backup_sent:%' AND key <> $1`, [`backup_sent:${toISODate(phnomPenhDate(now)).slice(0, 7)}`]);
  return sendBackups(db, { now, monthly: true });
};
