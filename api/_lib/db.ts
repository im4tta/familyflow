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

export const getDb = (): Db => {
  if (current) return current;
  const url = process.env.DATABASE_URL;
  if (!url) throw new HttpError(500, 'DATABASE_URL is not set on the server. Add it in Vercel, then redeploy.', 'config');
  current = connect(url);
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
