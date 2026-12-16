import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { isRole } from '../../shared/permissions.js';
import type { Db } from './db.js';
import { clientIp, HttpError, type Req, type Res, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { issueSession, mintToken, type SessionUser } from './session.js';
import { telegramConfigured } from './telegram.js';

/**
 * Signing in from the Telegram Mini App. Telegram gives the app a signed string (initData) saying who is using it; this checks the
 * signature with the bot's token, so it cannot be made up or changed, and that it is fresh. The Telegram user id is then looked up
 * among the chats that were connected to an account (Settings → Telegram, or an invitation): nobody who was not connected gets in.
 *
 * Telegram's rule (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app): the fields except `hash`, sorted by name
 * and written "name=value" one per line, are signed with HMAC-SHA256 using as key HMAC-SHA256("WebAppData", bot token).
 */

/** How old the signed string may be. A Mini App that stays open longer keeps working on its session; opening it again from the bot gives a fresh one. */
const MAX_AGE_SECONDS = 60 * 60;
/** A clock that is a little fast is fine; one that is far ahead is not. */
const MAX_FUTURE_SECONDS = 5 * 60;
/** The bearer token for the Mini App on Telegram Web (where browsers refuse cookies in a frame) lasts half a day. */
const TOKEN_SECONDS = 12 * 60 * 60;

const userSchema = z.object({
  id: z.number().int().positive(),
  first_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
});

interface InitData {
  /** The Telegram user who opened the app. */
  user: z.infer<typeof userSchema>;
  /** When Telegram signed it (seconds since 1970). */
  authDate: number;
  /** What came after "?startapp=" in the link that opened the app. */
  startParam?: string;
}

export class InitDataError extends Error {
  constructor(public reason: 'missing' | 'malformed' | 'signature' | 'expired' | 'future') {
    super(reason);
  }
}

/** Checks a Mini App's signed launch data and returns who opened it. Throws InitDataError otherwise. */
export const validateInitData = (raw: string, botToken: string, opts: { now?: number; maxAgeSeconds?: number } = {}): InitData => {
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash) throw new InitDataError('missing');
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new InitDataError('malformed');
  params.delete('hash');
  const fields = [...params.entries()];
  // The same field twice would let an attacker choose which copy the check reads.
  if (new Set(fields.map(([k]) => k)).size !== fields.length) throw new InitDataError('malformed');
  const check = fields
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', key).update(check).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new InitDataError('signature');

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) throw new InitDataError('malformed');
  const age = (opts.now ?? Date.now()) / 1000 - authDate;
  if (age > (opts.maxAgeSeconds ?? MAX_AGE_SECONDS)) throw new InitDataError('expired');
  if (age < -MAX_FUTURE_SECONDS) throw new InitDataError('future');

  let user: InitData['user'];
  try {
    user = userSchema.parse(JSON.parse(params.get('user') ?? ''));
  } catch {
    throw new InitDataError('malformed');
  }
  return { user, authDate, startParam: params.get('start_param') ?? undefined };
};

const bodySchema = z.object({ initData: z.string().min(20).max(4096) });

/**
 * POST /api/auth/telegram { initData }: signs in the account this Telegram user was connected to. The answer carries a cookie (the
 * Mini App on a phone or computer) and a token (the Mini App in Telegram Web, a frame where cookies are refused).
 */
export const telegramLogin = async (db: Db, req: Req, res: Res) => {
  if (!telegramConfigured()) throw new HttpError(404, 'Not found');
  const { initData } = bodySchema.parse(req.body);
  // Slows down someone throwing made-up launch data at the server.
  await throttle(db, `tma|${clientIp(req)}`, { max: 60, windowMinutes: 15, message: 'Too many tries. Please wait a few minutes.' });

  let data: InitData;
  try {
    data = validateInitData(initData, process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '');
  } catch (e) {
    const reason = e instanceof InitDataError ? e.reason : 'malformed';
    throw new HttpError(401, 'Telegram could not confirm who is opening the app. Close it and open it again from the bot.', `telegram_${reason}`);
  }

  const [row] = await db.query<{ username: string; name: string; role: string; session_version: number }>(
    `SELECT u.username, u.name, u.role, u.session_version FROM telegram_chats t JOIN users u ON u.username = t.username WHERE t.chat_id = $1`,
    [data.user.id],
  );
  if (!row)
    throw new HttpError(
      403,
      'This Telegram account is not connected to FamilyFlow yet. Ask an admin for an invitation, or connect it in Settings → Telegram.',
      'telegram_not_linked',
    );

  const user: SessionUser = { username: row.username, name: row.name, role: isRole(row.role) ? row.role : 'User' };
  const version = Number(row.session_version);
  await issueSession(res, req, user, version);
  sendJson(res, 200, { user, token: await mintToken(user, version, TOKEN_SECONDS), startParam: data.startParam ?? null });
};
