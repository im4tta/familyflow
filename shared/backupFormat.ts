import { strToU8, unzipSync, type Zippable, zipSync } from 'fflate';

/**
 * What a family backup looks like inside, written the same way by the server (the monthly file sent to Telegram) and the browser
 * (Settings → Download everything), and read back by the restore tool. Plain JSON and the original files, so it can still be opened
 * years from now with nothing but a ZIP program:
 *
 *   familyflow-backup-2026-10-24/
 *     README.txt            what this is, what is left out, how to restore
 *     manifest.json         the date, how many rows each table has, which files are inside
 *     data/<table>.json     every row of a table, as a JSON list
 *     files/<id>__<name>    each attached photo or PDF, as the original bytes
 */

const ARCHIVE_VERSION = 1;

export interface ArchiveFile {
  /** The attachment id (the same id the rows refer to). */
  id: string;
  name: string;
  mime: string;
  bytes: Uint8Array;
}

interface ArchiveInput {
  /** YYYY-MM-DD, in the folder name and the README. */
  date: string;
  /** Rows by table name. */
  tables: Record<string, unknown[]>;
  files: ArchiveFile[];
  /** How many files were left out (a backup sent to Telegram has a size limit); 0 for a full one. */
  omittedFiles?: number;
}

interface Manifest {
  version: number;
  date: string;
  tables: Record<string, number>;
  files: { id: string; name: string; mime: string; path: string }[];
  omittedFiles: number;
}

/** A file name safe to put inside a ZIP and on any computer. */
const safeName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}._ -]+/gu, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 80) || 'file';

const filePath = (file: Pick<ArchiveFile, 'id' | 'name'>) => `files/${safeName(file.id)}__${safeName(file.name)}`;

const readme = (m: Manifest) =>
  [
    `FamilyFlow backup, ${m.date}`,
    '',
    'This is a copy of your family data. Keep it somewhere safe: it has addresses, documents, health notes and photos.',
    '',
    'data/   every table as a JSON list (open in any text editor or spreadsheet tool)',
    'files/  the photos and PDFs attached to records, as the original files',
    'manifest.json  how many rows each table has and which files are inside',
    '',
    m.omittedFiles
      ? `${m.omittedFiles} attached file(s) are NOT in this copy because it would have been too large to send. Download everything from Settings → Backup to get them.`
      : 'All attached files are included.',
    '',
    'Left out on purpose: passwords and sign-in keys, each device and Telegram connection, and the bot chat history. People are connected again after a restore.',
    '',
    'To restore into a FamilyFlow database (this replaces what is there):',
    '  DATABASE_URL=<the database address> npx tsx scripts/restore-backup.ts <this file>.zip --yes',
    '',
    'Tables: ' +
      Object.entries(m.tables)
        .map(([name, n]) => `${name} (${n})`)
        .join(', '),
    '',
  ].join('\n');

/** Lays a backup out as the files of a ZIP and compresses it. */
export const buildArchive = (input: ArchiveInput): Uint8Array => {
  const root = `familyflow-backup-${input.date}`;
  const manifest: Manifest = {
    version: ARCHIVE_VERSION,
    date: input.date,
    tables: Object.fromEntries(Object.entries(input.tables).map(([name, rows]) => [name, rows.length])),
    files: input.files.map((f) => ({ id: f.id, name: f.name, mime: f.mime, path: filePath(f) })),
    omittedFiles: input.omittedFiles ?? 0,
  };
  const zip: Zippable = {
    [`${root}/README.txt`]: strToU8(readme(manifest)),
    [`${root}/manifest.json`]: strToU8(JSON.stringify(manifest, null, 2)),
  };
  for (const [name, rows] of Object.entries(input.tables)) zip[`${root}/data/${name}.json`] = strToU8(JSON.stringify(rows));
  // Photos and PDFs are already compressed; storing them as they are is quicker and no bigger.
  for (const f of input.files) zip[`${root}/${filePath(f)}`] = [f.bytes, { level: 0 }];
  return zipSync(zip, { level: 6 });
};

interface ReadArchive {
  manifest: Manifest;
  tables: Record<string, unknown[]>;
  files: ArchiveFile[];
}

/** Reads a backup made by buildArchive. Throws a plain message when the file is not one. */
export const readArchive = (bytes: Uint8Array): ReadArchive => {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('This is not a ZIP file');
  }
  const names = Object.keys(entries);
  const manifestPath = names.find((n) => /^[^/]+\/manifest\.json$/.test(n));
  if (!manifestPath) throw new Error('This is not a FamilyFlow backup (no manifest.json)');
  const manifest = JSON.parse(new TextDecoder().decode(entries[manifestPath])) as Manifest;
  if (manifest.version !== ARCHIVE_VERSION) throw new Error(`This backup is version ${manifest.version}; this tool reads version ${ARCHIVE_VERSION}`);
  const root = manifestPath.slice(0, manifestPath.indexOf('/') + 1);
  const tables: Record<string, unknown[]> = {};
  for (const name of Object.keys(manifest.tables)) {
    const data = entries[`${root}data/${name}.json`];
    if (!data) throw new Error(`The backup is missing data/${name}.json`);
    tables[name] = JSON.parse(new TextDecoder().decode(data)) as unknown[];
  }
  const files = manifest.files.flatMap((f) => {
    const data = entries[`${root}${f.path}`];
    return data ? [{ id: f.id, name: f.name, mime: f.mime, bytes: data }] : [];
  });
  return { manifest, tables, files };
};
