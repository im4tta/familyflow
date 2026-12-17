import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantProvider } from '../api/_lib/aiProvider';
import { setDb } from '../api/_lib/db';
import { readFile, storeFile, sweepStoredFiles } from '../api/_lib/fileStore';
import { forgetNeonCatalog, pickNeonModel } from '../api/_lib/neonAi';
import { call, login } from './fakeTelegram';
import { memoryDb } from './helpers';

// Throwaway passwords, new on every run.
const DAD_PW = randomUUID();
const MOM_PW = randomUUID();

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

/**
 * The Neon services (neon.ts): the AI Gateway, Neon Auth, Object Storage and Realtime, each against a stand-in for Neon
 * reached through fetch, the way the server reaches the real ones.
 */

const GATEWAY = 'https://br-test-api.ai.example.neon.tech';
const AUTH = 'https://ep-test.neonauth.example.neon.tech';
const STORAGE = 'https://br-test.storage.example.neon.tech';

type Handler = (url: URL, init: { method: string; headers: Headers; body?: ArrayBuffer }) => Response | Promise<Response>;
const routes = new Map<string, Handler>();
const realFetch = globalThis.fetch;

const NEON_ENV = [
  'NEON_AI_GATEWAY_TOKEN',
  'NEON_AI_GATEWAY_BASE_URL',
  'NEON_AI_MODEL',
  'NEON_AUTH_BASE_URL',
  'NEON_AUTH_JWKS_URL',
  'AWS_ENDPOINT_URL_S3',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_REGION',
  'STORAGE_ENDPOINT',
  'NEON_REALTIME_URL',
  'NEON_REALTIME_SECRET',
  'GEMINI_API_KEY',
  'ANTHROPIC_API_KEY',
];
const saved = Object.fromEntries(NEON_ENV.map((k) => [k, process.env[k]]));

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(48);
  process.env.FAMILY_USERS = JSON.stringify([
    { username: 'Kosal', name: 'Dad', role: 'Admin', password: DAD_PW },
    { username: 'Chanthy', name: 'Mom', role: 'Admin', password: MOM_PW },
  ]);
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const handler = routes.get(url.origin);
    if (!handler) return realFetch(input as string, init);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
    return handler(url, { method: req.method, headers: req.headers, body });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
beforeEach(async () => {
  for (const k of NEON_ENV) delete process.env[k];
  routes.clear();
  setDb(await memoryDb());
});

describe('AI Gateway', () => {
  const catalog = (models: { id: string; enabled: boolean }[]) =>
    Response.json({ data: models.map((m) => ({ ...m, unavailable_reason: m.enabled ? undefined : 'paid_plan_required' })) });

  beforeEach(() => {
    forgetNeonCatalog();
    process.env.NEON_AI_GATEWAY_TOKEN = 'neon-token';
    process.env.NEON_AI_GATEWAY_BASE_URL = `${GATEWAY}/`;
  });

  it('is used when no Claude or Gemini key is set, and a key set on purpose wins over it', () => {
    expect(assistantProvider()).toBe('neon');
    process.env.GEMINI_API_KEY = 'g';
    expect(assistantProvider()).toBe('gemini');
    process.env.ANTHROPIC_API_KEY = 'a';
    expect(assistantProvider()).toBe('claude');
  });

  it('picks NEON_AI_MODEL, else the first enabled preferred model, else any enabled chat model', () => {
    const models = [
      { id: 'bge-large-en', enabled: true },
      { id: 'glm-5-4', enabled: true },
      { id: 'claude-haiku-4-5', enabled: false },
    ];
    expect(pickNeonModel(models, 'my-model')).toBe('my-model');
    expect(pickNeonModel(models, undefined)).toBe('glm-5-4');
    expect(
      pickNeonModel(
        [
          { id: 'bge-large-en', enabled: true },
          { id: 'odd-model', enabled: true },
        ],
        undefined,
      ),
    ).toBe('odd-model');
  });

  it('says plainly when the account has no AI credits yet', () => {
    expect(() => pickNeonModel([{ id: 'glm-5-4', enabled: false, unavailable_reason: 'paid_plan_required' }], undefined)).toThrow(
      expect.objectContaining({ message: 'unavailable', detail: expect.stringContaining('no AI credits') }),
    );
  });

  it('runs the assistant over chat completions with the app’s tools, and the admin check names the model', async () => {
    const asked: { model: string; tools?: unknown[]; messages: { role: string }[]; auth: string | null }[] = [];
    const answers = [
      { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'upcoming', arguments: '{"days":7}' } }] },
      { content: 'Nothing is coming up this week.' },
      { content: 'ok' },
    ];
    routes.set(GATEWAY, (url, init) => {
      expect(init.headers.get('authorization')).toBe('Bearer neon-token');
      if (url.pathname === '/v1/models') return catalog([{ id: 'glm-5-4', enabled: true }]);
      expect(url.pathname).toBe('/v1/chat/completions');
      const body = JSON.parse(new TextDecoder().decode(init.body));
      asked.push({ model: body.model, tools: body.tools, messages: body.messages, auth: init.headers.get('authorization') });
      return Response.json({ choices: [{ message: answers.shift(), finish_reason: 'stop' }] });
    });
    const dad = await login('Kosal', DAD_PW);
    const r = await call({ method: 'POST', url: '/api/ask', cookie: dad, body: { text: 'What is coming up?' } });
    expect(r.status).toBe(200);
    expect(r.body.reply).toBe('Nothing is coming up this week.');
    expect(asked[0].model).toBe('glm-5-4');
    expect(asked[0].tools?.length).toBeGreaterThan(5);
    // The tool's answer went back to the model as a `tool` message.
    expect(asked[1].messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);

    const check = await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad });
    expect(check.body).toMatchObject({ ok: true, provider: 'neon', model: 'glm-5-4' });
  });

  it('reports a 403 from the gateway as "unavailable", not as a crash', async () => {
    routes.set(GATEWAY, (url) =>
      url.pathname === '/v1/models'
        ? catalog([{ id: 'glm-5-4', enabled: true }])
        : Response.json({ error: { message: 'x', unavailable_reason: 'paid_plan_required' } }, { status: 403 }),
    );
    const dad = await login('Kosal', DAD_PW);
    const check = await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad });
    expect(check.body).toMatchObject({ ok: false, provider: 'neon', problem: 'unavailable' });
    expect(check.body.detail).toContain('no AI credits');
  });
});

describe('Neon Auth (email sign-in)', () => {
  let sign: (claims: Record<string, unknown>, opts?: { issuer?: string; expires?: string }) => Promise<string>;
  let jwks: Handler = () => new Response(null, { status: 500 });

  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'EdDSA' };
    sign = (claims, opts = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'EdDSA', kid: 'k1' })
        .setIssuer(opts.issuer ?? AUTH)
        .setAudience(AUTH)
        .setIssuedAt()
        .setExpirationTime(opts.expires ?? '15m')
        .sign(privateKey);
    jwks = () => Response.json({ keys: [jwk] });
  });
  beforeEach(() => {
    process.env.NEON_AUTH_BASE_URL = `${AUTH}/neondb/auth`;
    process.env.NEON_AUTH_JWKS_URL = `${AUTH}/neondb/auth/.well-known/jwks.json`;
    routes.set(AUTH, jwks);
  });

  const signIn = (token: string) => call({ method: 'POST', url: '/api/auth/neon', body: { token } });

  it('tells the sign-in screen where Neon Auth is, and nothing when it is not set up', async () => {
    expect((await call({ url: '/api/auth/neon/config' })).body).toEqual({ url: `${AUTH}/neondb/auth` });
    delete process.env.NEON_AUTH_BASE_URL;
    expect((await call({ url: '/api/auth/neon/config' })).body).toEqual({ url: null });
  });

  it('signs in only a login its owner linked while signed in, never by email alone', async () => {
    const token = await sign({ sub: 'user-1', email: 'kosal@example.com' });
    const before = await signIn(token);
    expect(before.status).toBe(403);
    expect(before.body.code).toBe('neon_auth_not_linked');

    const dad = await login('Kosal', DAD_PW);
    const linked = await call({ method: 'POST', url: '/api/auth/neon/link', cookie: dad, body: { token } });
    expect(linked.body).toEqual({ linked: 'kosal@example.com' });

    const after = await signIn(await sign({ sub: 'user-1', email: 'kosal@example.com' }));
    expect(after.status).toBe(200);
    expect(after.body.user).toMatchObject({ username: 'Kosal', role: 'Admin' });
    expect(String(after.headers['set-cookie'])).toContain('ff_session=');

    // The same Neon Auth login cannot be linked to a second account.
    const mom = await login('Chanthy', MOM_PW);
    const taken = await call({ method: 'POST', url: '/api/auth/neon/link', cookie: mom, body: { token: await sign({ sub: 'user-1' }) } });
    expect(taken.status).toBe(409);

    // Unlinked: it no longer signs in.
    await call({ method: 'DELETE', url: '/api/auth/neon/link', cookie: dad });
    expect((await signIn(await sign({ sub: 'user-1' }))).status).toBe(403);
  });

  it('refuses a token from another issuer, an expired one and a forged one', async () => {
    const dad = await login('Kosal', DAD_PW);
    await call({ method: 'POST', url: '/api/auth/neon/link', cookie: dad, body: { token: await sign({ sub: 'user-2' }) } });
    expect((await signIn(await sign({ sub: 'user-2' }, { issuer: 'https://evil.example' }))).status).toBe(401);
    expect((await signIn(await sign({ sub: 'user-2' }, { expires: '-1m' }))).status).toBe(401);
    const good = await sign({ sub: 'user-2' });
    expect((await signIn(`${good.slice(0, -6)}AAAAAA`)).status).toBe(401);
    expect((await signIn(good)).status).toBe(200);
  });
});

describe('Object Storage', () => {
  const objects = new Map<string, { bytes: Uint8Array; type: string; at: Date }>();
  beforeEach(() => {
    objects.clear();
    process.env.AWS_ENDPOINT_URL_S3 = STORAGE;
    process.env.AWS_ACCESS_KEY_ID = 'id';
    process.env.AWS_SECRET_ACCESS_KEY = 'secret';
    process.env.AWS_REGION = 'ap-southeast-1';
    routes.set(STORAGE, (url, init) => {
      expect(init.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=id\//);
      // Path-style: /<bucket>/<key>
      const [, bucket, ...rest] = url.pathname.split('/');
      expect(bucket).toBe('uploads');
      const key = decodeURIComponent(rest.join('/'));
      if (init.method === 'PUT') {
        objects.set(key, { bytes: new Uint8Array(init.body ?? new ArrayBuffer(0)), type: init.headers.get('content-type') ?? '', at: new Date(0) });
        return new Response(null, { status: 200 });
      }
      if (init.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const items = [...objects.entries()].map(
          ([k, o]) => `<Contents><Key>${k}</Key><LastModified>${o.at.toISOString()}</LastModified><Size>${o.bytes.length}</Size></Contents>`,
        );
        return new Response(`<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`, {
          headers: { 'content-type': 'application/xml' },
        });
      }
      if (init.method === 'GET') {
        const o = objects.get(key);
        return o
          ? new Response(Buffer.from(o.bytes), { headers: { 'content-type': o.type, 'content-length': String(o.bytes.length) } })
          : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404, headers: { 'content-type': 'application/xml' } });
      }
      if (init.method === 'POST' && url.searchParams.has('delete')) {
        const xml = new TextDecoder().decode(init.body);
        for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) objects.delete(m[1]);
        return new Response('<?xml version="1.0"?><DeleteResult></DeleteResult>', { headers: { 'content-type': 'application/xml' } });
      }
      return new Response('unexpected', { status: 500 });
    });
  });

  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  it('keeps an uploaded photo in the bucket, the row only points at it, and the app serves it back', async () => {
    const dad = await login('Kosal', DAD_PW);
    await call({
      method: 'PUT',
      url: '/api/data/caregivers/kid-1',
      cookie: dad,
      body: { id: 'kid-1', name: 'Dara', role: 'Child', phone: '', email: '', accessLevel: 'ViewOnly', lastActive: '', photoUrl: '' },
    });
    const put = await call({
      method: 'PUT',
      url: '/api/memories/m-1',
      cookie: dad,
      body: { id: 'm-1', childId: 'kid-1', date: '2026-12-17', caption: 'First steps', kind: 'moment', photo: `data:image/png;base64,${PNG}` },
    });
    expect(put.status).toBe(200);
    const [key] = [...objects.keys()];
    expect(key).toMatch(/^attachments\/att-/);
    expect(Buffer.from(objects.get(key)?.bytes ?? []).toString('base64')).toBe(PNG);

    const id = key.replace('attachments/', '');
    const file = await call({ url: `/api/attachment/${id}`, cookie: dad });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.from(file.body).toString('base64')).toBe(PNG);
  });

  it('reads old rows that still hold a data: URL, and stores nothing in the bucket when storage is not set up', async () => {
    expect(await readFile(`data:image/png;base64,${PNG}`)).toMatchObject({ mime: 'image/png' });
    delete process.env.AWS_ENDPOINT_URL_S3;
    expect(await storeFile('att-x', 'image/png', `data:image/png;base64,${PNG}`)).toBe(`data:image/png;base64,${PNG}`);
    expect(objects.size).toBe(0);
  });

  it('ignores the platform’s own AWS keys when STORAGE_ENDPOINT asks for separate ones (Vercel)', async () => {
    process.env.STORAGE_ENDPOINT = STORAGE;
    expect(await storeFile('att-y', 'image/png', `data:image/png;base64,${PNG}`)).toMatch(/^data:/);
  });

  it('the daily sweep deletes stored files no row points at any more', async () => {
    const { getDb } = await import('../api/_lib/db');
    const db = getDb();
    const kept = await storeFile('att-keep', 'image/png', `data:image/png;base64,${PNG}`);
    await storeFile('att-gone', 'image/png', `data:image/png;base64,${PNG}`);
    await db.query(`INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ('att-keep','memory','m','p.png','image/png',1,$1)`, [
      kept,
    ]);
    expect(await sweepStoredFiles(db)).toBe(1);
    expect([...objects.keys()]).toEqual(['attachments/att-keep']);
  });
});

describe('Realtime', () => {
  it('seals the board’s live query for a signed-in parent, and offers nothing when Realtime is not set up', async () => {
    const dad = await login('Kosal', DAD_PW);
    expect((await call({ method: 'POST', url: '/api/live/board', cookie: dad })).body).toEqual({ url: null, sealed: null });
    expect((await call({ method: 'POST', url: '/api/live/board' })).status).toBe(401);

    process.env.NEON_REALTIME_URL = 'wss://ep-test.rt.example.neon.tech/';
    process.env.NEON_REALTIME_SECRET = `nrt_live_1${Buffer.alloc(32, 7).toString('base64url')}`;
    process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://ep-test.example.neon.tech/neondb?sslmode=require';
    const r = await call({ method: 'POST', url: '/api/live/board', cookie: dad });
    expect(r.status).toBe(200);
    expect(r.body.url).toBe('wss://ep-test.rt.example.neon.tech/');
    expect(typeof r.body.sealed.capability).toBe('string');
    // The client cannot read the query out of the capability.
    expect(r.body.sealed.capability).not.toContain('family_board');
    expect(r.body.sealed.expiresAt).toBeGreaterThan(Date.now());
  });
});
