import { afterEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import handler from '../api/index';
import { mkReq, mkRes } from './helpers';

/** A misconfigured deployment must say what is wrong, not show the app's generic "cannot connect" screen. */
const call = async (url: string) => {
  const { res, out } = mkRes();
  await handler(mkReq({ url }), res);
  return out;
};

describe('server configuration errors', () => {
  const saved = process.env.DATABASE_URL;
  afterEach(() => {
    setDb(null);
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  });

  it('names a missing DATABASE_URL', async () => {
    setDb(null);
    delete process.env.DATABASE_URL;
    const r = await call('/api/bootstrap');
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: 'config' });
    expect(r.body.error).toContain('DATABASE_URL');
  });

  it('reports an unreachable database as a database problem', async () => {
    setDb({
      query: async () => {
        throw new Error('password authentication failed for user "neondb_owner"');
      },
      batch: async () => {
        throw new Error('password authentication failed for user "neondb_owner"');
      },
    });
    const r = await call('/api/bootstrap');
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ code: 'database' });
    expect(r.body.error).toContain('DATABASE_URL');
    expect(r.body.error).not.toContain('neondb_owner');
  });
});
