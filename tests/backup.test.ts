import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_TABLES, buildBackup, runMonthlyBackup, TELEGRAM_LIMIT } from '../api/_lib/backup';
import { DATA_TABLES, NOT_COPIED } from '../api/_lib/dataTables';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { restoreBackup } from '../api/_lib/restore';
import { buildArchive, readArchive } from '../shared/backupFormat';
import { call, connectChat, fake, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const MOM_CHAT = 222;
const text = new TextDecoder();
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6, 7, 8]);
const dataUrl = (bytes: Uint8Array, mime: string) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };

describe('which tables a backup and a copy to a new database carry', () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
  });

  it('knows every table in the schema: each one is either carried or named with the reason it is not', async () => {
    const db = await memoryDb();
    setDb(db);
    const { ensureSchema } = await import('../api/_lib/schema');
    await ensureSchema(db);
    const tables = (await db.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`)).map(
      (r) => r.table_name,
    );
    const known = new Set([...DATA_TABLES.map((t) => t.name), ...Object.keys(NOT_COPIED)]);
    // A new table fails this test until it is added to DATA_TABLES (dataTables.ts) or explained in NOT_COPIED.
    expect(tables.filter((t) => !known.has(t))).toEqual([]);
    // And the list does not name a table that is gone.
    expect([...known].filter((t) => !tables.includes(t))).toEqual([]);
  });

  it('lists a table after the ones it points at, so a copy or a restore can insert in this order', async () => {
    const names = DATA_TABLES.map((t) => t.name);
    const listedAfter = (table: string, before: string) => expect(names.indexOf(table), `${table} after ${before}`).toBeGreaterThan(names.indexOf(before));
    listedAfter('loan_payments', 'loans');
    listedAfter('chore_runs', 'chores');
    listedAfter('household_shares', 'household_locations');
    listedAfter('savings_entries', 'savings_goals');
    listedAfter('policy_payments', 'policies');
    // The newer tables the first version of the list missed.
    for (const t of ['family_records', 'loans', 'loan_payments', 'family_dates', 'trip_plans']) expect(names).toContain(t);
  });

  it('keeps secrets and per-device rows out of a backup, and the people in without their passwords', () => {
    const names = BACKUP_TABLES.map((t) => t.name);
    for (const t of ['passkey_credentials', 'push_subscriptions', 'telegram_chats', 'notification_reads']) expect(names).not.toContain(t);
    expect(names).toContain('users');
    expect(names).toContain('family_records');
  });
});

describe('the backup file', () => {
  it('lays a backup out as plain JSON and the original files, and reads it back exactly', () => {
    const khmer = 'ឯកសារ ផ្ទះ.png';
    const zip = buildArchive({
      date: '2026-10-24',
      tables: { chores: [{ id: 'bin', title: 'ប្រមូលសំរាម' }], expenses: [] },
      files: [{ id: 'att-1', name: khmer, mime: 'image/png', bytes: png }],
    });
    const back = readArchive(zip);
    expect(back.manifest).toMatchObject({ version: 1, date: '2026-10-24', tables: { chores: 1, expenses: 0 }, omittedFiles: 0 });
    expect(back.tables.chores).toEqual([{ id: 'bin', title: 'ប្រមូលសំរាម' }]);
    expect(back.files).toHaveLength(1);
    expect(back.files[0]).toMatchObject({ id: 'att-1', name: khmer, mime: 'image/png' });
    expect([...back.files[0].bytes]).toEqual([...png]);
  });

  it('says in its README what is inside, what is left out and how to restore, and counts files left out', () => {
    const zip = buildArchive({ date: '2026-10-24', tables: { chores: [] }, files: [], omittedFiles: 4 });
    const readme = text.decode(Object.entries((require('fflate') as any).unzipSync(zip)).find(([name]) => name.endsWith('README.txt'))?.[1] as Uint8Array);
    expect(readme).toContain('FamilyFlow backup, 2026-10-24');
    expect(readme).toContain('4 attached file(s) are NOT in this copy');
    expect(readme).toContain('scripts/restore-backup.ts');
    expect(readme).toContain('passwords');
  });

  it('refuses a file that is not a backup, with a plain message', () => {
    expect(() => readArchive(new Uint8Array([1, 2, 3]))).toThrow('This is not a ZIP file');
    expect(() => readArchive(buildArchive({ date: '2026-01-01', tables: {}, files: [] }).slice(0, 30))).toThrow();
  });

  it('puts a file name that is not safe for a computer into a name that is', () => {
    const zip = buildArchive({
      date: '2026-10-24',
      tables: {},
      files: [{ id: 'a/../b', name: '../../etc/passwd:*?.pdf', mime: 'application/pdf', bytes: png }],
    });
    const { manifest } = readArchive(zip);
    expect(manifest.files[0].path).not.toMatch(/\.\.|[:*?]/);
    expect(manifest.files[0].path.startsWith('files/')).toBe(true);
  });
});

describe('backing up and restoring a family', () => {
  let uninstall = () => {};
  let dad = '';
  let mom = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
    await connectChat(dad, DAD_CHAT);
    await connectChat(mom, MOM_CHAT);
    await setLanguage(dad, 'en');
    out.length = 0;
  });

  /** A family with a bit of everything, including a photo attached to a record and a profile photo inside a row. */
  const seed = async () => {
    const db = getDb();
    await call({
      method: 'PUT',
      url: '/api/household/locations/home',
      cookie: dad,
      body: {
        id: 'home',
        label: 'Home',
        primary: true,
        km: { ...blank, houseNo: '12' },
        en: { ...blank, houseNo: '12' },
        lat: 11.5564,
        lng: 104.9282,
        wifiName: 'Home5G',
        wifiPassword: 'secret-pass',
      },
    });
    await call({
      method: 'PUT',
      url: '/api/chores/bin',
      cookie: dad,
      body: {
        id: 'bin',
        title: 'ប្រមូលសំរាម',
        kind: 'chore',
        recurrence: { type: 'daily' },
        time: '07:00',
        startDate: '2026-10-01',
        assignees: [],
        rotate: false,
        remindBefore: 0,
        active: true,
      },
    });
    await db.query(
      `INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ('att-1', 'policy', 'p1', 'card.png', 'image/png', $1, $2)`,
      [png.length, dataUrl(png, 'image/png')],
    );
    await db.query(`INSERT INTO family_records (id, collection, child_id, data) VALUES ('doc-1', 'document', NULL, $1::jsonb)`, [
      JSON.stringify({ title: 'Passport', expiry: '2027-02-01' }),
    ]);
    await db.query(`INSERT INTO loans (id, kind, name, currency, principal, start_date) VALUES ('car', 'car', 'Car loan', 'USD', 9000, '2026-01-01')`);
    await db.query(`INSERT INTO loan_payments (id, loan_id, installment_no, due_date, principal, interest) VALUES ('car-1', 'car', 1, '2026-02-01', 250, 40)`);
    await db.query(`INSERT INTO family_dates (id, kind, title, date) VALUES ('d1', 'wedding', 'Anniversary', '2015-11-02')`);
    await db.query(`INSERT INTO push_subscriptions (endpoint, username, p256dh, auth) VALUES ('https://push.example/x', 'Kosal', 'k', 'secret-auth')`);
  };

  const snapshot = async () => {
    const out: Record<string, unknown[]> = {};
    for (const t of BACKUP_TABLES.filter((x) => x.name !== 'users'))
      out[t.name] = await getDb().query(`SELECT to_jsonb(t) AS row FROM (SELECT * FROM ${t.name} ORDER BY ${t.order}) t`);
    return out;
  };

  it('holds every table of the family, the people without passwords, and the attached files as files', async () => {
    await seed();
    const result = await buildBackup(getDb(), new Date('2026-10-24T03:00:00Z'));
    expect(result.fileName).toBe('familyflow-backup-2026-10-24.zip');
    const { tables, files, manifest } = readArchive(result.bytes);
    expect(Object.keys(tables).sort()).toEqual(BACKUP_TABLES.map((t) => t.name).sort());
    expect(manifest.tables.chores).toBe(1);
    expect(manifest.tables.loan_payments).toBe(1);
    expect((tables.family_records as { id: string }[]).map((r) => r.id)).toEqual(['doc-1']);
    // People are listed, passwords are not in the file anywhere.
    expect((tables.users as { username: string }[]).map((u) => u.username).sort()).toEqual(['Chanthy', 'Kosal']);
    expect(JSON.stringify(tables)).not.toMatch(/password_hash|scrypt/);
    // Per-device rows and sign-in keys are left out.
    expect(tables.push_subscriptions).toBeUndefined();
    expect(JSON.stringify(tables)).not.toContain('secret-auth');
    // The attachment row has no bytes in it; the bytes are a file.
    expect((tables.attachments as { data?: string }[])[0].data).toBeUndefined();
    expect(files).toHaveLength(1);
    expect([...files[0].bytes]).toEqual([...png]);
  });

  it('restores into an emptied database exactly as it was, files included', async () => {
    await seed();
    const before = await snapshot();
    const { bytes } = await buildBackup(getDb());
    // Lose everything the family entered.
    await getDb().query(`TRUNCATE ${DATA_TABLES.map((t) => t.name).join(', ')}`);
    expect((await getDb().query(`SELECT 1 FROM chores`)).length).toBe(0);

    const result = await restoreBackup(getDb(), bytes);
    expect(result.files).toBe(1);
    expect(result.missingFiles).toBe(0);
    expect(await snapshot()).toEqual(before);
    // The restored file is the original file, served the way the app serves it.
    const [att] = await getDb().query(`SELECT data FROM attachments WHERE id = 'att-1'`);
    expect(att.data).toBe(dataUrl(png, 'image/png'));
    // The accounts that were there stay, and the chores page works on the restored data.
    expect((await call({ url: '/api/chores', cookie: dad })).body.chores[0].title).toBe('ប្រមូលសំរាម');
  });

  it('adds a person who is in the backup but not in the database, without a password anyone could use', async () => {
    await getDb().query(`INSERT INTO users (username, name, role, password_hash) VALUES ('child-abc', 'Vichea', 'Child', 'x')`);
    const { bytes } = await buildBackup(getDb());
    await getDb().query(`DELETE FROM users WHERE username = 'child-abc'`);
    const result = await restoreBackup(getDb(), bytes);
    expect(result.peopleAdded).toBe(1);
    const [row] = await getDb().query(`SELECT name, role, password_hash FROM users WHERE username = 'child-abc'`);
    expect(row).toMatchObject({ name: 'Vichea', role: 'Child' });
    expect(row.password_hash).not.toBe('x');
    // Nobody can sign in with a made-up password through the form.
    expect((await call({ method: 'POST', url: '/api/auth/login', body: { username: 'child-abc', password: 'password' } })).status).not.toBe(200);
  });

  it('leaves the files out, and says so, when the whole thing is too big for Telegram; a restore skips the rows whose file is missing', async () => {
    await seed();
    const full = await buildBackup(getDb());
    const light = await buildBackup(getDb(), new Date(), full.bytes.length - 1);
    expect(light.files).toBe(0);
    expect(light.omittedFiles).toBe(1);
    expect(readArchive(light.bytes).manifest.omittedFiles).toBe(1);
    expect(light.bytes.length).toBeLessThan(full.bytes.length);

    const restored = await restoreBackup(getDb(), light.bytes);
    expect(restored.missingFiles).toBe(1);
    expect((await getDb().query(`SELECT 1 FROM attachments`)).length).toBe(0);
    expect((await getDb().query(`SELECT 1 FROM chores`)).length).toBe(1);
  });

  describe('for an admin only', () => {
    it('is refused to a parent who is not an admin, and to anyone signed out', async () => {
      for (const [method, url] of [
        ['GET', '/api/backup'],
        ['POST', '/api/backup/telegram'],
        ['GET', '/api/export'],
        ['GET', '/api/export/table/chores'],
      ]) {
        expect((await call({ method, url, cookie: mom })).status, `${method} ${url} as a parent`).toBe(403);
        expect((await call({ method, url })).status, `${method} ${url} signed out`).toBe(401);
      }
    });

    it('gives the browser what it needs to build the same file: a manifest, then each table a piece at a time', async () => {
      await seed();
      const manifest = await call({ url: '/api/export', cookie: dad });
      expect(manifest.status).toBe(200);
      const byName = Object.fromEntries(manifest.body.tables.map((t: { name: string; rows: number; chunk: number }) => [t.name, t]));
      expect(byName.chores.rows).toBe(1);
      expect(byName.loans.rows).toBe(1);
      expect(byName.users.rows).toBe(2);
      expect(Object.keys(byName).sort()).toEqual(BACKUP_TABLES.map((t) => t.name).sort());
      expect(manifest.body.files).toEqual([{ id: 'att-1', name: 'card.png', mime: 'image/png', size: png.length }]);

      const chunk = await call({ url: '/api/export/table/users?offset=0', cookie: dad });
      expect(chunk.body.rows.map((r: { username: string }) => r.username).sort()).toEqual(['Chanthy', 'Kosal']);
      expect(JSON.stringify(chunk.body)).not.toContain('password_hash');
      expect((await call({ url: '/api/export/table/users?offset=5', cookie: dad })).body.rows).toEqual([]);
      expect((await call({ url: '/api/export/table/passkey_credentials', cookie: dad })).status).toBe(404);
      expect((await call({ url: '/api/export/table/users;drop', cookie: dad })).status).toBe(404);
    });

    it('sends a backup to the admin’s own Telegram on request, and says when the last one went', async () => {
      await seed();
      expect((await call({ url: '/api/backup', cookie: dad })).body).toMatchObject({ last: null, telegram: true, chats: 1 });
      const r = await call({ method: 'POST', url: '/api/backup/telegram', cookie: dad });
      expect(r.status).toBe(200);
      const sent = out.filter((o) => o.method === 'sendDocument');
      expect(sent).toHaveLength(1);
      expect(sent[0].chatId).toBe(DAD_CHAT);
      expect(sent[0].fileName).toMatch(/^familyflow-backup-\d{4}-\d{2}-\d{2}\.zip$/);
      expect(sent[0].caption).toContain('Family data backup');
      expect(readArchive(sent[0].doc as Uint8Array).manifest.tables.chores).toBe(1);
      const status = (await call({ url: '/api/backup', cookie: dad })).body;
      expect(status.last).toMatchObject({ ok: true, sentTo: 1, files: 1 });
    });

    it('answers in Khmer to a Khmer-speaking admin', async () => {
      await setLanguage(dad, 'km');
      await call({ method: 'POST', url: '/api/backup/telegram', cookie: dad });
      expect(out.find((o) => o.method === 'sendDocument')?.caption).toContain('ការបម្រុងទុក');
    });

    it('says what is missing when Telegram is not connected or the send fails', async () => {
      await call({ method: 'DELETE', url: `/api/telegram/chats/${DAD_CHAT}`, cookie: dad });
      expect((await call({ method: 'POST', url: '/api/backup/telegram', cookie: dad })).body.code).toBe('no_chat');
      await connectChat(dad, DAD_CHAT);
      fake.failDocument = true;
      const failed = await call({ method: 'POST', url: '/api/backup/telegram', cookie: dad });
      expect(failed.status).toBe(502);
      expect((await call({ url: '/api/backup', cookie: dad })).body.last).toMatchObject({ ok: false, sentTo: 0 });
    });
  });

  describe('every month', () => {
    const first = new Date('2026-11-01T01:00:00Z');

    it('goes to each admin’s chat once, never to a parent who is not an admin, and again the next month', async () => {
      await seed();
      expect(await runMonthlyBackup(getDb(), first)).toBe(1);
      expect(out.filter((o) => o.method === 'sendDocument').map((o) => o.chatId)).toEqual([DAD_CHAT]);
      // The daily job runs every day: the rest of the month sends nothing more.
      out.length = 0;
      expect(await runMonthlyBackup(getDb(), new Date('2026-11-02T01:00:00Z'))).toBe(0);
      expect(await runMonthlyBackup(getDb(), new Date('2026-11-30T01:00:00Z'))).toBe(0);
      expect(out.filter((o) => o.method === 'sendDocument')).toHaveLength(0);
      expect(await runMonthlyBackup(getDb(), new Date('2026-12-01T01:00:00Z'))).toBe(1);
    });

    it('is part of the daily job, and a chat can turn it off in /notify (only an admin is offered the switch)', async () => {
      await seed();
      const job = await runReminders(getDb(), first);
      expect(job.backups).toBe(1);
      // The first of the month also sends the family report as a PDF (see monthlyPdfApi.test.ts); the backup is the one ZIP.
      expect(out.filter((o) => o.method === 'sendDocument' && /\.zip$/.test(String(o.fileName)))).toHaveLength(1);

      // The switch is offered to the admin and not to the other parent.
      await setLanguage(dad, 'en');
      await setLanguage(mom, 'en');
      out.length = 0;
      await say(DAD_CHAT, '/notify');
      expect(
        out
          .at(-1)
          ?.buttons?.flat()
          .map((b) => b.text)
          .join('|'),
      ).toContain('Monthly data backup file');
      out.length = 0;
      await say(MOM_CHAT, '/notify');
      expect(
        out
          .at(-1)
          ?.buttons?.flat()
          .map((b) => b.text)
          .join('|'),
      ).not.toContain('backup');

      // Turned off: the next month's does not arrive.
      await tap('n:backup', DAD_CHAT);
      out.length = 0;
      expect(await runMonthlyBackup(getDb(), new Date('2026-12-01T01:00:00Z'))).toBe(0);
    });

    it('tries again the next day when the send failed, instead of counting the month as done', async () => {
      await seed();
      fake.failDocument = true;
      expect(await runMonthlyBackup(getDb(), first)).toBe(0);
      fake.failDocument = false;
      expect(await runMonthlyBackup(getDb(), new Date('2026-11-02T01:00:00Z'))).toBe(1);
    });
  });

  it('sizes the Telegram limit under what Telegram accepts', () => {
    expect(TELEGRAM_LIMIT).toBeLessThan(50 * 1024 * 1024);
  });
});
