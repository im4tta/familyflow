import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../api/_lib/db';

/** Local development without a database: an in-memory Postgres that lives as long as the dev server. */
export const createMemoryDb = async (): Promise<Db> => {
  const pg = new PGlite();
  await pg.waitReady;
  return {
    query: async (text, params = []) => (await pg.query(text, params as any[])).rows as any[],
    batch: async (statements) =>
      pg.transaction(async (tx) => {
        const out: any[][] = [];
        for (const s of statements) out.push((await tx.query(s.text, (s.params ?? []) as any[])).rows as any[]);
        return out;
      }),
  };
};
