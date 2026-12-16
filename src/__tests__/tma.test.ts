import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The page Telegram opens: launch data in the address fragment, and a session storage that lives as long as the tab. */
const openAt = (hash: string) => {
  const items = new Map<string, string>();
  vi.stubGlobal('window', { location: { hash } });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  });
  return items;
};
const SIGNED = 'query_id=AAHd&user=%7B%22id%22%3A111%7D&auth_date=1700000000&hash=abc123';
const launch = (extra = '') => `#tgWebAppData=${encodeURIComponent(SIGNED)}&tgWebAppVersion=8.0&tgWebAppPlatform=ios${extra}`;

/** A server that answers the sign-in, and records what it was sent. */
const server = (reply: { status: number; body: object }) => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
  });
  return calls;
};

const load = async () => ({ tma: await import('../services/tma'), api: await import('../services/api') });

describe('the Telegram Mini App sign-in', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('knows it was opened from Telegram only when Telegram’s launch data is in the address', async () => {
    openAt('');
    expect((await load()).tma.inMiniApp()).toBe(false);
    openAt('#something=else');
    expect((await load()).tma.inMiniApp()).toBe(false);
    openAt(launch());
    expect((await load()).tma.inMiniApp()).toBe(true);
  });

  it('remembers the launch data for the tab, because moving between screens drops the address fragment', async () => {
    const items = openAt(launch());
    const first = await load();
    expect(first.tma.inMiniApp()).toBe(true);
    expect(items.get('familyflow:tma')).toBe(SIGNED);
    vi.stubGlobal('window', { location: { hash: '' } });
    vi.resetModules();
    expect((await load()).tma.inMiniApp()).toBe(true);
  });

  it('sends the launch data exactly as Telegram signed it (decoded once, not changed) and keeps the token it gets back', async () => {
    openAt(launch());
    const calls = server({ status: 200, body: { user: { username: 'Kosal' }, token: 'tok.en.sig' } });
    const { tma, api } = await load();
    expect(await tma.signInFromTelegram()).toBe(true);
    expect(calls[0].url).toBe('/api/auth/telegram');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ initData: SIGNED });
    expect(api.authToken.get()).toBe('tok.en.sig');
    expect(tma.miniAppRefused()).toBe(false);

    // Every later request carries the token in a header (a frame in Telegram Web does not keep cookies).
    calls.length = 0;
    await api.request('GET', '/bootstrap');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok.en.sig');
  });

  it('signs in once per page load, however many screens ask', async () => {
    openAt(launch());
    const calls = server({ status: 200, body: { user: {}, token: 'tok' } });
    const { tma } = await load();
    await Promise.all([tma.signInFromTelegram(), tma.signInFromTelegram(), tma.signInFromTelegram()]);
    expect(calls).toHaveLength(1);
  });

  it('does not throw when the server refuses (a Telegram account that was never connected): the usual sign-in shows, with a notice', async () => {
    openAt(launch());
    server({ status: 403, body: { error: 'This Telegram account is not connected', code: 'not_connected' } });
    const { tma, api } = await load();
    expect(await tma.signInFromTelegram()).toBe(false);
    expect(tma.miniAppRefused()).toBe(true);
    expect(api.authToken.get()).toBeNull();
  });

  it('does nothing at all outside Telegram: no request, no token, no header', async () => {
    openAt('');
    const calls = server({ status: 200, body: {} });
    const { tma, api } = await load();
    expect(await tma.signInFromTelegram()).toBe(false);
    expect(calls).toHaveLength(0);
    expect(tma.miniAppRefused()).toBe(false);
    await api.request('GET', '/bootstrap');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('forgets the token on sign-out', async () => {
    openAt(launch());
    const calls = server({ status: 200, body: { user: {}, token: 'tok' } });
    const { tma, api } = await load();
    await tma.signInFromTelegram();
    expect(api.authToken.get()).toBe('tok');
    await api.logoutRequest();
    expect(calls.at(-1)?.url).toBe('/api/auth/logout');
    expect(api.authToken.get()).toBeNull();
  });

  it('opens the screen a start parameter names, and the home screen for anything else', async () => {
    openAt(launch('&tgWebAppStartParam=chores'));
    expect((await load()).tma.startRoute()).toBe('/chores');
    openAt(launch('&tgWebAppStartParam=address'));
    expect((await load()).tma.startRoute()).toBe('/household');
    openAt(launch('&tgWebAppStartParam=../../admin'));
    expect((await load()).tma.startRoute()).toBeNull();
    openAt(launch());
    expect((await load()).tma.startRoute()).toBeNull();
  });
});
