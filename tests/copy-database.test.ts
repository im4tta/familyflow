import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import type { Db } from '../api/_lib/db';
import { copyStep, startCopy } from '../api/_lib/migrate';
import { ensureSchema } from '../api/_lib/schema';

/** Moving to a database in another region: everything in the old one arrives in the new one, accounts survive. */
const pglite = async (): Promise<{ db: Db; pg: PGlite }> => {
  const pg = new PGlite();
  await pg.waitReady;
  const db: Db = {
    query: async (t, p = []) => (await pg.query(t, p as any[])).rows as any[],
    batch: async (st) =>
      pg.transaction(async (tx) => {
        const out: any[][] = [];
        for (const s of st) out.push((await tx.query(s.text, (s.params ?? []) as any[])).rows as any[]);
        return out;
      }),
  };
  return { db, pg };
};

const copyAll = async (source: Db, target: Db) => {
  let step = await startCopy(source, target);
  let calls = 1;
  while (!step.done && step.next) {
    step = await copyStep(source, target, step.next);
    calls++;
  }
  return { step, calls };
};

describe('copying the family data to a new database', () => {
  it('copies every table, keeps accounts, and continues notification ids', async () => {
    const old = await pglite();
    const fresh = await pglite();
    await ensureSchema(old.db);
    await ensureSchema(fresh.db);

    await old.pg.exec(`
      INSERT INTO users (username, name, role, password_hash) VALUES ('Kosal', 'Dad', 'Admin', 'old-hash'), ('Chanthy', 'Mom', 'Admin', 'hash-2');
      INSERT INTO caregivers (id, name, role, photourl) VALUES ('c1', 'Kosal (Dad)', 'Parent', 'data:image/jpeg;base64,QUJD'), ('c9', 'Grandma', 'Grandparent', '');
      INSERT INTO trips (id, title, todos) VALUES ('t1', 'Kep', '[{"id":"x","text":"pack","done":false}]');
      INSERT INTO health_records (id, title, medications) VALUES ('h1', 'BCG', '[{"name":"x"}]');
      INSERT INTO passkey_credentials (id, username, public_key) VALUES ('pk1', 'Chanthy', 'key');
      INSERT INTO notifications (kind, params, url) VALUES ('test', '{}', '/'), ('test', '{"a":1}', '/alerts');
      INSERT INTO notification_reads (username, notification_id) VALUES ('Kosal', 2);
      INSERT INTO statements (id, bank, period_start, period_end, money_out, imported) VALUES ('st1', 'Test Bank', '2026-09-01', '2026-09-30', 120.5, 3);
    `);
    for (let i = 0; i < 450; i++) await old.pg.query(`INSERT INTO expenses (id, title, amount, date) VALUES ($1, 'Coffee', 3.5, '2026-09-01')`, [`e${i}`]);

    // The new database was started first: it seeded its own account and starter members.
    await fresh.pg.exec(`
      INSERT INTO users (username, name, role, password_hash) VALUES ('Kosal', 'Dad', 'Admin', 'new-hash');
      INSERT INTO caregivers (id, name, role) VALUES ('c1', 'Dad', 'Parent'), ('c2', 'Mom', 'Parent');
    `);

    const { step, calls } = await copyAll(old.db, fresh.db);
    expect(step.done).toBe(true);
    expect(calls).toBeGreaterThan(3); // chunked, not one giant request

    const q = async (sql: string) => (await fresh.pg.query(sql)).rows as any[];
    expect((await q(`SELECT username, password_hash FROM users ORDER BY username`)).map((r) => `${r.username}:${r.password_hash}`)).toEqual([
      'Chanthy:hash-2',
      'Kosal:old-hash',
    ]);
    expect((await q(`SELECT id FROM caregivers ORDER BY id`)).map((r) => r.id)).toEqual(['c1', 'c9']);
    expect((await q(`SELECT photourl FROM caregivers WHERE id = 'c1'`))[0].photourl).toBe('data:image/jpeg;base64,QUJD');
    expect((await q(`SELECT count(*)::int AS n FROM expenses`))[0].n).toBe(450);
    expect((await q(`SELECT todos FROM trips`))[0].todos).toEqual([{ id: 'x', text: 'pack', done: false }]);
    expect((await q(`SELECT medications FROM health_records`))[0].medications).toEqual([{ name: 'x' }]);
    expect((await q(`SELECT username FROM passkey_credentials`))[0].username).toBe('Chanthy');
    expect((await q(`SELECT count(*)::int AS n FROM notification_reads`))[0].n).toBe(1);
    expect((await q(`SELECT bank, imported FROM statements`))[0]).toMatchObject({ bank: 'Test Bank', imported: 3 });
    const [{ id }] = await q(`INSERT INTO notifications (kind, url) VALUES ('test', '/') RETURNING id`);
    expect(Number(id)).toBe(3);
  });

  it('can be run again without duplicating anything', async () => {
    const old = await pglite();
    const fresh = await pglite();
    await ensureSchema(old.db);
    await old.pg.exec(`INSERT INTO expenses (id, title, amount) VALUES ('e1', 'Rice', 20), ('e2', 'Milk', 4)`);
    await copyAll(old.db, fresh.db);
    await copyAll(old.db, fresh.db);
    expect((await fresh.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM expenses`)).rows[0].n).toBe(2);
  });
});
