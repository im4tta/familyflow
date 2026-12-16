import { type ArchiveFile, buildArchive } from '@shared/backupFormat';
import { request, requestBytes } from './api';

export interface BackupStatus {
  last: { at: string; bytes: number; files: number; omittedFiles: number; sentTo: number; ok: boolean; error?: string } | null;
  /** Whether the Telegram bot is set up at all. */
  telegram: boolean;
  /** How many of this admin's Telegram chats can receive a backup. */
  chats: number;
}

export const fetchBackupStatus = () => request<BackupStatus>('GET', '/backup');
export const sendBackupToTelegram = () => request<BackupStatus>('POST', '/backup/telegram');

interface ExportManifest {
  date: string;
  tables: { name: string; chunk: number; rows: number }[];
  files: { id: string; name: string; mime: string; size: number }[];
}

/** What a download has done so far, for a progress bar: `done` of `total` pieces (table chunks and files). */
type Progress = (done: number, total: number) => void;

/**
 * Builds the whole backup in the browser: asks for each table a piece at a time and for each file one by one (so no single answer is
 * too big for the server to send), then lays them out as the same ZIP the monthly Telegram backup is.
 */
export const buildFullBackup = async (onProgress: Progress = () => {}): Promise<{ bytes: Uint8Array; fileName: string }> => {
  const manifest = await request<ExportManifest>('GET', '/export');
  const pieces = manifest.tables.reduce((n, t) => n + Math.max(1, Math.ceil(t.rows / t.chunk)), 0) + manifest.files.length;
  let done = 0;
  const step = () => onProgress(++done, pieces);

  const tables: Record<string, unknown[]> = {};
  for (const t of manifest.tables) {
    const rows: unknown[] = [];
    for (let offset = 0; offset === 0 || offset < t.rows; offset += t.chunk) {
      rows.push(...(await request<{ rows: unknown[] }>('GET', `/export/table/${encodeURIComponent(t.name)}?offset=${offset}`)).rows);
      step();
    }
    tables[t.name] = rows;
  }
  const files: ArchiveFile[] = [];
  for (const f of manifest.files) {
    files.push({ id: f.id, name: f.name, mime: f.mime, bytes: await requestBytes(`/attachment/${encodeURIComponent(f.id)}`) });
    step();
  }
  return { bytes: buildArchive({ date: manifest.date, tables, files }), fileName: `familyflow-backup-${manifest.date}.zip` };
};

/** Hands the file to the browser's download. */
export const saveFile = (bytes: Uint8Array, fileName: string) => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
