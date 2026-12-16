import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { type Captured, memoryDb, mkReq, mkRes, VirtualAuthenticator } from './helpers';

const sent: any[] = [];
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (sub: any, payload: string) => {
      sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    },
  },
}));

const cookieOf = (r: Captured) => String(r.headers['set-cookie']).split(';')[0];

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

const login = async (username: string, password: string) => {
  const r = await call({ method: 'POST', url: '/api/auth/login', body: { username, password } });
  return { r, cookie: r.status === 200 ? cookieOf(r) : '' };
};

const health = (id: string, over: object = {}) => ({ id, type: 'Visit', title: 'Check-up', date: '2026-10-01', status: 'Scheduled', ...over });

describe('API against a real Postgres engine', () => {
  let dad = '';
  let mom = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'Admin', password: 'battery-staple-2' },
    ]);
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
  });

  beforeEach(async () => {
    sent.length = 0;
    setDb(await memoryDb());
    dad = (await login('Kosal', 'correct-horse-1')).cookie;
    mom = (await login('Chanthy', 'battery-staple-2')).cookie;
  });

  describe('authentication', () => {
    it('rejects unauthenticated data access', async () => {
      expect((await call({ url: '/api/bootstrap' })).status).toBe(401);
      expect((await call({ method: 'PUT', url: '/api/data/expenses/x', body: {} })).status).toBe(401);
    });

    it('logs in with the seeded account and issues an HttpOnly cookie, never storing the plaintext password', async () => {
      const { r } = await login('Kosal', 'correct-horse-1');
      expect(r.status).toBe(200);
      expect(r.body.user).toMatchObject({ username: 'Kosal', name: 'Dad', role: 'Admin' });
      expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/);
      expect(JSON.stringify(r.body)).not.toContain('correct-horse-1');
    });

    it('rejects a wrong password and a forged session cookie', async () => {
      expect((await login('Kosal', 'nope')).r.status).toBe(401);
      expect((await call({ url: '/api/bootstrap', cookie: 'ff_session=eyJhbGciOiJIUzI1NiJ9.e30.forged' })).status).toBe(401);
    });

    it('locks out repeated bad passwords', async () => {
      let last = 0;
      for (let i = 0; i < 10; i++) last = (await login('Chanthy', `wrong-${i}`)).r.status;
      expect(last).toBe(429);
    });

    it('blocks cross-site writes', async () => {
      const r = await call({ method: 'PUT', url: '/api/settings', cookie: dad, headers: { origin: 'https://evil.example' }, body: {} });
      expect(r.status).toBe(403);
    });
  });

  describe('data', () => {
    it('bootstraps the whole app in one call, including starter family members', async () => {
      const r = await call({ url: '/api/bootstrap', cookie: dad });
      expect(r.status).toBe(200);
      expect(r.body.user.username).toBe('Kosal');
      expect(r.body.data.caregivers.map((c: any) => c.name)).toContain('Vichea (Son)');
      expect(Object.keys(r.body.data).sort()).toEqual(['caregivers', 'expenses', 'growth', 'health', 'milestones', 'statements', 'trips']);
    });

    it('validates input and reports which field is wrong', async () => {
      const r = await call({
        method: 'PUT',
        url: '/api/data/expenses/e1',
        cookie: dad,
        body: { id: 'e1', title: 'Bad', amount: -5, category: 'Toys', date: '2026-01-01', isSubscription: false },
      });
      expect(r.status).toBe(400);
      expect(r.body.issues[0].path).toBe('amount');
    });

    it('keeps a 0 utility reading (the old client turned 0 into null)', async () => {
      const e = {
        id: 'e2',
        title: 'Electricity',
        amount: 12,
        category: 'Electricity',
        date: '2026-01-01',
        isSubscription: false,
        previousReading: 0,
        currentReading: 10,
        unitRate: 750,
      };
      expect((await call({ method: 'PUT', url: '/api/data/expenses/e2', cookie: dad, body: e })).status).toBe(200);
      const r = await call({ url: '/api/bootstrap', cookie: dad });
      expect(r.body.data.expenses.find((x: any) => x.id === 'e2').previousReading).toBe(0);
    });

    it('round-trips every resource type', async () => {
      const puts: [string, object][] = [
        ['milestones', { id: 'm1', title: 'First steps', category: 'Physical', ageMonth: 13, completed: true, dateCompleted: '2026-05-01' }],
        ['growth', { id: 'g1', date: '2026-05-01', ageMonths: 14, heightCm: 80, weightKg: 10.5, headCircumferenceCm: 47 }],
        ['health', health('h1', { medications: [{ id: 'md1', name: 'Paracetamol', dosage: '5ml', frequency: 'Twice daily' }] })],
        [
          'trips',
          {
            id: 't1',
            title: 'Kampot',
            location: 'Kampot',
            startDate: '2026-11-01',
            endDate: '2026-11-03',
            status: 'Planning',
            todos: [{ id: 'a', task: 'Book hotel', done: false }],
            address: 'Kampot Province, Cambodia',
            lat: 10.6104,
            lng: 104.1815,
          },
        ],
        ['caregivers', { id: 'c9', name: 'Grandma', role: 'Grandparent', phone: '012', email: '', accessLevel: 'Limited', lastActive: 'Today' }],
      ];
      for (const [name, body] of puts)
        expect((await call({ method: 'PUT', url: `/api/data/${name}/${(body as any).id}`, cookie: dad, body })).status).toBe(200);
      const d = (await call({ url: '/api/bootstrap', cookie: dad })).body.data;
      expect(d.milestones[0]).toMatchObject({ id: 'm1', ageMonth: 13, completed: true });
      expect(d.growth[0]).toMatchObject({ heightCm: 80, weightKg: 10.5 });
      expect(d.health[0].medications[0].name).toBe('Paracetamol');
      expect(d.trips[0]).toMatchObject({ address: 'Kampot Province, Cambodia', lat: 10.6104, lng: 104.1815 });
      expect(d.trips[0].todos[0].task).toBe('Book hotel');
      expect(d.caregivers.some((c: any) => c.id === 'c9')).toBe(true);
      expect((await call({ method: 'DELETE', url: '/api/data/trips/t1', cookie: dad })).body.deleted).toBe(true);
    });
  });

  describe('photos', () => {
    const jpeg = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-bytes-1').toString('base64')}`;

    it('serves uploads as cacheable URLs instead of inlining them, and keeps them when a record is re-saved', async () => {
      const m = { id: 'mp', title: 'Smile', category: 'Social', ageMonth: 2, completed: true, photoUrl: jpeg };
      await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie: dad, body: m });

      const saved = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.milestones.find((x: any) => x.id === 'mp');
      expect(saved.photoUrl).toMatch(/^\/api\/photo\/milestones\/mp\?v=[0-9a-f]{8}$/);

      const img = await call({ url: saved.photoUrl, cookie: mom });
      expect(img.status).toBe(200);
      expect(img.headers['content-type']).toBe('image/jpeg');
      expect(img.headers['cache-control']).toContain('immutable');
      expect(Buffer.from(img.body).toString()).toBe('fake-jpeg-bytes-1');

      // the client edits the title and sends the photo URL back untouched
      await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie: dad, body: { ...m, title: 'Big smile', photoUrl: saved.photoUrl } });
      const after = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.milestones.find((x: any) => x.id === 'mp');
      expect(after.title).toBe('Big smile');
      expect(after.photoUrl).toBe(saved.photoUrl);
    });

    it('does the same for photos nested inside medication lists', async () => {
      const rec = health('hm', { type: 'Medication', medications: [{ id: 'md1', name: 'Zinc', dosage: '1', frequency: 'daily', photoUrl: jpeg }] });
      await call({ method: 'PUT', url: '/api/data/health/hm', cookie: dad, body: rec });
      const got = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.health.find((h: any) => h.id === 'hm');
      const url = got.medications[0].photoUrl;
      expect(url).toMatch(/^\/api\/photo\/med\/hm\/md1\?v=/);
      await call({ method: 'PUT', url: '/api/data/health/hm', cookie: dad, body: { ...rec, title: 'Zinc course', medications: got.medications } });
      expect(Buffer.from((await call({ url, cookie: dad })).body).toString()).toBe('fake-jpeg-bytes-1');
    });

    it('requires sign-in to view photos', async () => {
      expect((await call({ url: '/api/photo/milestones/mp' })).status).toBe(401);
    });
  });

  describe('settings', () => {
    it('shares budget and loan progress across the family but keeps appearance personal', async () => {
      const base = {
        font: 'sans',
        density: 'comfortable',
        accentColor: 'rust',
        glassIntensity: 'high',
        cornerRadius: 'large',
        appStyle: 'glass',
        language: 'en',
        liveBackground: 'none',
      };
      await call({
        method: 'PUT',
        url: '/api/settings',
        cookie: dad,
        body: { ...base, monthlyBudget: 900, loanPaidPayments: '[1,2]', accentColor: 'moss', theme: 'mono' },
      });
      const momView = (await call({ url: '/api/bootstrap', cookie: mom })).body.settings;
      expect(momView.monthlyBudget).toBe(900);
      expect(momView.loanPaidPayments).toBe('[1,2]');
      expect(momView.accentColor).toBe('lavender');
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.settings).toMatchObject({ accentColor: 'moss', theme: 'mono' });
      // Themes are personal too: the other parent keeps the default.
      expect(momView.theme).toBe('playful');
    });

    it('keeps the style each person picked, and starts someone who never picked one on Liquid Glass', async () => {
      const base = {
        font: 'sans',
        density: 'comfortable',
        accentColor: 'rust',
        glassIntensity: 'high',
        cornerRadius: 'large',
        language: 'en',
        liveBackground: 'none',
        monthlyBudget: 500,
      };
      for (const appStyle of ['glass', 'minimal', 'neumorphic', 'liquid']) {
        const put = await call({ method: 'PUT', url: '/api/settings', cookie: dad, body: { ...base, appStyle } });
        expect(put.status, appStyle).toBe(200);
        expect((await call({ url: '/api/bootstrap', cookie: dad })).body.settings.appStyle).toBe(appStyle);
      }
      await call({ method: 'PUT', url: '/api/settings', cookie: dad, body: { ...base, appStyle: 'minimal' } });
      expect((await call({ url: '/api/bootstrap', cookie: mom })).body.settings.appStyle).toBe('liquid');
      expect((await call({ method: 'PUT', url: '/api/settings', cookie: dad, body: { ...base, appStyle: 'chrome' } })).status).toBe(400);
    });
  });

  describe('notifications', () => {
    it('tells the other parent when a record is added, but not the person who added it', async () => {
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: dad,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/dad', keys: { p256dh: 'k', auth: 'a' } },
      });

      await call({ method: 'PUT', url: '/api/data/health/h1', cookie: dad, body: health('h1', { title: 'Vaccine visit' }) });

      expect(sent).toHaveLength(1);
      expect(sent[0].endpoint).toBe('https://fcm.googleapis.com/fcm/send/mom');
      expect(sent[0].body).toContain('Vaccine visit');
      expect(sent[0].url).toBe('/health?open=h1');

      expect((await call({ url: '/api/bootstrap', cookie: mom })).body.unread).toBe(1);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.unread).toBe(0);

      const inbox = (await call({ url: '/api/notifications', cookie: mom })).body.notifications;
      expect(inbox[0]).toMatchObject({ kind: 'familyAdded', read: false });
      await call({ method: 'POST', url: '/api/notifications/read', cookie: mom, body: { all: true } });
      expect((await call({ url: '/api/bootstrap', cookie: mom })).body.unread).toBe(0);
    });

    it('does not announce edits, only new records', async () => {
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      await call({ method: 'PUT', url: '/api/data/health/h2', cookie: dad, body: health('h2') });
      await call({ method: 'PUT', url: '/api/data/health/h2', cookie: dad, body: health('h2', { title: 'Renamed' }) });
      expect(sent).toHaveLength(1);
    });

    it('stops pushing to a device after it unsubscribes', async () => {
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      const again = await call({ method: 'POST', url: '/api/push/unsubscribe', cookie: mom, body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom' } });
      expect(again.status).toBe(200);
      await call({ method: 'PUT', url: '/api/data/health/h3', cookie: dad, body: health('h3') });
      expect(sent).toHaveLength(0);
    });
  });

  describe('daily reminders', () => {
    const noon = new Date('2026-10-01T05:00:00Z'); // 12:00 in Phnom Penh

    it('creates today/tomorrow/trip/renewal reminders once, and is safe to re-run', async () => {
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      await call({ method: 'PUT', url: '/api/data/health/today', cookie: dad, body: health('today', { title: 'Paediatrician', date: '2026-10-01' }) });
      await call({ method: 'PUT', url: '/api/data/health/tmrw', cookie: dad, body: health('tmrw', { title: 'Dentist', date: '2026-10-02' }) });
      await call({
        method: 'PUT',
        url: '/api/data/trips/tr',
        cookie: dad,
        body: { id: 'tr', title: 'Siem Reap', location: 'Siem Reap', startDate: '2026-10-02', endDate: '2026-10-04', status: 'Upcoming', todos: [] },
      });
      await call({
        method: 'PUT',
        url: '/api/data/expenses/sub',
        cookie: dad,
        body: {
          id: 'sub',
          title: 'Netflix',
          amount: 9.99,
          category: 'Subscription',
          date: '2026-09-02',
          isSubscription: true,
          frequency: 'Monthly',
          status: 'Active',
        },
      });
      sent.length = 0;

      const db = getDb();
      const first = await runReminders(db, noon);
      expect(first.keys).toEqual(expect.arrayContaining(['visit:today:2026-10-01', 'visit1:tmrw:2026-10-02', 'trip:tr:2026-10-02', 'renew:sub:2026-10-02']));
      expect(sent.map((s) => s.body).join('|')).toContain('Paediatrician');
      const count = sent.length;

      const second = await runReminders(db, noon);
      expect(second.notifications).toBe(0);
      expect(sent).toHaveLength(count);
    });

    it('sends one weekly vaccine digest per child instead of one push per shot', async () => {
      const db = getDb();
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      sent.length = 0;
      const r = await runReminders(db, noon);
      expect(r.keys.filter((k) => k.startsWith('vax:'))).toHaveLength(1);
      expect(sent.filter((s) => /vaccine|វ៉ាក់សាំង/.test(s.body))).toHaveLength(1);
    });

    it('turns elapsed subscription cycles into dated expenses (with their currency) exactly once', async () => {
      // Saving a subscription also catches up its cycles up to today, so the clock is pinned to the test's day: with the real
      // clock the test would start finding an extra month every month.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(noon);
      try {
        await call({
          method: 'PUT',
          url: '/api/data/expenses/gym',
          cookie: dad,
          body: {
            id: 'gym',
            title: 'Gym',
            amount: 10,
            category: 'Subscription',
            date: '2026-07-15',
            isSubscription: true,
            frequency: 'Monthly',
            status: 'Active',
            currency: 'KHR',
          },
        });
      } finally {
        vi.useRealTimers();
      }
      const db = getDb();
      await runReminders(db, noon);
      await runReminders(db, noon);
      const copies = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.filter((e: any) => e.title === 'Gym' && !e.isSubscription);
      expect(copies.map((e: any) => e.date).sort()).toEqual(['2026-08-15', '2026-09-15']);
      expect(copies.every((e: any) => e.currency === 'KHR' && e.amount === 10)).toBe(true);
    });

    it('shows riel-entered renewals in riel (amounts are stored in USD)', async () => {
      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      await call({
        method: 'PUT',
        url: '/api/data/expenses/tv',
        cookie: dad,
        body: {
          id: 'tv',
          title: 'Cable TV',
          amount: 10,
          category: 'Subscription',
          date: '2026-09-02',
          isSubscription: true,
          frequency: 'Monthly',
          status: 'Active',
          currency: 'KHR',
        },
      });
      sent.length = 0;
      await runReminders(getDb(), noon);
      expect(sent.find((s) => s.body.includes('Cable TV'))?.body).toMatch(/40,000៛|៛/);
    });

    it('bills a subscription paid for 6 months, or any custom period, on its own schedule', async () => {
      const wifi = { id: 'wifi', title: 'WiFi', amount: 60, category: 'Subscription', date: '2026-04-02', isSubscription: true, status: 'Active' };
      // The period is validated like every other field.
      for (const frequency of ['Every:0:month', 'Every:99:week', 'Every:6:fortnight', 'Fortnightly'])
        expect((await call({ method: 'PUT', url: '/api/data/expenses/wifi', cookie: dad, body: { ...wifi, frequency } })).status, frequency).toBe(400);

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(noon);
      try {
        expect((await call({ method: 'PUT', url: '/api/data/expenses/wifi', cookie: dad, body: { ...wifi, frequency: 'Every:6:month' } })).status).toBe(200);
        // Every 10 days from 20 Sep: 30 Sep is paid, the next is 10 Oct.
        const body = { ...wifi, id: 'data', title: 'Data pack', amount: 5, date: '2026-09-20', frequency: 'Every:10:day' };
        expect((await call({ method: 'PUT', url: '/api/data/expenses/data', cookie: dad, body })).status).toBe(200);
      } finally {
        vi.useRealTimers();
      }
      const boot = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
      expect(boot.find((e: any) => e.id === 'wifi').frequency).toBe('Every:6:month');
      // Nothing is due yet for WiFi (paid 2 Apr, next 2 Oct); the data pack has had its 30 Sep renewal.
      expect(boot.filter((e: any) => e.title === 'WiFi' && !e.isSubscription)).toEqual([]);
      expect(boot.filter((e: any) => e.title === 'Data pack' && !e.isSubscription).map((e: any) => e.date)).toEqual(['2026-09-30']);

      await call({
        method: 'POST',
        url: '/api/push/subscribe',
        cookie: mom,
        body: { endpoint: 'https://fcm.googleapis.com/fcm/send/mom', keys: { p256dh: 'k', auth: 'a' } },
      });
      sent.length = 0;
      const r = await runReminders(getDb(), noon);
      expect(r.keys).toContain('renew:wifi:2026-10-02');
      expect(r.keys).not.toContain('renew:data:2026-10-02');
    });
  });

  describe('passkeys', () => {
    const register = async (cookie: string, device: VirtualAuthenticator) => {
      const opts = await call({ method: 'POST', url: '/api/auth/passkey/register/options', cookie });
      expect(opts.status).toBe(200);
      expect(opts.body.authenticatorSelection.residentKey).toBe('required');
      return call({
        method: 'POST',
        url: '/api/auth/passkey/register/verify',
        cookie,
        body: { label: 'Test phone', response: device.create(opts.body.challenge) },
      });
    };

    const signIn = async (device: VirtualAuthenticator, opts: { origin?: string } = {}) => {
      const o = await call({ method: 'POST', url: '/api/auth/passkey/login/options' });
      expect(o.body.allowCredentials).toBeUndefined(); // usernameless
      return call({ method: 'POST', url: '/api/auth/passkey/login/verify', body: { response: device.get(o.body.challenge, opts) } });
    };

    it('registers a passkey, then signs in with it and no password', async () => {
      const phone = new VirtualAuthenticator();
      expect((await register(dad, phone)).status).toBe(200);

      const list = await call({ url: '/api/passkeys', cookie: dad });
      expect(list.body.passkeys).toHaveLength(1);
      expect(list.body.passkeys[0].label).toBe('Test phone');
      expect((await call({ url: '/api/passkeys', cookie: mom })).body.passkeys).toHaveLength(0);

      const r = await signIn(phone);
      expect(r.status).toBe(200);
      expect(r.body.user.username).toBe('Kosal');
      expect((await call({ url: '/api/bootstrap', cookie: cookieOf(r) })).status).toBe(200);
    });

    it('rejects a passkey that was never registered, a wrong origin, and replayed challenges', async () => {
      const stranger = new VirtualAuthenticator();
      expect((await signIn(stranger)).status).toBe(401);

      const phone = new VirtualAuthenticator();
      await register(dad, phone);
      expect((await signIn(phone, { origin: 'https://evil.example' })).status).toBe(401);

      const o = await call({ method: 'POST', url: '/api/auth/passkey/login/options' });
      const response = phone.get(o.body.challenge);
      expect((await call({ method: 'POST', url: '/api/auth/passkey/login/verify', body: { response } })).status).toBe(200);
      expect((await call({ method: 'POST', url: '/api/auth/passkey/login/verify', body: { response } })).status).toBe(400);
    });

    it('lets people remove only their own passkeys', async () => {
      const phone = new VirtualAuthenticator();
      await register(dad, phone);
      const id = (await call({ url: '/api/passkeys', cookie: dad })).body.passkeys[0].id;
      expect((await call({ method: 'DELETE', url: `/api/passkeys/${id}`, cookie: mom })).status).toBe(404);
      expect((await call({ method: 'DELETE', url: `/api/passkeys/${id}`, cookie: dad })).status).toBe(200);
      expect((await signIn(phone)).status).toBe(401);
    });
  });

  describe('admin', () => {
    it('requires the account password and typed confirmation to wipe family data', async () => {
      await call({
        method: 'PUT',
        url: '/api/data/expenses/z',
        cookie: dad,
        body: { id: 'z', title: 'Z', amount: 1, category: 'Food', date: '2026-01-01', isSubscription: false },
      });
      expect((await call({ method: 'POST', url: '/api/admin/reset', cookie: dad, body: { password: 'wrong', confirm: 'DELETE' } })).status).toBe(403);
      expect((await call({ method: 'POST', url: '/api/admin/reset', cookie: dad, body: { password: 'correct-horse-1', confirm: 'DELETE' } })).status).toBe(200);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toHaveLength(0);
    });

    it('protects the cron endpoint with a secret', async () => {
      process.env.CRON_SECRET = 'cron-secret';
      expect((await call({ url: '/api/cron/reminders' })).status).toBe(401);
      expect((await call({ url: '/api/cron/reminders', headers: { authorization: 'Bearer cron-secret' } })).status).toBe(200);
    });
  });
  describe('bank statements', () => {
    const statement = {
      id: 'aba-bank-2026-04-01-2026-04-30',
      bank: 'ABA Bank',
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      openingBalance: 1087.31,
      closingBalance: 900,
      moneyIn: 500,
      moneyOut: 687.31,
      currency: 'USD',
      transactions: 3,
      imported: 2,
      fileName: 'statement.xlsx',
    };
    const line = (ref: string, title: string, amount: number, category = 'Food') => ({
      id: `stmt-${ref}`,
      title,
      amount,
      category,
      date: '2026-04-02',
      isSubscription: false,
      currency: 'USD',
      source: 'statement',
      ref,
      details: `PURCHASE AT ${title.toUpperCase()} REF# ${ref}`,
    });
    const post = (cookie: string, expenses: object[]) => call({ method: 'POST', url: '/api/import/statement', cookie, body: { statement, expenses } });

    it('adds the chosen lines as expenses in one request and keeps the statement summary', async () => {
      const r = await post(dad, [line('100FT1', 'KOI The Cambodia', 5.7), line('100FT2', 'Cell Card', 1.5, 'Bills')]);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ added: 2, skipped: 0 });
      const boot = (await call({ url: '/api/bootstrap', cookie: mom })).body;
      expect(boot.data.expenses.find((e: any) => e.id === 'stmt-100FT1')).toMatchObject({
        title: 'KOI The Cambodia',
        amount: 5.7,
        source: 'statement',
        ref: '100FT1',
      });
      expect(boot.data.statements).toEqual([
        expect.objectContaining({ id: statement.id, bank: 'ABA Bank', moneyIn: 500, moneyOut: 687.31, closingBalance: 900, imported: 2, importedBy: 'Kosal' }),
      ]);
      expect(boot.accounts.map((a: any) => a.username)).toEqual(['Chanthy', 'Kosal']);
      // The other parent hears about it once.
      const alerts = (await call({ url: '/api/notifications', cookie: mom })).body.notifications;
      expect(alerts.filter((n: any) => n.params.what === 'statement')).toHaveLength(1);
    });

    it('never adds a line twice and keeps categories the family changed', async () => {
      await post(dad, [line('100FT1', 'KOI The Cambodia', 5.7)]);
      await call({ method: 'PUT', url: '/api/data/expenses/stmt-100FT1', cookie: mom, body: { ...line('100FT1', 'KOI', 5.7, 'Shopping') } });
      const again = await post(mom, [line('100FT1', 'KOI The Cambodia', 5.7), line('100FT3', 'Total', 3.87, 'Gas')]);
      expect(again.body).toMatchObject({ added: 1, skipped: 1 });
      const boot = (await call({ url: '/api/bootstrap', cookie: dad })).body;
      expect(boot.data.expenses.find((e: any) => e.id === 'stmt-100FT1')).toMatchObject({ title: 'KOI', category: 'Shopping' });
      expect(boot.data.statements).toHaveLength(1);
      expect(boot.data.statements[0].imported).toBe(2);
    });

    it('links a line someone already entered by hand instead of adding it again', async () => {
      const manual = { id: 'm1', title: 'Gas', amount: 50, category: 'Gas', date: '2026-04-02', isSubscription: false, currency: 'KHR', liters: 12.5 };
      await call({ method: 'PUT', url: '/api/data/expenses/m1', cookie: mom, body: manual });
      const r = await call({
        method: 'POST',
        url: '/api/import/statement',
        cookie: dad,
        body: { statement, expenses: [line('100FT1', 'KOI', 5.7)], links: [{ id: 'm1', ref: '100FT7', details: 'PURCHASE AT LUN SAVAT REF# 100FT7' }] },
      });
      expect(r.body).toMatchObject({ added: 1 });
      const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
      expect(expenses).toHaveLength(2);
      // The hand-entered refill keeps its litres and riel, and now carries the bank's reference.
      expect(expenses.find((e: any) => e.id === 'm1')).toMatchObject({ title: 'Gas', amount: 50, liters: 12.5, currency: 'KHR', ref: '100FT7' });
    });

    it('merges a payment saved twice, keeping the hand-entered record', async () => {
      await post(dad, [line('100FT3', 'Total Santhormuk', 20, 'Gas')]);
      const manual = { id: 'm2', title: 'Fuel', amount: 20, category: 'Gas', date: '2026-04-01', isSubscription: false, liters: 16, location: 'Total' };
      await call({ method: 'PUT', url: '/api/data/expenses/m2', cookie: mom, body: manual });
      const merge = (body: object, cookie?: string) => call({ method: 'POST', url: '/api/expenses/merge', cookie, body });
      expect((await merge({ keep: 'm2', remove: 'stmt-100FT3' })).status).toBe(401);
      expect((await merge({ keep: 'm2', remove: 'stmt-100FT3' }, dad)).status).toBe(200);
      const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
      expect(expenses).toEqual([
        expect.objectContaining({ id: 'm2', title: 'Fuel', liters: 16, ref: '100FT3', details: 'PURCHASE AT TOTAL SANTHORMUK REF# 100FT3' }),
      ]);
      // Gone already, or the record to keep is missing: nothing is deleted.
      expect((await merge({ keep: 'm2', remove: 'stmt-100FT3' }, dad)).status).toBe(404);
      expect((await merge({ keep: 'nope', remove: 'm2' }, dad)).status).toBe(404);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toHaveLength(1);
      // Importing the same statement again does not bring the bank copy back: the merged record has its reference.
      expect((await post(mom, [line('100FT3', 'Total Santhormuk', 20, 'Gas')])).body).toMatchObject({ added: 0, skipped: 1 });
    });

    it('saves riel exactly as typed, and takes the bank dollars when the payment is merged', async () => {
      // 85,100៛ is not a whole number of cents at 4,000៛ to the dollar; it must come back as 85,100៛.
      const gas = {
        id: 'r1',
        title: 'Gas',
        amount: 21.28,
        riel: 85_100,
        currency: 'KHR',
        category: 'Gas',
        date: '2026-04-03',
        isSubscription: false,
        liters: 15,
      };
      expect((await call({ method: 'PUT', url: '/api/data/expenses/r1', cookie: mom, body: gas })).status).toBe(200);
      const saved = () => call({ url: '/api/bootstrap', cookie: dad }).then((r) => r.body.data.expenses.find((e: any) => e.id === 'r1'));
      expect(await saved()).toMatchObject({ amount: 21.28, riel: 85_100, currency: 'KHR', liters: 15 });
      // The bank charged $21.20 for it: merging keeps the riel and the litres, and takes the dollars.
      await post(dad, [{ ...line('100FT6', 'Lun Savat', 21.2, 'Gas'), currency: 'KHR', riel: 85_100 }]);
      expect((await call({ method: 'POST', url: '/api/expenses/merge', cookie: dad, body: { keep: 'r1', remove: 'stmt-100FT6' } })).status).toBe(200);
      expect(await saved()).toMatchObject({ amount: 21.2, riel: 85_100, liters: 15, ref: '100FT6' });
      // A dollar entry never keeps a riel figure.
      await call({ method: 'PUT', url: '/api/data/expenses/r1', cookie: mom, body: { ...gas, currency: 'USD', amount: 20 } });
      expect((await saved()).riel).toBeUndefined();
    });

    it('keeps the readings of a utility bill but takes the amount the bank paid', async () => {
      const bill = (id: string) => ({
        id,
        title: 'Aug 2026',
        amount: 81.94,
        category: 'Electricity',
        date: '2026-04-05',
        isSubscription: false,
        currency: 'KHR',
        previousReading: 1000,
        currentReading: 1449,
      });
      // Saved twice: merging keeps the meter readings and the paid amount.
      await post(dad, [line('100FT4', 'EDC App Online Payment', 81.2, 'Electricity')]);
      await call({ method: 'PUT', url: '/api/data/expenses/e1', cookie: mom, body: bill('e1') });
      expect((await call({ method: 'POST', url: '/api/expenses/merge', cookie: dad, body: { keep: 'e1', remove: 'stmt-100FT4' } })).status).toBe(200);
      // Linked during an import: the same.
      await call({ method: 'PUT', url: '/api/data/expenses/e2', cookie: mom, body: { ...bill('e2'), date: '2026-05-05' } });
      await call({
        method: 'POST',
        url: '/api/import/statement',
        cookie: dad,
        body: { statement, expenses: [], links: [{ id: 'e2', ref: '100FT5', details: 'PAYMENT TO EDC REF# 100FT5', amount: 81.2 }] },
      });
      const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
      for (const id of ['e1', 'e2']) {
        expect(expenses.find((e: any) => e.id === id)).toMatchObject({ amount: 81.2, currentReading: 1449, currency: 'KHR' });
      }
      expect(expenses.find((e: any) => e.id === 'stmt-100FT4')).toBeUndefined();
    });

    it('validates every line', async () => {
      expect((await post(dad, [{ ...line('100FT9', 'X', 1), category: 'Nope' }])).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/import/statement', body: { statement, expenses: [] } })).status).toBe(401);
    });
  });
});
