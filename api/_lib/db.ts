import { neon } from '@neondatabase/serverless';
import { HttpError } from './http.js';

export type Row = Record<string, any>;
export interface Statement {
  text: string;
  params?: unknown[];
}

/** Minimal database surface. The API only ever talks to this, so tests can swap in an in-memory Postgres. */
export interface Db {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs statements as one round trip / one transaction and returns each result set in order. */
  batch(statements: Statement[]): Promise<Row[][]>;
}

let current: Db | null = null;

export const setDb = (db: Db | null) => {
  current = db;
};

/** A Db over Neon's HTTP driver: every query (or batch) is one HTTPS round trip, no connection to keep alive. */
export const connect = (url: string): Db => {
  const sql = neon(url);
  return {
    query: (text, params = []) => sql.query(text, params) as Promise<any[]>,
    batch: (statements) => sql.transaction(statements.map((s) => sql.query(s.text, s.params ?? []))) as Promise<Row[][]>,
  };
};

/** A pasted value without what often comes along with it: spaces, quotes, a `psql` or `DATABASE_URL=` prefix. */
const pasted = (raw: string | undefined) =>
  (raw ?? '')
    .trim()
    .replace(/^psql\s+/, '')
    .replace(/^DATABASE_URL\s*=\s*/, '')
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();

/**
 * DATABASE_URL as Neon expects it. Fixes what a hand-pasted value often carries (spaces, quotes, a `psql` or
 * `DATABASE_URL=` prefix), takes the password from PGPASSWORD / POSTGRES_PASSWORD when the URL has none (as the Neon
 * integration sets them), and otherwise says what is wrong instead of failing later as "cannot reach the database".
 */
export const databaseUrl = (raw = process.env.DATABASE_URL, env: Record<string, string | undefined> = process.env): string => {
  const value = pasted(raw);
  if (!value) throw new HttpError(500, 'DATABASE_URL is not set on the server. Add it in Vercel, then redeploy.', 'config');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(500, 'DATABASE_URL is not a connection string. Paste the one from Neon (postgresql://…), then redeploy.', 'config');
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    throw new HttpError(500, 'DATABASE_URL must start with postgresql://. Paste the one from Neon, then redeploy.', 'config');
  }
  if (!url.password) {
    const password = env.PGPASSWORD || env.POSTGRES_PASSWORD;
    if (!password) {
      throw new HttpError(
        500,
        'DATABASE_URL has no password. In Neon → Connect, turn on "Show password", copy the whole string into DATABASE_URL in Vercel, then redeploy.',
        'config',
      );
    }
    url.password = password;
  }
  return url.toString();
};

/** The database name in DATABASE_URL ('neondb' when it cannot be read); needs no password. */
export const databaseName = (raw = process.env.DATABASE_URL): string => {
  try {
    return decodeURIComponent(new URL(pasted(raw)).pathname.replace(/^\//, '')) || 'neondb';
  } catch {
    return 'neondb';
  }
};

export const getDb = (): Db => {
  if (current) return current;
  current = connect(databaseUrl());
  return current;
};

/** The cloud region in a Neon connection string's host (ep-name-123.ap-southeast-1.aws.neon.tech), if it has one. */
export const databaseRegion = (url = process.env.DATABASE_URL): string | null => {
  try {
    return /\.([a-z]{2}-[a-z]+-\d)\./.exec(new URL(url ?? '').hostname)?.[1] ?? null;
  } catch {
    return null;
  }
};
