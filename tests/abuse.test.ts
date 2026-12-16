import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import handler from '../api/index';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const cookieOf = (r: Captured) => String(r.headers['set-cookie']).split(';')[0];
const from = (ip: string) => ({ 'x-forwarded-for': ip });
const signIn = (username: string, password: string, ip = '203.0.113.9') =>
  call({ method: 'POST', url: '/api/auth/login', body: { username, password }, headers: from(ip) });

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(48);
  process.env.FAMILY_USERS = JSON.stringify([
    { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
    { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
  ]);
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
});
beforeEach(async () => {
  setDb(await memoryDb());
});

describe('rate limits', () => {
  it('stops many addresses guessing one account, without touching the others', async () => {
    let last = 0;
    for (let i = 0; i < 30; i++) last = (await signIn('Chanthy', `wrong-${i}`, `198.51.100.${i}`)).status;
    expect(last).toBe(401); // thirty wrong passwords are answered normally...
    const blocked = await signIn('Chanthy', 'battery-staple-2', '198.51.100.200');
    expect(blocked.status).toBe(429); // ...then the account waits, even for the right password (passkeys still work)
    expect((await signIn('Kosal', 'correct-horse-1', '198.51.100.200')).status).toBe(200);
  });

  it('limits passkey challenges per address', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await call({ method: 'POST', url: '/api/auth/passkey/login/options', headers: from('192.0.2.50') })).status;
    expect(last).toBe(429);
    expect((await call({ method: 'POST', url: '/api/auth/passkey/login/options', headers: from('192.0.2.51') })).status).toBe(200);
  });

  it('caps photo scans per person per day', async () => {
    const cookie = cookieOf(await signIn('Chanthy', 'battery-staple-2'));
    let last = 0;
    for (let i = 0; i < 41; i++)
      last = (await call({ method: 'POST', url: '/api/scan/water', cookie, body: { dataUrl: 'data:image/jpeg;base64,QUJD' } })).status;
    expect(last).toBe(429);
  });

  it('lets only an admin run the AI check, and only a few times an hour', async () => {
    const mom = cookieOf(await signIn('Chanthy', 'battery-staple-2'));
    const dad = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    expect((await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: mom })).status).toBe(403);
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad })).status;
    expect(last).toBe(429);
  });
});

describe('what a write may contain', () => {
  let cookie = '';
  beforeEach(async () => {
    cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
  });
  const visit = (over: object) => ({ id: 'h1', type: 'Visit', title: 'Check-up', date: '2026-10-01', status: 'Scheduled', ...over });
  const put = (body: object) => call({ method: 'PUT', url: '/api/data/health/h1', cookie, body });

  it('accepts real dates and empty optional ones', async () => {
    expect((await put(visit({}))).status).toBe(200);
    expect((await put(visit({ endDate: '', nextDueDate: null }))).status).toBe(200);
    expect((await put(visit({ date: '2028-02-29' }))).status).toBe(200);
  });

  it('refuses dates that are not days', async () => {
    for (const date of ['banana', '2026-02-30', '2026-13-01', '10/01/2026', '2026-1-5', '']) expect((await put(visit({ date }))).status, date).toBe(400);
    expect((await put(visit({ nextDueDate: 'soon' }))).status).toBe(400);
  });
});

describe('cookies and origins', () => {
  it('treats a malformed cookie as signed out, not as a crash', async () => {
    const r = await call({ url: '/api/bootstrap', cookie: 'ff_session=%E0%A4%A; other=%' });
    expect(r.status).toBe(401);
  });

  it('refuses writes from another site, a malformed origin and the string "null"', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    for (const origin of ['https://evil.example', 'null', 'not a url'])
      expect((await call({ method: 'PUT', url: '/api/settings', cookie, headers: { origin }, body: {} })).status, origin).toBe(403);
    expect((await call({ method: 'PUT', url: '/api/settings', cookie, headers: { 'sec-fetch-site': 'cross-site' }, body: {} })).status).toBe(403);
  });

  it('refuses a write that carries the session cookie but no origin (a browser always sends one)', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    expect((await call({ method: 'PUT', url: '/api/settings', cookie, headers: { origin: '' }, body: {} })).status).toBe(403);
  });

  it('still lets a caller with no cookie and no origin through (Telegram calls the webhook that way)', async () => {
    const r = await call({ method: 'POST', url: '/api/telegram/webhook', headers: { origin: '' }, body: {} });
    expect(r.status).not.toBe(403);
  });

  it('allows the app itself', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    expect((await call({ url: '/api/bootstrap', cookie })).status).toBe(200);
    const same = await call({ method: 'POST', url: '/api/auth/logout-all', cookie, headers: { 'sec-fetch-site': 'same-origin' } });
    expect(same.status).toBe(200);
  });
});
