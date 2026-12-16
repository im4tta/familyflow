import { createHash, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export type Req = VercelRequest;
export type Res = VercelResponse;

export const sendJson = (res: Res, status: number, body: unknown) => {
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
};

/** A malformed escape (a lone %) must not fail the whole request: keep the raw text, which then simply will not match anything. */
const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * For a private response that is expensive to send and often unchanged (the family data the app loads on every launch and
 * every time it comes back to the foreground): the browser may keep a copy but must ask first, and when nothing changed
 * the answer is a 304 with no body. A signed-out request never reaches this (it is refused before), so a cached copy
 * can never be shown to someone who is not signed in.
 */
export const sendJsonRevalidated = (req: Req, res: Res, body: unknown) => {
  const etag = `W/"${createHash('sha1').update(JSON.stringify(body)).digest('base64url')}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('Vary', 'Cookie');
  if (req.headers['if-none-match'] === etag) {
    res.status(304);
    res.send('');
    return;
  }
  res.status(200);
  res.json(body);
};

export const parseCookies = (header: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decode(part.slice(i + 1).trim());
  }
  return out;
};

export const isLocalHost = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);

const hostOf = (req: Req): string =>
  String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')
    .split(',')[0]
    .trim();

/** WebAuthn relying-party id and allowed origins. Override with RP_ID / APP_ORIGIN when serving from a custom domain. */
export const relyingParty = (req: Req): { rpID: string; origins: string[] } => {
  const host = hostOf(req);
  const rpID = process.env.RP_ID || host.replace(/:\d+$/, '');
  const proto = isLocalHost(host) ? 'http' : 'https';
  const origins = process.env.APP_ORIGIN ? process.env.APP_ORIGIN.split(',').map((s) => s.trim()) : [`${proto}://${host}`];
  return { rpID, origins };
};

const blocked = () => new HttpError(403, 'Cross-origin request blocked', 'cross_origin');

/**
 * Rejects cross-site writes. Browsers always send Origin (and Sec-Fetch-Site) on POST/PUT/DELETE fetches, so:
 * - a write whose Origin is not this app (or is malformed, or the string "null") is refused;
 * - a write that carries the app's session cookie but no Origin at all is refused too, because a browser would have sent one;
 * - a write with no Origin and no session cookie is allowed: that is Telegram calling the webhook (it has its own secret).
 */
export const assertSameOrigin = (req: Req) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  if (req.headers['sec-fetch-site'] === 'cross-site') throw blocked();
  const origin = req.headers.origin;
  if (!origin) {
    if ('ff_session' in parseCookies(req.headers.cookie)) throw blocked();
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(String(origin)).host;
  } catch {
    throw blocked();
  }
  const { origins } = relyingParty(req);
  if (!origins.includes(String(origin)) && originHost !== hostOf(req)) throw blocked();
};

/** Compares two secrets without the time taken depending on how many leading characters match. */
export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Takes the NUL character (U+0000) out of every text in a request body, keys included. Postgres cannot store it in text or JSON, so
 * left in, one pasted stray character turns a save into a "Something went wrong" error, and an offline save would keep retrying it.
 */
export const withoutNul = (value: unknown): unknown => {
  if (typeof value === 'string') return value.includes('\u0000') ? value.replaceAll('\u0000', '') : value;
  if (Array.isArray(value)) return value.map(withoutNul);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.replaceAll('\u0000', ''), withoutNul(v)]));
  return value;
};

/**
 * Headers for a file (photo, attachment) served from the app's own address. Images are also sandboxed with an empty policy,
 * so even if something that is not an image were ever stored, opening its address could not run a script with the person's
 * sign-in. (PDFs are not sandboxed: browsers refuse to show a sandboxed PDF.)
 */
export const fileHeaders = (res: Res, kind: 'image' | 'pdf') => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (kind === 'image') res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
};

export const clientIp = (req: Req): string =>
  String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? 'unknown')
    .split(',')[0]
    .trim();

/**
 * Work the reply does not depend on (sending push notifications). On Vercel it runs after the response is sent, so a save
 * is not held up by Apple's or Google's push servers; elsewhere (tests, local dev) it is simply awaited.
 */
export const afterResponse = async (task: Promise<unknown>): Promise<void> => {
  // Vercel's per-request context (what @vercel/functions' getContext() reads), without pulling in that package.
  const context = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined>)[
    Symbol.for('@vercel/request-context')
  ];
  const waitUntil = context?.get?.()?.waitUntil;
  if (waitUntil) waitUntil(task.catch((e) => console.error('Background task failed', e)));
  else await task;
};
