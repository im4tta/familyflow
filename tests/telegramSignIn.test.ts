import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { button, call, connectChat, installFakeTelegram, labels, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

const DAD = 111;
const STRANGER = 999;

describe('signing in on a browser with Telegram', () => {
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
    const dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD);
    await setLanguage(dad, 'en');
    out.length = 0;
  });

  const start = async () => {
    const r = await call({ method: 'POST', url: '/api/auth/telegram/start' });
    expect(r.status).toBe(200);
    const id = /start=login_([\w-]+)$/.exec(r.body.url)?.[1] as string;
    return { secret: r.body.secret as string, id };
  };
  const edited = () => JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}').text;
  const poll = (secret: string) => call({ method: 'POST', url: '/api/auth/telegram/poll', body: { secret } });

  it('waits until Yes is tapped in the connected chat, then signs that browser in once, as that account', async () => {
    const { secret, id } = await start();
    expect((await poll(secret)).body).toEqual({ pending: true });
    await say(DAD, `/start login_${id}`);
    expect(last()?.text).toMatch(/^🔐 Sign in to FamilyFlow on a browser\?/);
    expect(labels()).toEqual(['✅ Yes, sign me in', '✖️ No']);
    await tap(button('✅ Yes, sign me in'));
    expect(edited()).toBe('✅ Signed in. Go back to the browser.');
    const signedIn = await poll(secret);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.user).toMatchObject({ username: 'Kosal', name: 'Dad' });
    expect(String(signedIn.headers['set-cookie'])).toMatch(/=/);
    // Once only.
    expect((await poll(secret)).status).toBe(410);
    // The session works.
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0];
    expect((await call({ url: '/api/members', cookie })).status).toBe(200);
    expect((await call({ url: '/api/members' })).status).toBe(401);
  });

  it('No, a chat that is not connected, an unknown secret, or a request that is too old: no sign-in', async () => {
    const a = await start();
    await say(DAD, `/start login_${a.id}`);
    await tap(button('✖️ No'));
    expect(edited()).toBe('✖️ Not signed in.');
    expect((await poll(a.secret)).status).toBe(410);

    const b = await start();
    out.length = 0;
    await say(STRANGER, `/start login_${b.id}`);
    expect(labels()).toEqual([]);
    expect(last()?.chatId).toBe(STRANGER);
    expect((await poll(b.secret)).body).toEqual({ pending: true });

    expect((await poll('x'.repeat(40))).status).toBe(410);

    const c = await start();
    await getDb().query(`UPDATE telegram_sign_ins SET expires_at = now() - interval '1 minute'`);
    await say(DAD, `/start login_${c.id}`);
    expect(last()?.text).toMatch(/expired/);
    expect((await poll(c.secret)).status).toBe(410);
  });
});
