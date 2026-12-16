import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedUsers } from '../api/_lib/auth';
import { getDb, setDb } from '../api/_lib/db';
import { decoyHash, hashPassword, needsRehash, targetCost, verifyPassword } from '../api/_lib/password';
import handler from '../api/index';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../shared/passwordRules';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const cookieOf = (r: Captured) => String(r.headers['set-cookie']).split(';')[0];
const signIn = async (username: string, password: string) => call({ method: 'POST', url: '/api/auth/login', body: { username, password } });
const change = (cookie: string, current: string, next: string) => call({ method: 'POST', url: '/api/auth/password', cookie, body: { current, next } });

describe('password rules', () => {
  it('asks for a long password that is not the username', () => {
    expect(passwordProblem('short', 'kosal')).toBe('short');
    expect(passwordProblem('a'.repeat(MIN_PASSWORD_LENGTH - 1))).toBe('short');
    expect(passwordProblem('x'.repeat(201))).toBe('long');
    expect(passwordProblem('my-kosal-password-2026', 'Kosal')).toBe('username');
    expect(passwordProblem('abababababababab')).toBe('repeated');
    expect(passwordProblem('change-me-please')).toBe('common');
    expect(passwordProblem('green-tuk-tuk-over-the-bridge', 'kosal')).toBeNull();
  });

  it('counts characters, so a Khmer passphrase is not penalised for its bytes', () => {
    expect(passwordProblem('ខ្ញុំស្រលាញ់គ្រួសារខ្ញុំ១២៣', 'kosal')).toBeNull();
  });
});

describe('password hashing', () => {
  it('reads the cost from the stored hash, so older hashes keep working', async () => {
    const legacy = await hashPassword('correct-horse-1', 2 ** 10);
    expect(legacy.startsWith('scrypt$1024$')).toBe(true);
    expect(await verifyPassword('correct-horse-1', legacy)).toBe(true);
    expect(await verifyPassword('wrong', legacy)).toBe(false);
    expect(needsRehash(legacy)).toBe(true);
    expect(needsRehash(await hashPassword('x'))).toBe(false);
  });

  it('rejects malformed or out-of-range hashes instead of trying them', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$3$AAAA$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$1073741824$AAAA$AAAA')).toBe(false);
    expect(await verifyPassword('x', decoyHash())).toBe(false);
  });
});

describe('changing a password', () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'Admin', password: 'battery-staple-2' },
    ]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
  });

  it('replaces the password, signs out other devices and keeps this one', async () => {
    const phone = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    const laptop = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    const out = await change(laptop, 'correct-horse-1', 'green-tuk-tuk-over-the-bridge');
    expect(out.status).toBe(200);

    expect((await signIn('Kosal', 'correct-horse-1')).status).toBe(401);
    expect((await signIn('Kosal', 'green-tuk-tuk-over-the-bridge')).status).toBe(200);
    expect((await call({ url: '/api/bootstrap', cookie: phone })).status).toBe(401);
    expect((await call({ url: '/api/bootstrap', cookie: cookieOf(out) })).status).toBe(200);
    const [row] = await getDb().query(`SELECT password_changed_at FROM users WHERE username = 'Kosal'`);
    expect(row.password_changed_at).not.toBeNull();
  });

  it('needs the current password and leaves everything alone when it is wrong', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    const out = await change(cookie, 'not-my-password', 'green-tuk-tuk-over-the-bridge');
    expect(out.status).toBe(403);
    expect((await signIn('Kosal', 'correct-horse-1')).status).toBe(200);
  });

  it('refuses weak or unchanged passwords', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    expect((await change(cookie, 'correct-horse-1', 'short')).body.code).toBe('weak_password');
    expect((await change(cookie, 'correct-horse-1', 'kosal-kosal-kosal-kosal')).body.code).toBe('weak_password');
    expect((await change(cookie, 'correct-horse-1', 'correct-horse-1')).body.code).toBe('same_password');
    const ok = await change(cookie, 'correct-horse-1', 'green-tuk-tuk-over-the-bridge');
    expect(ok.status).toBe(200);
    const again = await change(cookieOf(ok), 'green-tuk-tuk-over-the-bridge', 'green-tuk-tuk-over-the-bridge');
    expect(again.body.code).toBe('same_password');
  });

  it('requires a signed-in person', async () => {
    expect((await change('', 'a', 'b')).status).toBe(401);
  });

  it('stops guessing of the current password', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    let last = 0;
    for (let i = 0; i < 7; i++) last = (await change(cookie, `wrong-${i}`, 'green-tuk-tuk-over-the-bridge')).status;
    expect(last).toBe(429);
    // the right password is refused too while the limit holds
    expect((await change(cookie, 'correct-horse-1', 'green-tuk-tuk-over-the-bridge')).status).toBe(429);
  });

  it('applies the same limit to the destructive admin actions', async () => {
    const cookie = cookieOf(await signIn('Kosal', 'correct-horse-1'));
    let last = 0;
    for (let i = 0; i < 7; i++)
      last = (await call({ method: 'POST', url: '/api/admin/reset', cookie, body: { password: `nope-${i}`, confirm: 'DELETE' } })).status;
    expect(last).toBe(429);
  });

  it('upgrades an older, cheaper hash the first time the person signs in', async () => {
    const legacy = await hashPassword('correct-horse-1', 2 ** 10);
    await getDb().query(`UPDATE users SET password_hash = $1 WHERE username = 'Kosal'`, [legacy]);
    expect((await signIn('Kosal', 'correct-horse-1')).status).toBe(200);
    const [row] = await getDb().query(`SELECT password_hash FROM users WHERE username = 'Kosal'`);
    expect(row.password_hash).not.toBe(legacy);
    expect(row.password_hash.startsWith(`scrypt$${targetCost()}$`)).toBe(true);
    expect((await signIn('Kosal', 'correct-horse-1')).status).toBe(200);
  });
});

describe('accounts from FAMILY_USERS', () => {
  beforeEach(async () => {
    setDb(await memoryDb());
  });

  it('no longer needs a password once the account exists', async () => {
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    await seedUsers(getDb());
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin' }]);
    await expect(seedUsers(getDb())).resolves.toBeUndefined();
    const [row] = await getDb().query(`SELECT password_hash FROM users WHERE username = 'Kosal'`);
    expect(await verifyPassword('correct-horse-1', row.password_hash)).toBe(true);
  });

  it('still needs one to create a new account', async () => {
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Nana', name: 'Grandma', role: 'User' }]);
    await expect(seedUsers(getDb())).rejects.toThrow(/needs a password/);
  });
});
