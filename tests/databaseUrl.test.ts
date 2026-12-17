import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { databaseName, databaseUrl } from '../api/_lib/db';

// Built at run time from a random value, so the repo holds nothing shaped like a real credential.
const HOST = 'ep-test-pooler.c-5.ap-southeast-1.aws.neon.tech';
const SECRET = randomUUID();
const conn = (user: string, secret = '') => {
  const u = new URL(`postgresql://${HOST}/neondb?sslmode=require&channel_binding=require`);
  u.username = user;
  u.password = secret;
  return u.toString();
};
const FULL = conn('neondb_owner', SECRET);
const BARE = conn('neondb_owner');
const env = {};
const envWith = (name: string, value: string) => Object.fromEntries([[name, value]]);

describe('databaseUrl', () => {
  it('keeps a complete connection string as it is', () => {
    expect(databaseUrl(FULL, env)).toBe(FULL);
  });

  it('cleans up what a pasted value often carries', () => {
    for (const pasted of [`  ${FULL}\n`, `'${FULL}'`, `"${FULL}"`, `psql '${FULL}'`, `DATABASE_URL=${FULL}`, `DATABASE_URL="${FULL}"`]) {
      expect(databaseUrl(pasted, env)).toBe(FULL);
    }
  });

  it('says the variable is missing when it is empty', () => {
    expect(() => databaseUrl(undefined, env)).toThrow(/DATABASE_URL is not set/);
    expect(() => databaseUrl('  ', env)).toThrow(/DATABASE_URL is not set/);
  });

  it('says what is wrong with a value that is not a Postgres URL', () => {
    expect(() => databaseUrl('neondb_owner', env)).toThrow(/not a connection string/);
    expect(() => databaseUrl(`https://${HOST}/neondb`, env)).toThrow(/must start with postgresql/);
  });

  it('names a missing password instead of failing later as an unreachable database', () => {
    expect(() => databaseUrl(BARE, env)).toThrow(/has no password/);
    expect(() => databaseUrl(BARE.replace('neondb_owner@', 'neondb_owner:@'), env)).toThrow(/has no password/);
  });

  it('takes the password from PGPASSWORD or POSTGRES_PASSWORD when the URL has none', () => {
    expect(databaseUrl(BARE, envWith('PGPASSWORD', SECRET))).toBe(FULL);
    expect(databaseUrl(BARE, envWith('POSTGRES_PASSWORD', SECRET))).toBe(FULL);
    expect(databaseUrl(FULL, envWith('PGPASSWORD', randomUUID()))).toBe(FULL);
  });
});

describe('databaseName', () => {
  it('reads the name without needing a password, and falls back to neondb', () => {
    expect(databaseName(conn('neondb_owner'))).toBe('neondb');
    expect(databaseName(`'postgresql://${HOST}/family_app'`)).toBe('family_app');
    expect(databaseName('not a url')).toBe('neondb');
    expect(databaseName(undefined)).toBe('neondb');
  });
});
