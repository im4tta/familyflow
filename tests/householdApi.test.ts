import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { pruneShares } from '../api/_lib/household';
import handler from '../api/index';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; ip?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  const req = mkReq(o);
  if (o.ip) req.headers['x-forwarded-for'] = o.ip;
  await handler(req, res);
  return out;
};
const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];

const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };
const home = (over: Record<string, unknown> = {}) => ({
  id: 'home',
  label: 'Home',
  primary: true,
  km: { ...blank, houseNo: '12E0', street: '315', commune: 'បឹងកេងកង', district: 'ចំការមន', province: 'ភ្នំពេញ', landmark: 'ជិតផ្សារ' },
  en: { ...blank, houseNo: '12E0', street: '315', commune: 'Boeng Keng Kang', district: 'Chamkar Mon', province: 'Phnom Penh' },
  lat: 11.5564,
  lng: 104.9282,
  phone: '012 345 678',
  contactName: 'Kosal',
  wifiName: 'Home5G',
  wifiPassword: 'secret-pass',
  ...over,
});

describe('household API', () => {
  let dad = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
  });

  const putLocation = (body: unknown, cookie = dad) => call({ method: 'PUT', url: `/api/household/locations/${(body as { id: string }).id}`, cookie, body });
  const get = (cookie = dad) => call({ url: '/api/household', cookie });
  const share = (id: string, body: unknown = { ttlHours: 24, includePhone: true }) =>
    call({ method: 'POST', url: `/api/household/locations/${id}/shares`, cookie: dad, body });

  it('needs a signed-in person, and starts empty', async () => {
    expect((await call({ url: '/api/household' })).status).toBe(401);
    expect((await get()).body).toEqual({ locations: [], contacts: [], shares: [] });
  });

  it('saves an address in both languages with its pin, phone and Wi-Fi, and reads it back', async () => {
    const saved = await putLocation(home());
    expect(saved.status).toBe(200);
    expect(saved.body.locations).toHaveLength(1);
    expect(saved.body.locations[0]).toMatchObject({
      id: 'home',
      label: 'Home',
      primary: true,
      lat: 11.5564,
      lng: 104.9282,
      phone: '012 345 678',
      wifiName: 'Home5G',
      wifiPassword: 'secret-pass',
    });
    expect(saved.body.locations[0].km).toMatchObject({ houseNo: '12E0', commune: 'បឹងកេងកង', landmark: 'ជិតផ្សារ' });
    expect(saved.body.locations[0].en.province).toBe('Phnom Penh');
  });

  it('keeps exactly one primary place: choosing another moves it, and the first place is primary', async () => {
    const first = await putLocation(home({ primary: false }));
    expect(first.body.locations[0].primary).toBe(true);
    await putLocation(home({ id: 'nana', label: "Grandma's house", primary: false, wifiName: undefined, wifiPassword: undefined }));
    let list = (await get()).body.locations;
    expect(list.filter((l: { primary: boolean }) => l.primary).map((l: { id: string }) => l.id)).toEqual(['home']);
    await putLocation(home({ id: 'nana', label: "Grandma's house", primary: true }));
    list = (await get()).body.locations;
    expect(list.map((l: { id: string; primary: boolean }) => [l.id, l.primary])).toEqual([
      ['nana', true],
      ['home', false],
    ]);
    // Deleting the primary place promotes the other one.
    const after = await call({ method: 'DELETE', url: '/api/household/locations/nana', cookie: dad });
    expect(after.body.locations.map((l: { id: string; primary: boolean }) => [l.id, l.primary])).toEqual([['home', true]]);
  });

  it('refuses a pin with only one coordinate, and a coordinate out of range', async () => {
    expect((await putLocation(home({ lng: undefined }))).status).toBe(400);
    expect((await putLocation(home({ lat: 95 }))).status).toBe(400);
    expect((await putLocation(home({ label: '   ' }))).status).toBe(400);
    expect((await putLocation(home({ lat: null, lng: null }))).status).toBe(200);
  });

  it('refuses an id that does not match the address', async () => {
    expect((await call({ method: 'PUT', url: '/api/household/locations/other', cookie: dad, body: home() })).status).toBe(400);
  });

  it('keeps emergency contacts', async () => {
    const c = { id: 'doc', name: 'Dr. Sok', nameKm: 'វេជ្ជបណ្ឌិត សុខ', kind: 'doctor', phone: '012 999 888', note: 'Paediatrician' };
    const saved = await call({ method: 'PUT', url: '/api/household/contacts/doc', cookie: dad, body: c });
    expect(saved.body.contacts).toEqual([{ id: 'doc', name: 'Dr. Sok', nameKm: 'វេជ្ជបណ្ឌិត សុខ', kind: 'doctor', phone: '012 999 888', note: 'Paediatrician' }]);
    expect((await call({ method: 'PUT', url: '/api/household/contacts/x', cookie: dad, body: { ...c, id: 'x', phone: '' } })).status).toBe(400);
    expect((await call({ method: 'PUT', url: '/api/household/contacts/x', cookie: dad, body: { ...c, id: 'x', kind: 'alien' } })).status).toBe(400);
    expect((await call({ method: 'DELETE', url: '/api/household/contacts/doc', cookie: dad })).body.contacts).toEqual([]);
  });

  describe('share links', () => {
    beforeEach(async () => {
      await putLocation(home());
    });

    it('shows the place to someone without an account, without the Wi-Fi password', async () => {
      const made = await share('home');
      expect(made.status).toBe(200);
      const token = made.body.share.token as string;
      expect(token).toMatch(/^[A-Za-z2-9]{10}$/);
      expect(made.body.shares).toHaveLength(1);

      const view = await call({ url: `/api/share/${token}` });
      expect(view.status).toBe(200);
      expect(view.body.location).toMatchObject({ label: 'Home', primary: true, lat: 11.5564, phone: '012 345 678', contactName: 'Kosal' });
      expect(view.body.location.km.commune).toBe('បឹងកេងកង');
      expect(JSON.stringify(view.body)).not.toContain('secret-pass');
      expect(JSON.stringify(view.body)).not.toContain('Home5G');
      expect(view.body.expiresAt).toBeTruthy();
    });

    it('leaves the phone off a link made without it', async () => {
      const token = (await share('home', { ttlHours: 24, includePhone: false })).body.share.token;
      const view = (await call({ url: `/api/share/${token}` })).body.location;
      expect(view).not.toHaveProperty('phone');
      expect(view).not.toHaveProperty('contactName');
    });

    it('lets a link last until it is stopped', async () => {
      const made = await share('home', { ttlHours: null, includePhone: true });
      expect(made.body.share.expiresAt).toBeNull();
      expect((await call({ url: `/api/share/${made.body.share.token}` })).status).toBe(200);
    });

    it('stops working when it is stopped, and when it expires', async () => {
      const token = (await share('home')).body.share.token;
      const stopped = await call({ method: 'DELETE', url: `/api/household/shares/${token}`, cookie: dad });
      expect(stopped.body.shares).toEqual([]);
      expect((await call({ url: `/api/share/${token}` })).status).toBe(404);

      const old = (await share('home')).body.share.token;
      await getDb().query(`UPDATE household_shares SET expires_at = now() - interval '1 minute' WHERE token = $1`, [old]);
      const expired = await call({ url: `/api/share/${old}` });
      expect(expired.status).toBe(410);
      expect(expired.body.code).toBe('expired');
      // Expired links are not listed to the family either.
      expect((await get()).body.shares).toEqual([]);
    });

    it('only accepts the known lifetimes, and a place that exists', async () => {
      expect((await share('home', { ttlHours: 5, includePhone: true })).status).toBe(400);
      expect((await share('home', { includePhone: true })).status).toBe(400);
      expect((await share('nowhere')).status).toBe(404);
    });

    it('is removed with its place', async () => {
      const token = (await share('home')).body.share.token;
      await call({ method: 'DELETE', url: '/api/household/locations/home', cookie: dad });
      expect((await call({ url: `/api/share/${token}` })).status).toBe(404);
    });

    it('slows down someone guessing tokens', async () => {
      const ip = '198.51.100.7';
      let last = 0;
      for (let i = 0; i < 125; i++) last = (await call({ url: '/api/share/AAAAAAAAAA', ip })).status;
      expect(last).toBe(429);
      // Another address is not affected.
      expect((await call({ url: '/api/share/AAAAAAAAAA', ip: '198.51.100.8' })).status).toBe(404);
    });

    it('sweeps links that ended a week ago', async () => {
      const db = getDb();
      const keep = (await share('home')).body.share.token;
      const gone = (await share('home')).body.share.token;
      await db.query(`UPDATE household_shares SET expires_at = now() - interval '8 days' WHERE token = $1`, [gone]);
      await pruneShares(db);
      expect((await db.query(`SELECT token FROM household_shares`)).map((r) => r.token)).toEqual([keep]);
    });
  });
});
