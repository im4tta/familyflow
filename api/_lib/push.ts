import webpush from 'web-push';
import { z } from 'zod';
import { giveLink } from '../../shared/medicine.js';
import { type Lang, type NotifKind, type NotifParams, renderNotification } from '../../shared/notifCopy.js';
import type { Db } from './db.js';
import { afterResponse, HttpError, type Req, type Res, sendJson } from './http.js';
import { signGive } from './pushAction.js';
import { requireUser } from './session.js';
import { sendMessage, telegramConfigured } from './telegram.js';

let configured: boolean | null = null;

const pushConfigured = (): boolean => {
  if (configured === null) {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    configured = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
    if (configured) webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:admin@example.com', VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
  }
  return configured;
};

export const pushConfig = (_db: Db, _req: Req, res: Res) => sendJson(res, 200, { publicKey: pushConfigured() ? process.env.VAPID_PUBLIC_KEY : null });

/** The push services browsers use: Google (Chrome, Edge, Brave, Opera, Samsung), Mozilla, Apple and Microsoft. */
const PUSH_HOSTS = [/^(fcm|android)\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

/**
 * A subscription address is where the server later sends a request. Only https addresses of the real push services are
 * accepted, so a signed-in person cannot make the server call an arbitrary address.
 */
export const isPushEndpoint = (endpoint: string): boolean => {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
};

const subscriptionSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint, 'Not the address of a push service'),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export const subscribe = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const sub = subscriptionSchema.parse(req.body);
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, username, p256dh, auth, user_agent) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (endpoint) DO UPDATE SET username = EXCLUDED.username, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
    [sub.endpoint, user.username, sub.keys.p256dh, sub.keys.auth, String(req.headers['user-agent'] ?? '').slice(0, 300)],
  );
  sendJson(res, 200, { ok: true });
};

export const unsubscribe = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(req.body);
  await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1 AND username = $2`, [endpoint, user.username]);
  sendJson(res, 200, { ok: true });
};

interface NotifyInput {
  kind: NotifKind;
  params: NotifParams;
  url: string;
  /** Prevents the same reminder being created twice. */
  dedupeKey?: string;
  /** The person who caused it; they are not notified about their own action. */
  actor?: string | null;
  /** Restrict to one user (defaults to the whole family). */
  audience?: string | null;
  /** Set to false when the caller sends the Telegram message itself (one with buttons under it). */
  telegram?: boolean;
  /** A dose of medicine to be marked given from the notification itself (its "✅ Given" button, where the phone shows buttons). */
  give?: { courseId: string; drugId: string; slot: string | null };
}

const GIVEN: Record<Lang, string> = { en: '✅ Given', km: '✅ បានឲ្យហើយ' };
const OTHER_TIME: Record<Lang, string> = { en: '🕐 Other time', km: '🕐 ពេលផ្សេង' };

interface PushTarget {
  username: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  language: Lang;
}

const deliver = async (db: Db, targets: PushTarget[], input: NotifyInput, id: number) => {
  await Promise.allSettled(
    targets.map(async (t) => {
      const { title, body } = renderNotification(t.language, input.kind, input.params);
      try {
        await webpush.sendNotification(
          { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
          JSON.stringify({
            id,
            title,
            body,
            url: input.url,
            tag: `${input.kind}-${id}`,
            // "✅ Given" writes the dose down at the time it is tapped; "🕐 Other time" opens the dose sheet to pick when it was given.
            ...(input.give
              ? {
                  actions: [
                    { action: 'give', title: GIVEN[t.language] },
                    { action: 'pick', title: OTHER_TIME[t.language] },
                  ],
                  give: signGive({ ...input.give, username: t.username }),
                  pick: giveLink(input.give),
                }
              : {}),
          }),
          { TTL: 86_400, timeout: 5000 },
        );
      } catch (e: any) {
        // 404/410 mean the browser revoked the subscription: forget it.
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [t.endpoint]);
      }
    }),
  );
};

/**
 * Who gets a notification: the one person it names, or (when it names nobody) the parents. Children and guests are not on the family's
 * money, health and document alerts; what they should hear is addressed to them.
 */
const WHO = `(($2::text IS NOT NULL AND u.username = $2) OR ($2::text IS NULL AND u.role IN ('Admin', 'User')))`;

/** Stores a notification in the shared inbox and sends it to every subscribed device and Telegram chat, except the actor's. */
export const notify = async (db: Db, input: NotifyInput): Promise<number | null> => {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO notifications (dedupe_key, kind, params, url, audience, actor) VALUES ($1,$2,$3::jsonb,$4,$5,$6)
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [input.dedupeKey ?? null, input.kind, JSON.stringify(input.params), input.url, input.audience ?? null, input.actor ?? null],
  );
  if (!rows[0]) return null; // already sent
  const id = Number(rows[0].id);
  if (pushConfigured()) {
    const targets = await db.query<{ username: string; endpoint: string; p256dh: string; auth: string; language: string | null }>(
      `SELECT s.username, s.endpoint, s.p256dh, s.auth, a.language FROM push_subscriptions s
       JOIN users u ON u.username = s.username LEFT JOIN app_settings a ON a.user_id = s.username
       WHERE ($1::text IS NULL OR s.username <> $1) AND ${WHO}`,
      [input.actor ?? null, input.audience ?? null],
    );
    // A row saved before addresses were checked is dropped instead of being called.
    const invalid = targets.filter((t) => !isPushEndpoint(t.endpoint)).map((t) => t.endpoint);
    if (invalid.length) await db.query(`DELETE FROM push_subscriptions WHERE endpoint = ANY($1::text[])`, [invalid]);
    await afterResponse(
      deliver(
        db,
        targets
          .filter((t) => isPushEndpoint(t.endpoint))
          .map((t) => ({ username: t.username, endpoint: t.endpoint, p256dh: t.p256dh, auth: t.auth, language: t.language === 'en' ? 'en' : 'km' })),
        input,
        id,
      ),
    );
  }
  // The same alert in each connected Telegram chat (the device test stays a device test), unless the chat turned that kind off.
  if (telegramConfigured() && input.kind !== 'test' && input.telegram !== false) {
    const pref = input.kind === 'budgetWarning' ? 'budget' : input.kind === 'weeklySummary' ? 'weekly' : 'alerts';
    const chats = await db.query<{ chat_id: string; language: string | null }>(
      `SELECT t.chat_id, a.language FROM telegram_chats t
       JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
       WHERE ($1::text IS NULL OR t.username <> $1) AND ${WHO} AND coalesce((t.prefs->>$3::text)::boolean, true)`,
      [input.actor ?? null, input.audience ?? null, pref],
    );
    if (chats.length)
      await afterResponse(
        Promise.allSettled(
          chats.map((c) => {
            const { title, body } = renderNotification(c.language === 'en' ? 'en' : 'km', input.kind, input.params);
            return sendMessage(Number(c.chat_id), `🔔 ${title}\n${body}`);
          }),
        ),
      );
  }
  return id;
};

export const sendTest = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (!pushConfigured()) throw new HttpError(503, 'Push is not configured on the server (missing VAPID keys)', 'push_unconfigured');
  const id = await notify(db, { kind: 'test', params: {}, url: '/alerts', audience: user.username });
  sendJson(res, 200, { ok: true, id });
};

export const listNotifications = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const rows = await db.query(
    `SELECT n.id, n.kind, n.params, n.url, n.created_at, (r.notification_id IS NOT NULL) AS read
     FROM notifications n LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.username = $1
     WHERE n.created_at > now() - interval '60 days' AND (n.audience IS NULL OR n.audience = $1) AND n.actor IS DISTINCT FROM $1
     ORDER BY n.created_at DESC LIMIT 100`,
    [user.username],
  );
  sendJson(res, 200, {
    notifications: rows.map((r) => ({ id: Number(r.id), kind: r.kind, params: r.params, url: r.url, createdAt: r.created_at, read: !!r.read })),
  });
};

export const markRead = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const body = z.object({ ids: z.array(z.number().int()).max(200).optional(), all: z.boolean().optional() }).parse(req.body);
  await db.query(
    `INSERT INTO notification_reads (username, notification_id)
     SELECT $1, n.id FROM notifications n
     WHERE ($2::boolean OR n.id = ANY($3::bigint[])) AND (n.audience IS NULL OR n.audience = $1)
     ON CONFLICT DO NOTHING`,
    [user.username, !!body.all, body.ids ?? []],
  );
  sendJson(res, 200, { ok: true });
};
