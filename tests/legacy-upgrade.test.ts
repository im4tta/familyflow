import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Db, setDb } from '../api/_lib/db';
import handler from '../api/index';
import { type Captured, mkReq, mkRes } from './helpers';

/**
 * Upgrading the live database. This recreates the tables the previous app version created (older, narrower shapes,
 * including base64 photos and per-user loan settings), then boots the new API on top and checks nothing is lost.
 */
const LEGACY = `
CREATE TABLE milestones (id TEXT PRIMARY KEY, title TEXT, category TEXT, ageMonth NUMERIC, completed BOOLEAN, dateCompleted TEXT, notes TEXT, photoUrl TEXT);
CREATE TABLE health_records (id TEXT PRIMARY KEY, type TEXT, title TEXT, date TEXT, notes TEXT, nextDueDate TEXT, status TEXT, doctorName TEXT);
CREATE TABLE expenses (id TEXT PRIMARY KEY, title TEXT, amount NUMERIC, category TEXT, date TEXT, isSubscription BOOLEAN, frequency TEXT, renewalDate TEXT);
CREATE TABLE trips (id TEXT PRIMARY KEY, title TEXT, location TEXT, startDate TEXT, endDate TEXT, status TEXT, todos JSONB);
CREATE TABLE caregivers (id TEXT PRIMARY KEY, name TEXT, role TEXT, phone TEXT, email TEXT, accessLevel TEXT, lastActive TEXT, photoUrl TEXT);
CREATE TABLE growth_records (id TEXT PRIMARY KEY, date TEXT, ageMonths NUMERIC, heightCm NUMERIC, weightKg NUMERIC);
CREATE TABLE app_settings (user_id TEXT PRIMARY KEY, font TEXT, density TEXT, accentColor TEXT, glassIntensity TEXT);
CREATE TABLE user_profiles (user_id TEXT PRIMARY KEY, avatar TEXT, updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE passkeys (credentialId TEXT PRIMARY KEY, userHandle TEXT, username TEXT, name TEXT, counter NUMERIC, created TEXT);

INSERT INTO caregivers VALUES ('c1','Kosal (Dad)','Parent','555','a@b.c','Full','now','https://api.dicebear.com/7.x/avataaars/svg?seed=Kosal'),
                              ('c3','Vichea (Son)','Child','','','ViewOnly','today','data:image/jpeg;base64,QUJD');
INSERT INTO milestones VALUES ('m1','Smile','Social',2,true,'2024-05-23','Aww','data:image/jpeg;base64,QUJD');
INSERT INTO health_records VALUES ('h1','Vaccine','BCG','2023-05-14','', NULL,'Completed','Dr Sok');
INSERT INTO expenses VALUES ('e1','Diapers',12.5,'Food','2026-09-01',false,NULL,NULL),
                            ('e2','សាំង ម៉ូតូ',5,'Gas','2026-08-02',false,NULL,NULL),
                            ('e3','ហ្គាស refill',20,'Gas','2026-08-01',false,NULL,NULL);
INSERT INTO growth_records VALUES ('g1','2026-01-01',22,85,12);
INSERT INTO app_settings VALUES ('Kosal','sans','comfortable','rust','high'), ('Chanthy','sans','comfortable','moss','high');
`;

describe('upgrading an existing production database', () => {
  let db: Db;
  let pg: PGlite;
  let cookie = '';

  const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
    const { res, out } = mkRes();
    await handler(mkReq(o), res);
    return out;
  };

  beforeAll(async () => {
    process.env.SESSION_SECRET = 'y'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    pg = new PGlite();
    await pg.exec(LEGACY);
    // The previous version kept loan progress per user; Kosal has the most complete record.
    await pg.exec(`ALTER TABLE app_settings ADD COLUMN monthlyBudget NUMERIC, ADD COLUMN loan_stage NUMERIC, ADD COLUMN loan_fees TEXT, ADD COLUMN loan_paid_payments TEXT;
      UPDATE app_settings SET monthlyBudget = 800, loan_stage = 2, loan_paid_payments = '[1,2,3]' WHERE user_id = 'Kosal';
      UPDATE app_settings SET monthlyBudget = 100, loan_paid_payments = '[1]' WHERE user_id = 'Chanthy';`);
    // Riel payments from the version before exact riel: one typed in, one from the bank (paid by riel QR).
    await pg.exec(`ALTER TABLE expenses ADD COLUMN currency TEXT DEFAULT 'USD', ADD COLUMN details TEXT;
      INSERT INTO expenses (id, title, amount, category, date, isSubscription, currency) VALUES ('k1','Market',21.28,'Food','2026-07-01',false,'KHR');
      INSERT INTO expenses (id, title, amount, category, date, isSubscription, currency, details) VALUES ('k2','Lun Savat',49.45,'Gas','2026-07-02',false,'USD',
        'PURCHASE AT Lun Savat ON Jul 02, 2026 ORIGINAL AMOUNT 200,000.00 KHR REF# 100FT1');`);
    db = {
      query: async (t, p = []) => (await pg.query(t, p as any[])).rows as any[],
      batch: async (st) =>
        pg.transaction(async (tx) => Promise.all(st.map(async (s) => (await tx.query(s.text, (s.params ?? []) as any[])).rows as any[]))) as any,
    };
    setDb(db);
    const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } });
    cookie = String(r.headers['set-cookie']).split(';')[0];
  });

  it('adds the new columns and tables without touching existing rows', async () => {
    const r = await call({ url: '/api/bootstrap', cookie });
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d.health[0]).toMatchObject({ id: 'h1', title: 'BCG', status: 'Completed', doctorName: 'Dr Sok', medications: [] });
    expect(d.expenses[0]).toMatchObject({ id: 'e1', amount: 12.5, currency: 'USD' });
    // Riel payments keep the exact riel: as typed (at 4,000 to the dollar), or as the bank says, with the bank's dollars.
    expect(d.expenses.find((e: any) => e.id === 'k1')).toMatchObject({ amount: 21.28, currency: 'KHR', riel: 85_120 });
    expect(d.expenses.find((e: any) => e.id === 'k2')).toMatchObject({ amount: 49.45, currency: 'KHR', riel: 200_000 });
    // Gasoline saved as Gas before Fuel existed moves to Fuel; cooking gas stays.
    expect(d.expenses.find((e: any) => e.id === 'e2').category).toBe('Fuel');
    expect(d.expenses.find((e: any) => e.id === 'e3').category).toBe('Gas');
    expect(d.growth[0]).toMatchObject({ id: 'g1', heightCm: 85, headCircumferenceCm: 0 });
    expect(d.milestones[0]).toMatchObject({ id: 'm1', title: 'Smile' });
  });

  it('does not re-seed starter members into a database that already has family members', async () => {
    const r = await call({ url: '/api/bootstrap', cookie });
    expect(r.body.data.caregivers.map((c: any) => c.id).sort()).toEqual(['c1', 'c3']);
  });

  it('clears generated placeholder avatars and turns embedded photos into cached URLs', async () => {
    const c = (await call({ url: '/api/bootstrap', cookie })).body.data.caregivers;
    expect(c.find((x: any) => x.id === 'c1').photoUrl).toBeUndefined();
    expect(c.find((x: any) => x.id === 'c3').photoUrl).toMatch(/^\/api\/photo\/caregivers\/c3\?v=/);
    const photo = await call({ url: c.find((x: any) => x.id === 'c3').photoUrl, cookie });
    expect(Buffer.from(photo.body).toString()).toBe('ABC');
  });

  it('promotes the most complete loan/budget state to the whole family', async () => {
    const s = (await call({ url: '/api/bootstrap', cookie })).body.settings;
    // The old default look (rust) moves to the new default (lavender) once; a colour someone picked stays.
    expect(s).toMatchObject({ monthlyBudget: 800, loanStage: 2, loanPaidPayments: '[1,2,3]', accentColor: 'lavender' });
    const rows = (await pg.query(`SELECT user_id, accentcolor FROM app_settings WHERE user_id = 'Chanthy'`)).rows as any[];
    expect(rows[0].accentcolor).toBe('moss');
  });

  it('leaves the old insecure passkeys table alone (it cannot be verified, but it is not ours to drop)', async () => {
    const rows = (await pg.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'passkeys'`)).rows as any[];
    expect(rows[0].n).toBe(1);
  });

  it('moves the old default style to Liquid Glass once, and leaves a style someone chose alone', async () => {
    const { ensureSchema } = await import('../api/_lib/schema');
    const styles = async () =>
      Object.fromEntries(((await pg.query(`SELECT user_id, appstyle FROM app_settings`)).rows as any[]).map((r) => [r.user_id, r.appstyle]));
    // as left by the version before: one person on the old default, one on Minimal
    await pg.exec(`UPDATE app_settings SET appstyle = 'glass' WHERE user_id = 'Kosal'; UPDATE app_settings SET appstyle = 'minimal' WHERE user_id = 'Chanthy';
      UPDATE schema_meta SET value = '24' WHERE key = 'schema_version'`);
    await ensureSchema({ ...db });
    expect(await styles()).toMatchObject({ Kosal: 'liquid', Chanthy: 'minimal' });
    // Settings can put the old look back; running the migrations again does not undo that
    await pg.exec(`UPDATE app_settings SET appstyle = 'glass' WHERE user_id = 'Kosal'`);
    await ensureSchema({ ...db });
    expect(await styles()).toMatchObject({ Kosal: 'glass', Chanthy: 'minimal' });
  });

  it('can run the migrations again safely', async () => {
    const { ensureSchema } = await import('../api/_lib/schema');
    const fresh: Db = { ...db };
    await expect(ensureSchema(fresh)).resolves.toBeUndefined();
  });
});
