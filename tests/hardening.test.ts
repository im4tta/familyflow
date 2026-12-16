import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { isPushEndpoint } from '../api/_lib/push';
import handler from '../api/index';
import { isAllowedPhoto } from '../shared/schemas';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const sent: string[] = [];
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (sub: { endpoint: string }) => {
      sent.push(sub.endpoint);
    },
  },
}));

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const cookieOf = (r: Captured) => String(r.headers['set-cookie']).split(';')[0];
const jpeg = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-bytes-1').toString('base64')}`;
const milestone = (photoUrl: unknown) => ({ id: 'mp', title: 'Smile', category: 'Social', ageMonth: 2, completed: true, photoUrl });

describe('photos and files', () => {
  let cookie = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
  });
  beforeEach(async () => {
    sent.length = 0;
    setDb(await memoryDb());
    cookie = cookieOf(await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } }));
  });

  it('knows what a photo may be', () => {
    expect(isAllowedPhoto('')).toBe(true);
    expect(isAllowedPhoto(jpeg)).toBe(true);
    expect(isAllowedPhoto('data:image/png;base64,QUJD')).toBe(true);
    expect(isAllowedPhoto('data:image/webp;base64,QUJD')).toBe(true);
    expect(isAllowedPhoto('/api/photo/milestones/mp?v=abcd1234')).toBe(true);
    expect(isAllowedPhoto('https://example.com/a.jpg')).toBe(true); // older records may still hold one
    expect(isAllowedPhoto('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(false);
    expect(isAllowedPhoto('data:text/html;base64,PGgxPmhpPC9oMT4=')).toBe(false);
    expect(isAllowedPhoto('javascript:alert(1)')).toBe(false);
    expect(isAllowedPhoto('http://example.com/a.jpg')).toBe(false);
    expect(isAllowedPhoto(`/api/photo/${'x'.repeat(400)}`)).toBe(false);
  });

  it('refuses an SVG or a script address as a photo', async () => {
    for (const bad of ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'javascript:alert(1)', 'data:text/html;base64,PGgxPmhpPC9oMT4=']) {
      const r = await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie, body: milestone(bad) });
      expect(r.status, bad).toBe(400);
    }
    expect((await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie, body: milestone(jpeg) })).status).toBe(200);
  });

  it('serves photos sandboxed and unsniffable', async () => {
    await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie, body: milestone(jpeg) });
    const url = (await call({ url: '/api/bootstrap', cookie })).body.data.milestones[0].photoUrl;
    const img = await call({ url, cookie });
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(img.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('will not serve an SVG that was stored before the check existed', async () => {
    await call({ method: 'PUT', url: '/api/data/milestones/mp', cookie, body: milestone(jpeg) });
    await getDb().query(`UPDATE milestones SET photourl = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' WHERE id = 'mp'`);
    const url = (await call({ url: '/api/bootstrap', cookie })).body.data.milestones[0].photoUrl;
    expect((await call({ url, cookie })).status).toBe(404);
  });

  it('sends attachments with safe headers: images sandboxed, PDFs not (browsers will not show a sandboxed PDF)', async () => {
    const png = `data:image/png;base64,${Buffer.from('png').toString('base64')}`;
    const pdf = `data:application/pdf;base64,${Buffer.from('%PDF-1.4').toString('base64')}`;
    for (const [id, mime, data] of [
      ['att-i', 'image/png', png],
      ['att-p', 'application/pdf', pdf],
    ])
      await getDb().query(`INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ($1,'policy','x','f',$2,3,$3)`, [id, mime, data]);
    const image = await call({ url: '/api/attachment/att-i', cookie });
    expect(image.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    const doc = await call({ url: '/api/attachment/att-p', cookie });
    expect(doc.headers['content-security-policy']).toBeUndefined();
    expect(doc.headers['x-content-type-options']).toBe('nosniff');
    expect(doc.headers['content-type']).toBe('application/pdf');
  });
});

describe('push subscriptions', () => {
  let cookie = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
  });
  beforeEach(async () => {
    sent.length = 0;
    setDb(await memoryDb());
    cookie = cookieOf(await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } }));
  });

  const subscribe = (endpoint: string) => call({ method: 'POST', url: '/api/push/subscribe', cookie, body: { endpoint, keys: { p256dh: 'k', auth: 'a' } } });

  it('accepts the real push services', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QGxyz',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
  });

  it('refuses any other address', async () => {
    for (const bad of [
      'https://evil.example/x',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://169.254.169.254/latest/meta-data',
      'not a url',
    ]) {
      expect(isPushEndpoint(bad), bad).toBe(false);
      expect((await subscribe(bad)).status, bad).toBe(400);
    }
    expect((await subscribe('https://fcm.googleapis.com/fcm/send/abc')).status).toBe(200);
  });

  it('never calls a stored address that is not a push service, and forgets it', async () => {
    await getDb().query(`INSERT INTO push_subscriptions (endpoint, username, p256dh, auth) VALUES ('https://evil.example/old', 'Kosal', 'k', 'a')`);
    await subscribe('https://fcm.googleapis.com/fcm/send/good');
    expect((await call({ method: 'POST', url: '/api/push/test', cookie })).status).toBe(200);
    expect(sent).toEqual(['https://fcm.googleapis.com/fcm/send/good']);
    expect(await getDb().query(`SELECT 1 FROM push_subscriptions WHERE endpoint = 'https://evil.example/old'`)).toHaveLength(0);
  });
});
