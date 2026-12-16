import { SignJWT } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import handler from '../api/index';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const cookieOf = (r: Captured) => String(r.headers['set-cookie']).split(';')[0];
const login = async (username: string, password: string) => cookieOf(await call({ method: 'POST', url: '/api/auth/login', body: { username, password } }));

/** A cookie signed like the app's own, so tests can make tokens of any age or without a session version. */
const token = async (claims: { sv?: number; iat?: number; role?: string }) => {
  const jwt = new SignJWT({ name: 'Dad', role: claims.role ?? 'Admin', ...(claims.sv === undefined ? {} : { sv: claims.sv }) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('Kosal')
    .setIssuedAt(claims.iat)
    .setExpirationTime('14d');
  return `ff_session=${await jwt.sign(new TextEncoder().encode(process.env.SESSION_SECRET))}`;
};

describe('sessions', () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('signs in and reads data with the cookie', async () => {
    const cookie = await login('Kosal', 'correct-horse-1');
    expect((await call({ url: '/api/bootstrap', cookie })).status).toBe(200);
  });

  it('sign out everywhere ends the other devices but keeps this one', async () => {
    const phone = await login('Kosal', 'correct-horse-1');
    const laptop = await login('Kosal', 'correct-horse-1');
    expect((await call({ url: '/api/bootstrap', cookie: phone })).status).toBe(200);

    const out = await call({ method: 'POST', url: '/api/auth/logout-all', cookie: laptop });
    expect(out.status).toBe(200);
    const laptopAfter = cookieOf(out);

    // Another server instance only notices once its 30 s cache expires.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31_000);
    expect((await call({ url: '/api/bootstrap', cookie: phone })).status).toBe(401);
    expect((await call({ url: '/api/bootstrap', cookie: laptop })).status).toBe(401);
    expect((await call({ url: '/api/bootstrap', cookie: laptopAfter })).status).toBe(200);
  });

  it('takes effect straight away on the instance that handled the request', async () => {
    const phone = await login('Kosal', 'correct-horse-1');
    const laptop = await login('Kosal', 'correct-horse-1');
    await call({ method: 'POST', url: '/api/auth/logout-all', cookie: laptop });
    expect((await call({ url: '/api/bootstrap', cookie: phone })).status).toBe(401);
  });

  it('does not touch other people’s sessions', async () => {
    const dad = await login('Kosal', 'correct-horse-1');
    const mom = await login('Chanthy', 'battery-staple-2');
    await call({ method: 'POST', url: '/api/auth/logout-all', cookie: dad });
    expect((await call({ url: '/api/bootstrap', cookie: mom })).status).toBe(200);
  });

  it('rejects a cookie once its account is gone', async () => {
    const cookie = await login('Chanthy', 'battery-staple-2');
    expect((await call({ url: '/api/bootstrap', cookie })).status).toBe(200);
    await getDb().query(`DELETE FROM users WHERE username = 'Chanthy'`);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31_000);
    expect((await call({ url: '/api/data/expenses/x', method: 'DELETE', cookie })).status).toBe(401);
  });

  it('takes the role from the database, not from the cookie', async () => {
    const cookie = await login('Kosal', 'correct-horse-1');
    expect((await call({ url: '/api/admin/copy-old', cookie })).status).not.toBe(403);
    await getDb().query(`UPDATE users SET role = 'User' WHERE username = 'Kosal'`);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31_000);
    expect((await call({ url: '/api/admin/copy-old', cookie })).status).toBe(403);
    expect((await call({ url: '/api/bootstrap', cookie })).body.user.role).toBe('User');
  });

  it('keeps cookies issued before session versions existed working (version 1)', async () => {
    expect((await call({ url: '/api/bootstrap', cookie: await token({}) })).status).toBe(200);
  });

  it('rejects a cookie for another session version', async () => {
    expect((await call({ url: '/api/bootstrap', cookie: await token({ sv: 7 }) })).status).toBe(401);
  });

  it('renews a cookie a few days old, but not a fresh one', async () => {
    const now = Math.floor(Date.now() / 1000);
    const fresh = await call({ url: '/api/bootstrap', cookie: await token({ sv: 1, iat: now - 60 }) });
    expect(fresh.headers['set-cookie']).toBeUndefined();
    const old = await call({ url: '/api/bootstrap', cookie: await token({ sv: 1, iat: now - 5 * 86_400 }) });
    expect(old.status).toBe(200);
    expect(String(old.headers['set-cookie'])).toMatch(/ff_session=.+Max-Age=1209600/);
  });
});

describe('the family data is revalidated, not re-sent', () => {
  beforeEach(async () => {
    setDb(await memoryDb());
  });
  const get = (cookie: string, etag?: string) => call({ url: '/api/bootstrap', cookie, ...(etag ? { headers: { 'if-none-match': etag } } : {}) });

  it('answers 304 with no body when nothing changed, and the full data when something did', async () => {
    const cookie = await login('Kosal', 'correct-horse-1');
    const first = await get(cookie);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(first.headers.vary).toBe('Cookie');
    const etag = first.headers.etag;
    expect(etag).toMatch(/^W\/"/);

    const same = await get(cookie, etag);
    expect(same.status).toBe(304);
    expect(same.body).toBe('');

    await call({
      method: 'PUT',
      url: '/api/data/growth/g1',
      cookie,
      body: { id: 'g1', date: '2026-10-01', ageMonths: 30, heightCm: 90, weightKg: 13, headCircumferenceCm: 48 },
    });
    const changed = await get(cookie, etag);
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
    expect(changed.body.data.growth).toHaveLength(1);
  });

  it('never answers 304 (or any data) to someone who is signed out, even with a matching tag', async () => {
    const cookie = await login('Kosal', 'correct-horse-1');
    const etag = (await get(cookie)).headers.etag;
    const out = await get('', etag);
    expect(out.status).toBe(401);
    expect(out.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(out.body)).not.toContain('Kosal');
  });
});
