import { Buffer } from 'node:buffer';
import { readArchive } from '../../shared/backupFormat.js';
import { BACKUP_TABLES } from './backup.js';
import type { Db } from './db.js';
import { storeFile } from './fileStore.js';
import { hashPassword } from './password.js';
import { ensureSchema } from './schema.js';
import { randomToken } from './token.js';

/**
 * Puts a backup (backup.ts / shared/backupFormat.ts) back into a FamilyFlow database. This replaces the family data that is there. People
 * who are in the backup but not yet in the database are added without a password (a parent signs in with the FAMILY_USERS password;
 * a child or a guest is invited again from Settings, which also connects their Telegram). Run from scripts/restore-backup.ts.
 */

interface RestoreResult {
  tables: Record<string, number>;
  files: number;
  /** Attachment rows whose file was not in the backup (a backup sent to Telegram can leave files out): they are not restored. */
  missingFiles: number;
  peopleAdded: number;
}

export const restoreBackup = async (db: Db, bytes: Uint8Array): Promise<RestoreResult> => {
  const { tables, files } = readArchive(bytes);
  await ensureSchema(db);

  const fileById = new Map(files.map((f) => [f.id, f]));
  const attachments = (tables.attachments ?? []) as { id: string; mime?: string }[];
  const restorable = attachments.filter((a) => fileById.has(a.id));
  // Each file goes back where new files go: Neon Object Storage when it is set up, else into the row (fileStore.ts).
  const stored = new Map<string, string>();
  for (const a of restorable) {
    const f = fileById.get(a.id);
    const mime = f?.mime ?? a.mime ?? 'application/octet-stream';
    stored.set(a.id, await storeFile(a.id, mime, `data:${mime};base64,${Buffer.from(f?.bytes ?? new Uint8Array()).toString('base64')}`));
  }
  const rowsFor = (name: string): unknown[] => {
    if (name === 'attachments') return restorable.map((a) => ({ ...a, data: stored.get(a.id) }));
    return tables[name] ?? [];
  };

  // The tables go in the order the app copies them (a table that points at another comes after it). A table the backup does not have
  // (an older backup, before the table existed) is simply emptied.
  const known = BACKUP_TABLES.filter((t) => t.name !== 'users');
  // CASCADE also empties the rows that point at these (notification read marks); the people, their devices and Telegram connections stay.
  await db.query(`TRUNCATE ${known.map((t) => t.name).join(', ')} CASCADE`);
  const counts: Record<string, number> = {};
  for (const t of known) {
    const rows = rowsFor(t.name);
    counts[t.name] = rows.length;
    // A few rows per statement: rows with photos are large.
    for (let i = 0; i < rows.length; i += t.chunk)
      await db.query(`INSERT INTO ${t.name} SELECT * FROM json_populate_recordset(NULL::${t.name}, $1::json)`, [JSON.stringify(rows.slice(i, i + t.chunk))]);
  }
  // Notification ids keep counting from where the restored ones end.
  await db.query(`SELECT setval(pg_get_serial_sequence('notifications', 'id'), GREATEST((SELECT coalesce(max(id), 0) FROM notifications), 1))`);

  let peopleAdded = 0;
  for (const p of (tables.users ?? []) as { username: string; name: string; role: string }[]) {
    const added = await db.query(
      `INSERT INTO users (username, name, role, password_hash) VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING RETURNING username`,
      [p.username, p.name, p.role, await hashPassword(randomToken(40))],
    );
    peopleAdded += added.length;
  }
  return { tables: counts, files: restorable.length, missingFiles: attachments.length - restorable.length, peopleAdded };
};
