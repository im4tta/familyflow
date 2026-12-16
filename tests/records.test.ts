import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { attentionLines, loadAttention } from '../api/_lib/familyAttention';
import { runReminders } from '../api/_lib/reminders';
import { addDays, phnomPenhDate, toISODate } from '../shared/dates';
import { call, connectChat, initDataFor, installFakeTelegram, last, login, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const CHILD_CHAT = 333;
const GUEST_CHAT = 444;

describe('family records (education, activities, documents) and children', () => {
  let dad = '';
  let uninstall = () => {};

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());
  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD_CHAT);
    for (const [id, name] of [
      ['son', 'Vichea (Son)'],
      ['daughter', 'Mia (Daughter)'],
    ])
      await getDb().query(`INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ($1,$2,'Child','','','Full','')`, [id, name]);
  });

  const put = (collection: string, body: { id: string } & Record<string, unknown>, cookie = dad) =>
    call({ method: 'PUT', url: `/api/records/${collection}/${body.id}`, cookie, body });
  const list = (c: string, child?: string, cookie = dad) => call({ url: `/api/records?c=${c}${child ? `&child=${child}` : ''}`, cookie });
  const subject = (id: string, childId = 'son', over = {}) => ({ id, childId, name: 'Mathematics', ...over });

  it('saves, lists, changes and deletes a record', async () => {
    expect((await put('subject', subject('math'))).status).toBe(200);
    expect((await list('subject')).body.subject).toMatchObject([{ id: 'math', name: 'Mathematics', childId: 'son' }]);
    await put('subject', subject('math', 'son', { name: 'Maths', teacher: 'Ms Sok' }));
    expect((await list('subject')).body.subject).toMatchObject([{ name: 'Maths', teacher: 'Ms Sok' }]);
    expect((await call({ method: 'DELETE', url: '/api/records/subject/math', cookie: dad })).body.ok).toBe(true);
    expect((await list('subject')).body.subject).toEqual([]);
  });

  it('keeps each child’s records apart, and asks for several kinds at once', async () => {
    await put('subject', subject('s1', 'son'));
    await put('subject', subject('s2', 'daughter', { name: 'Art' }));
    await put('attendance', { id: 'a1', childId: 'daughter', date: '2026-10-05', status: 'present' });
    const son = await list('subject,attendance', 'son');
    expect(son.body.subject.map((r: { id: string }) => r.id)).toEqual(['s1']);
    expect(son.body.attendance).toEqual([]);
    const girl = await list('subject,attendance', 'daughter');
    expect(girl.body.subject.map((r: { id: string }) => r.id)).toEqual(['s2']);
    expect(girl.body.attendance).toHaveLength(1);
  });

  it('refuses a child who is not in the family, impossible dates, a score above the maximum and an unknown kind', async () => {
    expect((await put('subject', subject('x', 'nobody'))).status).toBe(400);
    expect((await put('attendance', { id: 'a', childId: 'son', date: '2026-02-30', status: 'present' })).status).toBe(400);
    expect((await put('attendance', { id: 'a', childId: 'son', date: '2026-10-05', status: 'sleeping' })).status).toBe(400);
    const grade = { id: 'g', childId: 'son', subjectId: 's', academicYear: '2026', term: 'T1', title: 'Quiz', date: '2026-10-01', score: 12, maxScore: 10 };
    expect((await put('assessment', grade)).status).toBe(400);
    expect((await put('assessment', { ...grade, score: 9 })).status).toBe(200);
    expect((await put('nonsense', { id: 'z' })).status).toBe(404);
    expect((await call({ url: '/api/records?c=nonsense', cookie: dad })).status).toBe(404);
    expect((await call({ url: '/api/records', cookie: dad })).status).toBe(400);
    expect((await put('subject', subject('math'), '')).status).toBe(401);
  });

  it('does not let an id of one kind be taken over by another', async () => {
    await put('subject', subject('same'));
    expect((await put('attendance', { id: 'same', childId: 'son', date: '2026-10-05', status: 'present' })).status).toBe(409);
  });

  it('keeps one attendance mark per child and day: marking a day again replaces the mark', async () => {
    await put('attendance', { id: 'a1', childId: 'son', date: '2026-10-05', status: 'present' });
    await put('attendance', { id: 'a2', childId: 'son', date: '2026-10-05', status: 'late', reason: 'Rain' });
    await put('attendance', { id: 'a3', childId: 'daughter', date: '2026-10-05', status: 'absent' });
    const all = (await list('attendance')).body.attendance as { id: string; status: string }[];
    expect(all.map((r) => [r.id, r.status]).sort()).toEqual([
      ['a2', 'late'],
      ['a3', 'absent'],
    ]);
  });

  it('keeps files with an assignment, only from the server, and removes them with it', async () => {
    const assignment = {
      id: 'hw',
      childId: 'son',
      title: 'Reading',
      dueDate: '2026-10-20',
      status: 'not_started',
      priority: 'normal',
      fileIds: ['att-stolen'],
    };
    const saved = await put('assignment', assignment);
    expect(saved.body.record.fileIds).toEqual([]); // whatever the request claims is ignored
    const png = `data:image/png;base64,${Buffer.from('png').toString('base64')}`;
    const file = await call({ method: 'POST', url: '/api/records/assignment/hw/files', cookie: dad, body: { name: 'page.png', dataUrl: png } });
    expect(file.status).toBe(200);
    const id = file.body.file.id as string;
    expect((await call({ url: `/api/attachment/${id}`, cookie: dad })).status).toBe(200);
    expect((await call({ url: '/api/records/assignment/hw/files', cookie: dad })).body.files).toMatchObject([{ id, name: 'page.png' }]);
    // an edit keeps the files
    expect((await put('assignment', { ...assignment, title: 'Reading 2', fileIds: [] })).body.record.fileIds).toEqual([id]);
    expect(
      (
        await call({
          method: 'POST',
          url: '/api/records/assignment/hw/files',
          cookie: dad,
          body: { name: 'x.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' },
        })
      ).status,
    ).toBe(400);
    await call({ method: 'DELETE', url: '/api/records/assignment/hw', cookie: dad });
    expect(await getDb().query(`SELECT 1 FROM attachments WHERE id = $1`, [id])).toHaveLength(0);
    // a kind that keeps no files refuses them
    await put('subject', subject('m'));
    expect((await call({ method: 'POST', url: '/api/records/subject/m/files', cookie: dad, body: { name: 'a.png', dataUrl: png } })).status).toBe(400);
  });

  it('reminds the parents once about homework and school events, and not about finished work', async () => {
    const work = (id: string, status: string, dueDate = '2026-10-21') => ({ id, childId: 'son', title: id, dueDate, status, priority: 'normal' });
    await put('assignment', work('Reading', 'not_started'));
    await put('assignment', work('Maths sheet', 'completed'));
    await put('assignment', work('Spelling', 'in_progress', '2026-10-19'));
    await put('schoolEvent', { id: 'exam', childId: 'daughter', kind: 'exam', title: 'Art exam', date: '2026-10-27', remindDays: [7, 1] });
    const now = new Date('2026-10-20T03:00:00Z'); // 10:00 on 20 October in Phnom Penh
    const school = (keys: string[]) => keys.filter((k) => k.startsWith('hw:') || k.startsWith('sev:')).sort();

    expect(school((await runReminders(getDb(), now)).keys)).toEqual(['hw:Reading:2026-10-21:d1', 'hw:Spelling:2026-10-19:late1', 'sev:exam:2026-10-27:r7']);
    const inbox = await getDb().query(`SELECT kind, params FROM notifications WHERE dedupe_key LIKE 'hw:%' OR dedupe_key LIKE 'sev:%' ORDER BY dedupe_key`);
    expect(inbox.map((n) => [n.kind, n.params.name, n.params.title])).toEqual([
      ['homeworkDue', 'Vichea', 'Reading'],
      ['homeworkOverdue', 'Vichea', 'Spelling'],
      ['schoolEvent', 'Mia', 'Art exam'],
    ]);
    // running the job again the same day sends nothing new
    expect(school((await runReminders(getDb(), now)).keys)).toEqual([]);
    // the day before the exam gets its own reminder
    expect(school((await runReminders(getDb(), new Date('2026-10-26T03:00:00Z'))).keys)).toContain('sev:exam:2026-10-27:r1');
  });

  it('reminds the parents about a document that is running out and a goal that is coming due, once each', async () => {
    await put('document', { id: 'pass', title: 'Passport', category: 'identity', memberId: 'son', expiry: '2026-11-19' });
    await put('document', { id: 'old', title: 'Visa', category: 'travel', expiry: '2026-10-15' });
    await put('document', { id: 'none', title: 'Birth certificate', category: 'identity' });
    await put('goal', { id: 'trip', title: 'Italy trip', category: 'travel', childId: 'son', status: 'active', targetDate: '2026-11-19' });
    await put('goal', { id: 'done', title: 'Done goal', category: 'other', status: 'done', targetDate: '2026-10-21' });
    const now = new Date('2026-10-20T03:00:00Z');
    const keys = (all: string[]) => all.filter((k) => k.startsWith('doc:') || k.startsWith('goal:')).sort();

    expect(keys((await runReminders(getDb(), now)).keys)).toEqual(['doc:old:2026-10-15:expired', 'doc:pass:2026-11-19:r30', 'goal:trip:2026-11-19:r30']);
    const inbox = await getDb().query(`SELECT kind, params FROM notifications WHERE dedupe_key LIKE 'doc:%' OR dedupe_key LIKE 'goal:%' ORDER BY dedupe_key`);
    expect(inbox.map((n) => [n.kind, n.params.title, n.params.name ?? ''])).toEqual([
      ['documentExpired', 'Visa', ''],
      ['documentExpiring', 'Passport', 'Vichea'],
      ['goalDue', 'Italy trip', ''],
    ]);
    expect(keys((await runReminders(getDb(), now)).keys)).toEqual([]);
    // a goal about a child is filed under that child
    expect((await list('goal', 'son')).body.goal.map((g: { id: string }) => g.id)).toEqual(['trip']);
  });

  it('lists what needs attention for the parents, in the Telegram digest and /today', async () => {
    const day = toISODate(phnomPenhDate());
    await put('assignment', { id: 'hw', childId: 'son', title: 'Reading', dueDate: addDays(day, 1), status: 'not_started', priority: 'normal' });
    await put('assignment', { id: 'late', childId: 'daughter', title: 'Drawing', dueDate: addDays(day, -2), status: 'in_progress', priority: 'normal' });
    await put('document', { id: 'pass', title: 'Passport', category: 'identity', memberId: 'son', expiry: addDays(day, 2) });
    await put('goal', { id: 'trip', title: 'Italy trip', category: 'travel', status: 'active', targetDate: addDays(day, 3) });
    await put('schoolEvent', { id: 'far', childId: 'son', kind: 'exam', title: 'Far exam', date: addDays(day, 30), remindDays: [] });

    const items = await loadAttention(getDb(), day);
    expect(items.map((i) => i.title)).toEqual(['Drawing', 'Reading', 'Passport', 'Italy trip']);
    expect(attentionLines(items, 'en')).toEqual([
      expect.stringMatching(/^🎒 Mia: “Drawing” was due /),
      '🎒 Vichea: “Reading” is due Tomorrow',
      '📄 Vichea: Passport expires in 2 days',
      '🎯 Goal “Italy trip” is due in 3 days',
    ]);

    await setLanguage(dad, 'en');
    await say(DAD_CHAT, '/today');
    expect(last()?.text).toContain('🎒 Vichea: “Reading” is due Tomorrow');
    expect(last()?.text).toContain('📄 Vichea: Passport expires in 2 days');
    expect(last()?.text).not.toContain('Far exam');
  });

  it('files a measurement sent to the Telegram bot under the child it names', async () => {
    await getDb().query(`UPDATE caregivers SET dateofbirth = '2022-05-02' WHERE id = 'daughter'`);
    await getDb().query(`UPDATE caregivers SET dateofbirth = '2023-05-14' WHERE id = 'son'`);
    await say(DAD_CHAT, 'Mia 80cm 10kg');
    const growth = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.growth as { childId?: string; heightCm: number }[];
    expect(growth).toMatchObject([{ childId: 'daughter', heightCm: 80 }]);
  });

  it('is closed to a child account and to a guest', async () => {
    const signIn = async (role: 'Child' | 'Guest', chat: number) => {
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: role, role, language: 'en' } });
      await say(chat, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(chat) } });
      return String(r.headers['set-cookie']).split(';')[0];
    };
    await put('subject', subject('math'));
    for (const account of [await signIn('Child', CHILD_CHAT), await signIn('Guest', GUEST_CHAT)]) {
      expect((await list('subject', undefined, account)).status).toBe(403);
      expect((await put('subject', subject('hack'), account)).status).toBe(403);
      expect((await call({ method: 'DELETE', url: '/api/records/subject/math', cookie: account })).status).toBe(403);
      expect((await call({ url: '/api/records/assignment/x/files', cookie: account })).status).toBe(403);
    }
    expect((await list('subject')).body.subject).toHaveLength(1);
  });
});

describe('growth and milestones belong to a child', () => {
  let dad = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    // the first run seeds Vichea as the family's child; these tests choose their own children
    await getDb().query(`DELETE FROM caregivers WHERE role = 'Child'`);
  });
  const child = (id: string) =>
    getDb().query(`INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ($1,$1,'Child','','','Full','')`, [id]);
  const growth = (id: string, over = {}) => ({ id, date: '2026-10-01', ageMonths: 30, heightCm: 90, weightKg: 13, headCircumferenceCm: 48, ...over });
  const read = async () => (await call({ url: '/api/bootstrap', cookie: dad })).body.data.growth as { id: string; childId?: string }[];
  const save = (body: { id: string }) => call({ method: 'PUT', url: `/api/data/growth/${body.id}`, cookie: dad, body });

  it('gives a measurement saved without a child to the only child', async () => {
    await child('son');
    await save(growth('g1'));
    expect((await read())[0].childId).toBe('son');
  });

  it('does not guess with two children, and keeps an explicit one', async () => {
    await child('son');
    await child('daughter');
    await save(growth('g1'));
    await save(growth('g2', { childId: 'daughter' }));
    const rows = await read();
    expect(rows.find((r) => r.id === 'g1')?.childId).toBeUndefined();
    expect(rows.find((r) => r.id === 'g2')?.childId).toBe('daughter');
    // an edit without a child keeps the child it had
    await save(growth('g2', { heightCm: 95 }));
    expect((await read()).find((r) => r.id === 'g2')?.childId).toBe('daughter');
  });

  it('upgrades older rows to the only child once, and leaves them alone with two children', async () => {
    await child('son');
    await getDb().query(`INSERT INTO growth_records (id, date, agemonths, heightcm, weightkg, headcircumferencecm) VALUES ('old','2025-01-01',12,75,9,45)`);
    await getDb().query(`INSERT INTO milestones (id, title, category, agemonth, completed, notes) VALUES ('m1','Smile','Social',2,true,'')`);
    await getDb().query(`DELETE FROM schema_meta WHERE key = 'schema_version'`);
    const { ensureSchema } = await import('../api/_lib/schema');
    // a new object for the same database forgets that the schema was already checked
    const db = getDb();
    const wrapped = { query: db.query.bind(db), batch: db.batch.bind(db) };
    setDb(wrapped);
    await ensureSchema(wrapped);
    expect((await getDb().query(`SELECT child_id FROM growth_records WHERE id = 'old'`))[0].child_id).toBe('son');
    expect((await getDb().query(`SELECT child_id FROM milestones WHERE id = 'm1'`))[0].child_id).toBe('son');

    // with two children it would be a guess: older rows stay unassigned
    await child('daughter');
    await getDb().query(`UPDATE growth_records SET child_id = NULL`);
    await getDb().query(`DELETE FROM schema_meta WHERE key = 'schema_version'`);
    const again = { query: db.query.bind(db), batch: db.batch.bind(db) };
    setDb(again);
    await ensureSchema(again);
    expect((await getDb().query(`SELECT child_id FROM growth_records WHERE id = 'old'`))[0].child_id).toBeNull();
  });
});
