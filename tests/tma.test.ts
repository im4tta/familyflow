import { createHmac } from 'node:crypto';
import { isValid } from '@tma.js/init-data-node';
import { describe, expect, it } from 'vitest';
import { InitDataError, validateInitData } from '../api/_lib/tma';
import { initDataFor } from './fakeTelegram';

const TOKEN = '123:test-token';
const NOW = Date.parse('2026-10-16T12:00:00Z');
const signedAt = (iso: string, id = 777) => initDataFor(id, { authDate: new Date(iso) });

const reason = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof InitDataError ? e.reason : `other: ${e}`;
  }
};

/** Re-signs a query string after changing it, the way Telegram would (to test the rules that come after the signature). */
const resign = (params: URLSearchParams, token = TOKEN) => {
  params.delete('hash');
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', key).update(check).digest('hex'));
  return params.toString();
};

describe('Telegram Mini App launch data', () => {
  it('accepts what an independent implementation signs, and says who opened the app', () => {
    const raw = initDataFor(777, { authDate: new Date(NOW - 60_000), startParam: 'chores' });
    // The independent library agrees it is valid: the two implementations read the rule the same way.
    // (Its own 24-hour expiry is switched off: the fixture's clock is fixed, the library's is the real one.)
    expect(isValid(raw, TOKEN, { expiresIn: 0 })).toBe(true);
    const data = validateInitData(raw, TOKEN, { now: NOW });
    expect(data.user).toMatchObject({ id: 777, first_name: 'Tester', language_code: 'km' });
    expect(data.authDate).toBe(Math.floor((NOW - 60_000) / 1000));
    expect(data.startParam).toBe('chores');
  });

  it('is accepted by the other implementation when it is what we check: a hand-made signature agrees too', () => {
    const params = new URLSearchParams({ auth_date: String(Math.floor(NOW / 1000)), user: JSON.stringify({ id: 42, first_name: 'Mom' }), query_id: 'AAH1' });
    const raw = resign(params);
    expect(isValid(raw, TOKEN, { expiresIn: 0 })).toBe(true);
    expect(validateInitData(raw, TOKEN, { now: NOW }).user.id).toBe(42);
  });

  it('refuses a signature made with another bot’s token', () => {
    expect(reason(() => validateInitData(initDataFor(777, { token: '999:other-token', authDate: new Date(NOW) }), TOKEN, { now: NOW }))).toBe('signature');
  });

  it('refuses anything that was changed after it was signed', () => {
    const raw = initDataFor(777, { authDate: new Date(NOW) });
    // Someone else's id in place of the signed one: the attack this check exists for.
    const swapped = raw.replace(encodeURIComponent('"id":777'), encodeURIComponent('"id":1'));
    expect(swapped).not.toBe(raw);
    expect(reason(() => validateInitData(swapped, TOKEN, { now: NOW }))).toBe('signature');
    // A later date to make old data look fresh.
    const params = new URLSearchParams(raw);
    params.set('auth_date', String(Math.floor(NOW / 1000) + 5));
    expect(reason(() => validateInitData(params.toString(), TOKEN, { now: NOW }))).toBe('signature');
    // A field added.
    expect(reason(() => validateInitData(`${raw}&extra=1`, TOKEN, { now: NOW }))).toBe('signature');
    // A field removed.
    const fewer = new URLSearchParams(raw);
    fewer.delete('query_id');
    expect(reason(() => validateInitData(fewer.toString(), TOKEN, { now: NOW }))).toBe('signature');
  });

  it('refuses a missing, short or non-hex hash', () => {
    const params = new URLSearchParams(initDataFor(777, { authDate: new Date(NOW) }));
    params.delete('hash');
    expect(reason(() => validateInitData(params.toString(), TOKEN, { now: NOW }))).toBe('missing');
    for (const bad of ['', 'abc', 'z'.repeat(64), 'A'.repeat(64), '0'.repeat(63)]) {
      params.set('hash', bad);
      expect(reason(() => validateInitData(params.toString(), TOKEN, { now: NOW }))).toBe(bad === '' ? 'missing' : 'malformed');
    }
    expect(reason(() => validateInitData('', TOKEN))).toBe('missing');
    expect(reason(() => validateInitData('not a query string', TOKEN))).toBe('missing');
  });

  it('refuses the same field twice (the attacker would choose which copy is read)', () => {
    const raw = initDataFor(777, { authDate: new Date(NOW) });
    const user = new URLSearchParams(raw).get('user') as string;
    expect(reason(() => validateInitData(`${raw}&user=${encodeURIComponent(user)}`, TOKEN, { now: NOW }))).toBe('malformed');
  });

  it('refuses data that is too old, and data from the future, even when correctly signed', () => {
    expect(reason(() => validateInitData(signedAt('2026-10-16T10:59:00Z'), TOKEN, { now: NOW }))).toBe('expired'); // 61 minutes
    expect(reason(() => validateInitData(signedAt('2026-10-16T11:01:00Z'), TOKEN, { now: NOW }))).toBeNull(); // 59 minutes
    expect(reason(() => validateInitData(signedAt('2026-10-16T12:10:00Z'), TOKEN, { now: NOW }))).toBe('future');
    expect(reason(() => validateInitData(signedAt('2026-10-16T12:02:00Z'), TOKEN, { now: NOW }))).toBeNull(); // a clock 2 minutes fast
    expect(reason(() => validateInitData(signedAt('2026-10-16T10:00:00Z'), TOKEN, { now: NOW, maxAgeSeconds: 24 * 3600 }))).toBeNull();
  });

  it('refuses correctly signed data that has no usable user or date', () => {
    const base = () => new URLSearchParams({ auth_date: String(Math.floor(NOW / 1000)), user: JSON.stringify({ id: 5 }) });
    const check = (mutate: (p: URLSearchParams) => void) => {
      const p = base();
      mutate(p);
      return reason(() => validateInitData(resign(p), TOKEN, { now: NOW }));
    };
    expect(check(() => {})).toBeNull();
    expect(check((p) => p.delete('user'))).toBe('malformed');
    expect(check((p) => p.set('user', 'not json'))).toBe('malformed');
    expect(check((p) => p.set('user', JSON.stringify({ id: 'five' })))).toBe('malformed');
    expect(check((p) => p.set('user', JSON.stringify({ id: -5 })))).toBe('malformed');
    expect(check((p) => p.set('user', JSON.stringify({ id: 1.5 })))).toBe('malformed');
    expect(check((p) => p.delete('auth_date'))).toBe('malformed');
    expect(check((p) => p.set('auth_date', 'yesterday'))).toBe('malformed');
    expect(check((p) => p.set('auth_date', '0'))).toBe('malformed');
  });
});
