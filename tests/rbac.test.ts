import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../api/_lib/botCommon';
import { runChoreTick } from '../api/_lib/choreTick';
import { getDb, setDb } from '../api/_lib/db';
import { sendMorningMessages } from '../api/_lib/digest';
import { notify } from '../api/_lib/push';
import { call, connectChat, initDataFor, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage, tap, webhook } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const MOM_CHAT = 222;
const CHILD_CHAT = 333;
const GUEST_CHAT = 444;
const STRANGER = 999;

const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };
const home = {
  id: 'home',
  label: 'Home',
  primary: true,
  km: { ...blank, houseNo: '12', street: '315' },
  en: { ...blank, houseNo: '12', street: '315' },
  lat: 11.5564,
  lng: 104.9282,
  phone: '012 345 678',
  wifiName: 'Home5G',
  wifiPassword: 'secret-pass',
};
const bin = {
  id: 'bin',
  title: 'Bin collection',
  kind: 'chore',
  recurrence: { type: 'daily' },
  time: '07:00',
  startDate: '2026-10-01',
  assignees: [],
  rotate: false,
  remindBefore: 0,
  active: true,
};

describe('roles and signing in with Telegram', () => {
  let dad = '';
  let mom = '';
  let uninstall = () => {};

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
    out.length = 0;
  });

  // ---------- helpers ----------

  const addMember = async (name: string, role: 'Child' | 'Guest' | 'User', cookie = dad) => {
    const r = await call({ method: 'POST', url: '/api/members', cookie, body: { name, role, language: 'en' } });
    return {
      status: r.status,
      body: r.body,
      username: r.body?.added as string,
      code: new URL(r.body?.invite?.url ?? 'http://x/?start=').searchParams.get('start') ?? '',
    };
  };

  /** Adds a person, has them connect their Telegram with the invitation, and signs them in the way the Mini App does. */
  const signedIn = async (name: string, role: 'Child' | 'Guest', chat: number) => {
    const m = await addMember(name, role);
    await say(chat, `/start ${m.code}`);
    const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(chat) } });
    expect(r.status).toBe(200);
    return { ...m, token: r.body.token as string, cookie: String(r.headers['set-cookie']).split(';')[0], user: r.body.user };
  };
  /** A request made with only the token (no cookie), as the Mini App in Telegram Web does. */
  const as = (token: string, o: { method?: string; url: string; body?: unknown }) => call({ ...o, headers: { authorization: `Bearer ${token}` } });

  describe('managing people', () => {
    it('is for the admin only', async () => {
      expect((await call({ url: '/api/members' })).status).toBe(401);
      expect((await call({ url: '/api/members', cookie: mom })).status).toBe(403);
      expect((await addMember('Vichea', 'Child', mom)).status).toBe(403);
      const list = await call({ url: '/api/members', cookie: dad });
      expect(list.body.members).toMatchObject([
        { username: 'Kosal', name: 'Dad', role: 'Admin', chats: 1 },
        { username: 'Chanthy', name: 'Mom', role: 'User', chats: 1 },
      ]);
      expect(list.body.telegram).toBe(true);
    });

    it('adds a child or a guest and hands over an invitation to connect Telegram', async () => {
      const m = await addMember('Vichea', 'Child');
      expect(m.status).toBe(200);
      expect(m.username).toMatch(/^child-[a-z2-9]{6}$/);
      expect(m.body.invite.url).toMatch(/^https:\/\/t\.me\/family_test_bot\?start=.+/);
      expect(m.body.members.find((x: { username: string }) => x.username === m.username)).toMatchObject({ name: 'Vichea', role: 'Child', chats: 0 });
      // The invitation connects whoever opens it to that account, once.
      await say(CHILD_CHAT, `/start ${m.code}`);
      expect((await call({ url: '/api/members', cookie: dad })).body.members.find((x: { username: string }) => x.username === m.username).chats).toBe(1);
      await say(STRANGER, `/start ${m.code}`);
      expect(out.at(-1)?.text).toMatch(/expired|ផុតកំណត់/);
    });

    it('lets the admin choose their language, for the screens and the bot (they cannot reach Settings)', async () => {
      const km = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Nana', role: 'Guest' } });
      const nana = km.body.members.find((x: { username: string }) => x.username === km.body.added);
      expect(nana.language).toBe('km');
      const set = await call({ method: 'PUT', url: `/api/members/${nana.username}`, cookie: dad, body: { language: 'en' } });
      expect(set.body.members.find((x: { username: string }) => x.username === nana.username).language).toBe('en');
      expect((await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Eve', role: 'Guest', language: 'fr' } })).status).toBe(400);
      // A removed person leaves nothing behind.
      await call({ method: 'DELETE', url: `/api/members/${nana.username}`, cookie: dad });
      expect(await getDb().query(`SELECT 1 FROM app_settings WHERE user_id = $1`, [nana.username])).toEqual([]);
    });

    it('refuses a name that is empty or a role that cannot be given', async () => {
      expect((await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: '  ', role: 'Child' } })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Eve', role: 'Admin' } })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Eve', role: 'Owner' } })).status).toBe(400);
    });

    it('never touches an admin account, which comes from the FAMILY_USERS setting', async () => {
      expect((await call({ method: 'PUT', url: '/api/members/Kosal', cookie: dad, body: { role: 'Guest' } })).status).toBe(400);
      expect((await call({ method: 'DELETE', url: '/api/members/Kosal', cookie: dad })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/members/Kosal/invite', cookie: dad })).status).toBe(400);
      expect((await call({ method: 'DELETE', url: '/api/members/nobody', cookie: dad })).status).toBe(404);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.user.role).toBe('Admin');
    });

    it('has no password for a child or a guest: nothing opens a session through the password form', async () => {
      const m = await addMember('Vichea', 'Child');
      for (const password of ['password', m.username, 'correct-horse-1', '']) {
        const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: m.username, password } });
        expect([400, 401]).toContain(r.status);
      }
    });

    it('invites again, renames, and removes someone (removing ends their sign-in and disconnects their Telegram)', async () => {
      const { username, token } = await signedIn('Vichea', 'Child', CHILD_CHAT);
      const again = await call({ method: 'POST', url: `/api/members/${username}/invite`, cookie: dad });
      expect(again.body.invite.url).toMatch(/start=/);
      const renamed = await call({ method: 'PUT', url: `/api/members/${username}`, cookie: dad, body: { name: 'Vichea S.' } });
      expect(renamed.body.members.find((x: { username: string }) => x.username === username).name).toBe('Vichea S.');
      // Renaming does not sign them out.
      expect((await as(token, { url: '/api/bootstrap' })).status).toBe(200);

      const gone = await call({ method: 'DELETE', url: `/api/members/${username}`, cookie: dad });
      expect(gone.body.members.map((x: { username: string }) => x.username)).toEqual(['Kosal', 'Chanthy']);
      expect((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(CHILD_CHAT) } })).status).toBe(403);
      // The token they held stops working as soon as the server rereads the account (it caches for 30 s).
      const { forgetAccount } = await import('../api/_lib/session');
      forgetAccount(getDb(), username);
      expect((await as(token, { url: '/api/bootstrap' })).status).toBe(401);
    });
  });

  describe('signing in from the Telegram Mini App', () => {
    it('signs in the account the Telegram user was connected to, with a cookie and a token', async () => {
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(DAD_CHAT, { startParam: 'chores' }) } });
      expect(r.status).toBe(200);
      expect(r.body.user).toEqual({ username: 'Kosal', name: 'Dad', role: 'Admin' });
      expect(r.body.startParam).toBe('chores');
      expect(String(r.headers['set-cookie'])).toMatch(/^ff_session=.+HttpOnly/);
      // Either proves who they are.
      const cookie = String(r.headers['set-cookie']).split(';')[0];
      expect((await call({ url: '/api/bootstrap', cookie })).body.user.username).toBe('Kosal');
      expect((await as(r.body.token, { url: '/api/bootstrap' })).body.user.username).toBe('Kosal');
    });

    it('is the same account whichever way it is reached, so a parent gets the whole app', async () => {
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(MOM_CHAT) } });
      const boot = await as(r.body.token, { url: '/api/bootstrap' });
      expect(boot.body.user).toMatchObject({ username: 'Chanthy', role: 'User' });
      expect(boot.body.data.caregivers.length).toBeGreaterThan(0);
    });

    it('refuses a Telegram user who was never connected', async () => {
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(STRANGER) } });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('telegram_not_linked');
      expect(r.headers['set-cookie']).toBeUndefined();
    });

    it('refuses launch data that is forged, made with another bot, changed, or too old', async () => {
      const code = async (initData: string) => (await call({ method: 'POST', url: '/api/auth/telegram', body: { initData } })).body.code;
      expect(await code(initDataFor(DAD_CHAT, { token: '999:other-token' }))).toBe('telegram_signature');
      // Someone else's id swapped in after signing: the attack the signature exists to stop.
      const swapped = initDataFor(STRANGER).replace(encodeURIComponent(`"id":${STRANGER}`), encodeURIComponent(`"id":${DAD_CHAT}`));
      expect(swapped).toContain(encodeURIComponent(`"id":${DAD_CHAT}`));
      expect(await code(swapped)).toBe('telegram_signature');
      expect(await code(initDataFor(DAD_CHAT, { authDate: new Date(Date.now() - 2 * 3600_000) }))).toBe('telegram_expired');
      expect(await code(initDataFor(DAD_CHAT, { authDate: new Date(Date.now() + 3600_000) }))).toBe('telegram_future');
      expect(await code(`user=%7B%22id%22%3A111%7D&auth_date=1&hash=${'0'.repeat(64)}`)).toBe('telegram_signature');
    });

    it('refuses what is not launch data at all, and does nothing when the bot is not set up', async () => {
      expect((await call({ method: 'POST', url: '/api/auth/telegram', body: {} })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: '' } })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: 'x'.repeat(5000) } })).status).toBe(400);
      const token = process.env.TELEGRAM_BOT_TOKEN;
      delete process.env.TELEGRAM_BOT_TOKEN;
      try {
        expect((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(DAD_CHAT) } })).status).toBe(404);
      } finally {
        process.env.TELEGRAM_BOT_TOKEN = token;
      }
    });

    it('slows down someone who keeps trying', async () => {
      let last = 0;
      for (let i = 0; i < 65; i++) last = (await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(STRANGER) } })).status;
      expect(last).toBe(429);
    });

    it('does not accept a made-up or tampered token in place of a cookie', async () => {
      expect((await as('not-a-token', { url: '/api/bootstrap' })).status).toBe(401);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(DAD_CHAT) } });
      const [h, p, s] = (r.body.token as string).split('.');
      const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: 'Chanthy' })).toString('base64url')}.${s}`;
      expect((await as(forged, { url: '/api/bootstrap' })).status).toBe(401);
    });
  });

  describe('a guest', () => {
    it('sees the address, the Wi-Fi and the emergency numbers, and nothing of the family', async () => {
      await call({ method: 'PUT', url: '/api/household/locations/home', cookie: dad, body: home });
      await call({
        method: 'PUT',
        url: '/api/household/contacts/doc',
        cookie: dad,
        body: { id: 'doc', name: 'Dr. Sok', kind: 'doctor', phone: '012 999 888' },
      });
      await call({ method: 'POST', url: '/api/household/locations/home/shares', cookie: dad, body: { ttlHours: 24, includePhone: true } });
      const g = await signedIn('Auntie', 'Guest', GUEST_CHAT);
      expect(g.user).toMatchObject({ role: 'Guest', name: 'Auntie' });

      const h = await as(g.token, { url: '/api/household' });
      expect(h.status).toBe(200);
      expect(h.body.locations[0]).toMatchObject({ label: 'Home', wifiName: 'Home5G', wifiPassword: 'secret-pass', lat: 11.5564 });
      expect(h.body.contacts).toHaveLength(1);
      // A link is a key to the address: a guest does not see the family's.
      expect(h.body.shares).toEqual([]);

      // None of the family's data comes with the launch screen.
      const boot = await as(g.token, { url: '/api/bootstrap' });
      expect(boot.body.user.role).toBe('Guest');
      expect(boot.body.data).toEqual({ milestones: [], growth: [], health: [], expenses: [], trips: [], caregivers: [], statements: [] });
      expect(boot.body.accounts).toEqual([]);
      expect(boot.body.settings.monthlyBudget).toBe(0);
    });

    it('is refused everything else, by the cookie as well as by the token', async () => {
      const g = await signedIn('Auntie', 'Guest', GUEST_CHAT);
      const attempts: [string, string, unknown?][] = [
        ['GET', '/api/chores'],
        ['GET', '/api/board'],
        ['GET', '/api/policies'],
        ['GET', '/api/savings'],
        ['GET', '/api/dates'],
        ['GET', '/api/notifications'],
        ['GET', '/api/members'],
        ['GET', '/api/telegram/status'],
        ['PUT', '/api/data/expenses/x', { id: 'x', title: 'x', amount: 1, category: 'Food', date: '2026-10-16', isSubscription: false }],
        ['PUT', '/api/settings', { monthlyBudget: 1 }],
        ['PUT', '/api/household/locations/home', home],
        ['PUT', '/api/household/contacts/x', { id: 'x', name: 'x', kind: 'family', phone: '1' }],
        ['POST', '/api/household/locations/home/shares', { ttlHours: 24, includePhone: true }],
        ['POST', '/api/members', { name: 'x', role: 'Guest' }],
        ['POST', '/api/telegram/link'],
        ['POST', '/api/admin/reset'],
      ];
      for (const [method, url, body] of attempts) {
        expect((await as(g.token, { method, url, body })).status, `token ${method} ${url}`).toBe(403);
        expect((await call({ method, url, body, cookie: g.cookie })).status, `cookie ${method} ${url}`).toBe(403);
      }
    });
  });

  describe('a child', () => {
    // Runs are read back with the real clock, which only lists the last 45 days, so these tests keep to their own day.
    afterEach(() => vi.useRealTimers());
    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-12T00:00:00Z'));
      await call({ method: 'PUT', url: '/api/household/locations/home', cookie: dad, body: home });
      await call({ method: 'PUT', url: '/api/chores/bin', cookie: dad, body: bin });
      await runChoreTick(getDb(), new Date('2026-10-12T01:00:00Z'));
    });

    it('sees the tasks and can tick one off or ask to be reminded', async () => {
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      const tasks = await as(c.token, { url: '/api/chores' });
      expect(tasks.status).toBe(200);
      const run = tasks.body.runs[0];
      expect((await as(c.token, { method: 'POST', url: `/api/chores/runs/${run.id}`, body: { action: 'snooze', minutes: 30 } })).status).toBe(200);
      const done = await as(c.token, { method: 'POST', url: `/api/chores/runs/${run.id}`, body: { action: 'done' } });
      expect(done.body.runs[0]).toMatchObject({ status: 'done', doneBy: c.username });
    });

    it('can do a task now, but cannot hand it over, skip it or bring it back', async () => {
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      const run = (await as(c.token, { url: '/api/chores' })).body.runs[0];
      for (const body of [{ action: 'reassign', to: 'Chanthy' }, { action: 'skip' }, { action: 'reopen' }]) {
        expect((await as(c.token, { method: 'POST', url: `/api/chores/runs/${run.id}`, body })).status, JSON.stringify(body)).toBe(403);
      }
      // "Done already" finishes the task that is waiting (a child may do that).
      const now = await as(c.token, { method: 'POST', url: '/api/chores/bin/do' });
      expect(now.status).toBe(200);
      expect(now.body.runs[0]).toMatchObject({ id: run.id, status: 'done', doneBy: c.username });
    });

    it('cannot change what the tasks are', async () => {
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      expect((await as(c.token, { method: 'PUT', url: '/api/chores/bin', body: { ...bin, title: 'Free sweets' } })).status).toBe(403);
      expect((await as(c.token, { method: 'DELETE', url: '/api/chores/bin' })).status).toBe(403);
      expect((await call({ url: '/api/chores', cookie: dad })).body.chores[0].title).toBe('Bin collection');
    });

    it('can share the address, sees only the links they made, and can stop only those', async () => {
      const dadLink = (await call({ method: 'POST', url: '/api/household/locations/home/shares', cookie: dad, body: { ttlHours: 168, includePhone: true } }))
        .body.share.token;
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      expect((await as(c.token, { url: '/api/household' })).body.shares).toEqual([]);

      const made = await as(c.token, { method: 'POST', url: '/api/household/locations/home/shares', body: { ttlHours: 24, includePhone: false } });
      expect(made.status).toBe(200);
      expect(made.body.shares.map((s: { token: string }) => s.token)).toEqual([made.body.share.token]);

      // Dad's link is not theirs to stop: it is still there.
      await as(c.token, { method: 'DELETE', url: `/api/household/shares/${dadLink}` });
      expect((await call({ url: `/api/share/${dadLink}` })).status).toBe(200);
      // Their own can be stopped.
      const stopped = await as(c.token, { method: 'DELETE', url: `/api/household/shares/${made.body.share.token}` });
      expect(stopped.body.shares).toEqual([]);
      expect((await call({ url: `/api/share/${made.body.share.token}` })).status).toBe(404);
    });

    it('cannot change the address or the contacts, and sees nothing of the family’s money, health or children', async () => {
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      expect((await as(c.token, { method: 'PUT', url: '/api/household/locations/home', body: { ...home, label: 'Hacked' } })).status).toBe(403);
      expect((await as(c.token, { method: 'DELETE', url: '/api/household/locations/home' })).status).toBe(403);
      for (const url of ['/api/board', '/api/policies', '/api/savings', '/api/memories', '/api/dates', '/api/trip-plan', '/api/notifications']) {
        expect((await as(c.token, { url })).status, url).toBe(403);
      }
      const boot = await as(c.token, { url: '/api/bootstrap' });
      expect(boot.body.data.caregivers).toEqual([]);
      expect(boot.body.data.expenses).toEqual([]);
      expect((await call({ url: '/api/household', cookie: dad })).body.locations[0].label).toBe('Home');
    });
  });

  describe('in the bot', () => {
    // Runs are read back with the real clock, which only lists the last 45 days, so these tests keep to their own day.
    afterEach(() => vi.useRealTimers());
    const t = COPY.en;
    const keysOf = (chat: number) => (out.filter((o) => o.chatId === chat && o.menu).at(-1)?.menu ?? []).flat().map((k) => k.text);
    const sentTo = (chat: number) => out.filter((o) => o.chatId === chat && o.method === 'sendMessage');
    const buttonsTo = (chat: number) => sentTo(chat).flatMap((o) => (o.buttons ?? []).flat().map((b) => b.text));
    const expenses = async () => Number((await getDb().query(`SELECT count(*)::int AS n FROM expenses`))[0].n);

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-12T00:00:00Z'));
      await call({ method: 'PUT', url: '/api/household/locations/home', cookie: dad, body: home });
      await setLanguage(dad, 'en');
      await setLanguage(mom, 'en');
    });

    it('shows each role its own keys: a parent everything, a child the address and tasks, a guest the address and the Wi-Fi', async () => {
      await signedIn('Vichea', 'Child', CHILD_CHAT);
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      out.length = 0;
      for (const chat of [DAD_CHAT, CHILD_CHAT, GUEST_CHAT]) await say(chat, '/menu');

      expect(keysOf(DAD_CHAT)).toEqual(expect.arrayContaining([t.menuAddress, t.menuTasks, t.menuExpense, t.menuReport, t.menuHealth, t.menuEmergency]));
      expect(keysOf(CHILD_CHAT)).toEqual([t.menuAddress, t.menuTasks, t.menuPocket, t.menuEmergency, t.menuWifi]);
      expect(keysOf(GUEST_CHAT)).toEqual([t.menuAddress, t.menuEmergency, t.menuWifi]);
    });

    it('adds the key that opens the Mini App only when there is an https address for it', async () => {
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      out.length = 0;
      await say(GUEST_CHAT, '/menu');
      expect(
        out
          .find((o) => o.menu)
          ?.menu?.flat()
          .some((k) => k.web_app),
      ).toBe(false);

      process.env.APP_ORIGIN = 'https://family.example.com';
      try {
        out.length = 0;
        await say(GUEST_CHAT, '/menu');
        const key = out
          .find((o) => o.menu)
          ?.menu?.flat()
          .find((k) => k.web_app);
        expect(key).toMatchObject({ text: t.menuApp, web_app: { url: 'https://family.example.com' } });
        // The parents' keyboard has it too, in the last row.
        out.length = 0;
        await say(DAD_CHAT, '/menu');
        expect(
          out
            .find((o) => o.menu)
            ?.menu?.flat()
            .some((k) => k.web_app?.url === 'https://family.example.com'),
        ).toBe(true);
      } finally {
        delete process.env.APP_ORIGIN;
      }
    });

    it('answers a child or a guest who asks for anything but their keys with "use the buttons", and saves nothing', async () => {
      await signedIn('Vichea', 'Child', CHILD_CHAT);
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      out.length = 0;
      const before = await expenses();
      for (const chat of [CHILD_CHAT, GUEST_CHAT])
        for (const text of ['/today', '/spent', '/report', '/water', '/dates', '/undo', 'coffee 2 dollars', t.menuExpense, t.menuReport]) await say(chat, text);
      await webhook({
        update_id: 9_000_001,
        message: { message_id: 1, date: 0, chat: { id: CHILD_CHAT, type: 'private' }, photo: [{ file_id: 'x.jpg', file_size: 3 }], caption: 'water bill' },
      });
      expect(await expenses()).toBe(before);
      for (const chat of [CHILD_CHAT, GUEST_CHAT]) {
        const said = sentTo(chat).map((o) => o.text);
        expect(said.length).toBeGreaterThan(0);
        expect(said.every((x) => x === t.restricted)).toBe(true);
      }
      // Nothing was fetched from the family's records for them.
      expect(out.some((o) => o.method === 'sendChatAction')).toBe(false);
    });

    it('lets a guest see the address and the Wi-Fi, without a button to share the address', async () => {
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      out.length = 0;
      await say(GUEST_CHAT, t.menuAddress);
      expect(buttonsTo(GUEST_CHAT)).toEqual([t.addrKhmer, t.addrEnglish, t.addrGoogle, t.addrApple, t.addrTelegram, t.addrWifi]);
      await tap('a:t:home', GUEST_CHAT);
      expect(out.some((o) => o.chatId === GUEST_CHAT && o.method === 'sendLocation')).toBe(true);
      // A share tap made up from an old message is refused (the address is not a guest's to hand out).
      out.length = 0;
      await tap('a:s:home', GUEST_CHAT);
      expect(sentTo(GUEST_CHAT).map((o) => o.text)).toEqual([t.restricted]);
      expect(await getDb().query(`SELECT 1 FROM household_shares`)).toEqual([]);
      out.length = 0;
      await say(GUEST_CHAT, '/wifi');
      // The network comes as a picture to scan, with the name and password under it.
      expect(out.find((o) => o.chatId === GUEST_CHAT && o.method === 'sendPhoto')?.caption).toBe(t.wifiMsg('Home5G', 'secret-pass'));
      out.length = 0;
      await say(GUEST_CHAT, '/tasks');
      expect(sentTo(GUEST_CHAT).map((o) => o.text)).toEqual([t.restricted]);
    });

    it('lets a child see the tasks and use Done and Snooze, and a forged Reassign or report tap does nothing', async () => {
      await call({ method: 'PUT', url: '/api/chores/bin', cookie: dad, body: bin });
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      await runChoreTick(getDb(), new Date('2026-10-12T01:00:00Z'));
      const runId = String((await getDb().query(`SELECT id FROM chore_runs`))[0].id);
      out.length = 0;

      await say(CHILD_CHAT, t.menuTasks);
      expect(buttonsTo(CHILD_CHAT)).toEqual([t.choreDone, t.choreSnooze]);

      for (const data of [`k:r:${runId}`, `k:a:${runId}:Chanthy`, 'r:week', 'r:csv:month', 'n:digest', 'x', 'f:expense:1', `dx:abcdef`, `u:expenses:1`]) {
        out.length = 0;
        expect((await tap(data, CHILD_CHAT)).status, data).toBe(200);
        expect(
          out.some((o) => o.method === 'editMessageText' || o.method === 'sendMessage'),
          data,
        ).toBe(false);
        expect(out.find((o) => o.method === 'answerCallbackQuery')?.text, data).toContain(t.restricted);
      }
      expect((await call({ url: '/api/chores', cookie: dad })).body.runs[0]).toMatchObject({ id: runId, status: 'open', assignee: null });

      await tap(`k:d:${runId}`, CHILD_CHAT);
      expect((await call({ url: '/api/chores', cookie: dad })).body.runs[0]).toMatchObject({ status: 'done', doneBy: c.username });
    });

    it('does not let a guest tick off or snooze a task', async () => {
      await call({ method: 'PUT', url: '/api/chores/bin', cookie: dad, body: bin });
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      await runChoreTick(getDb(), new Date('2026-10-12T01:00:00Z'));
      const runId = String((await getDb().query(`SELECT id FROM chore_runs`))[0].id);
      for (const data of [`k:d:${runId}`, `k:z:${runId}`]) await tap(data, GUEST_CHAT);
      expect((await call({ url: '/api/chores', cookie: dad })).body.runs[0].status).toBe('open');
    });

    it('sends the family’s alerts and the morning digest to the parents only', async () => {
      const kid = await signedIn('Vichea', 'Child', CHILD_CHAT);
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      out.length = 0;
      await notify(getDb(), { kind: 'budgetWarning', params: { percent: 85, amount: '$85.00', total: '$100.00' }, url: '/' });
      expect(sentTo(DAD_CHAT)).toHaveLength(1);
      expect(sentTo(MOM_CHAT)).toHaveLength(1);
      expect(sentTo(CHILD_CHAT)).toHaveLength(0);
      expect(sentTo(GUEST_CHAT)).toHaveLength(0);

      out.length = 0;
      expect(await sendMorningMessages(getDb(), new Date('2026-10-12T01:00:00Z'))).toBe(2);
      expect(sentTo(CHILD_CHAT)).toHaveLength(0);
      expect(sentTo(GUEST_CHAT)).toHaveLength(0);

      // What is addressed to a person still reaches them.
      out.length = 0;
      await notify(getDb(), { kind: 'budgetWarning', params: { percent: 90, amount: '$1', total: '$2' }, url: '/', audience: kid.username });
      expect(sentTo(CHILD_CHAT)).toHaveLength(1);
      expect(sentTo(DAD_CHAT)).toHaveLength(0);
    });

    it('asks for a task in the right chats: the one it is for, else the parents, and for anyone the parents and children', async () => {
      const kid = await signedIn('Vichea', 'Child', CHILD_CHAT);
      await signedIn('Auntie', 'Guest', GUEST_CHAT);
      const quiet = await addMember('Rith', 'Child'); // invited, not connected anywhere
      const day = new Date('2026-10-12T01:00:00Z');
      const reminded = async (assignees: string[]) => {
        out.length = 0;
        await getDb().query(`DELETE FROM chore_runs`);
        await call({ method: 'PUT', url: '/api/chores/bin', cookie: dad, body: { ...bin, assignees } });
        await runChoreTick(getDb(), day);
        return [DAD_CHAT, MOM_CHAT, CHILD_CHAT, GUEST_CHAT].filter((chat) => buttonsTo(chat).includes(t.choreDone));
      };

      // For anyone: the parents and the children, never a guest. A child is not offered "Reassign".
      expect(await reminded([])).toEqual([DAD_CHAT, MOM_CHAT, CHILD_CHAT]);
      expect(buttonsTo(DAD_CHAT)).toContain(t.choreReassign);
      expect(buttonsTo(CHILD_CHAT)).not.toContain(t.choreReassign);
      // For a child: that child.
      expect(await reminded([kid.username])).toEqual([CHILD_CHAT]);
      // For a parent: that parent.
      expect(await reminded(['Chanthy'])).toEqual([MOM_CHAT]);
      // For someone with no chat: the parents (who are told whom it is for), not the other children.
      expect(await reminded([quiet.username])).toEqual([DAD_CHAT, MOM_CHAT]);
    });
  });

  describe('changing someone’s role', () => {
    it('signs them out at once and signs them in as what they now are', async () => {
      await call({ method: 'PUT', url: '/api/chores/bin', cookie: dad, body: bin });
      const c = await signedIn('Vichea', 'Child', CHILD_CHAT);
      expect((await as(c.token, { url: '/api/chores' })).status).toBe(200);

      const r = await call({ method: 'PUT', url: `/api/members/${c.username}`, cookie: dad, body: { role: 'Guest' } });
      expect(r.body.members.find((m: { username: string }) => m.username === c.username).role).toBe('Guest');
      // The token they held is dead (not "still a child for up to 30 seconds").
      expect((await as(c.token, { url: '/api/bootstrap' })).status).toBe(401);
      const again = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(CHILD_CHAT) } });
      expect(again.body.user.role).toBe('Guest');
      expect((await as(again.body.token, { url: '/api/chores' })).status).toBe(403);
    });

    it('can make a person a parent, who then has the whole app (but still no member management)', async () => {
      const m = await addMember('Grandma', 'Guest');
      await say(GUEST_CHAT, `/start ${m.code}`);
      await call({ method: 'PUT', url: `/api/members/${m.username}`, cookie: dad, body: { role: 'User' } });
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(GUEST_CHAT) } });
      expect(r.body.user.role).toBe('User');
      expect((await as(r.body.token, { url: '/api/bootstrap' })).body.data.caregivers.length).toBeGreaterThan(0);
      expect((await as(r.body.token, { url: '/api/members' })).status).toBe(403);
    });
  });

  it('does not disturb a parent’s own sign-in by password', async () => {
    const boot = await call({ url: '/api/bootstrap', cookie: dad });
    expect(boot.status).toBe(200);
    expect(boot.body.user.role).toBe('Admin');
    expect((await call({ url: '/api/members', cookie: dad })).status).toBe(200);
    expect((await call({ url: '/api/chores', cookie: mom })).status).toBe(200);
  });
});
