import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isRole } from '../../shared/permissions.js';
import type { Lang } from './botCommon.js';
import type { Db } from './db.js';
import { clientIp, HttpError, type Req, type Res, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { issueSession, mintToken, type SessionUser } from './session.js';
import { botUsername, editMessage, telegramConfigured } from './telegram.js';

/**
 * Signing in on a browser with Telegram, without a username or password. The sign-in screen asks for a request (POST
 * /api/auth/telegram/start): a short id that goes into a link to the bot (t.me/<bot>?start=login_<id>), and a long secret that only
 * that browser keeps. Opening the link asks in the chat "Sign in to FamilyFlow on a browser?"; only a chat that is connected to an
 * account can say yes, and it says yes for that account. The browser asks every few seconds (POST /api/auth/telegram/poll with its
 * secret) and, once yes was tapped, is signed in, once. A request lasts 5 minutes; the secret is stored only as a hash.
 *
 * Someone who sends you their own link and gets you to tap Yes would sign *their* browser in as you, so the question says plainly
 * that it is for a browser that just asked, and to say No otherwise.
 */

const LIFETIME_MINUTES = 5;
const TOKEN_SECONDS = 12 * 60 * 60;
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

const COPY: Record<Lang, { ask: string; yes: string; no: string; done: string; refused: string; gone: string }> = {
  en: {
    ask: '🔐 Sign in to FamilyFlow on a browser?\n\nTap Yes only if you just pressed "Sign in with Telegram" yourself. If not, tap No: someone else may be trying to get in.',
    yes: '✅ Yes, sign me in',
    no: '✖️ No',
    done: '✅ Signed in. Go back to the browser.',
    refused: '✖️ Not signed in.',
    gone: 'This sign-in has expired. Press "Sign in with Telegram" again.',
  },
  km: {
    ask: '🔐 ចូល FamilyFlow លើកម្មវិធីរុករក?\n\nចុច បាទ/ចាស បើអ្នកទើបតែចុច «ចូលដោយ Telegram» ដោយខ្លួនឯង។ បើមិនមែនទេ ចុច ទេ៖ អាចមាននរណាម្នាក់ព្យាយាមចូល។',
    yes: '✅ បាទ/ចាស ចូល',
    no: '✖️ ទេ',
    done: '✅ បានចូលហើយ។ ត្រឡប់ទៅកម្មវិធីរុករកវិញ។',
    refused: '✖️ មិនបានចូលទេ។',
    gone: 'ការចូលនេះផុតកំណត់ហើយ។ ចុច «ចូលដោយ Telegram» ម្តងទៀត។',
  },
};

/** POST /api/auth/telegram/start: a new request, and the link that opens the bot on it. */
export const startTelegramSignIn = async (db: Db, req: Req, res: Res) => {
  if (!telegramConfigured()) throw new HttpError(404, 'Telegram is not set up', 'telegram_unconfigured');
  await throttle(db, `tg-signin|${clientIp(req)}`, { max: 10, windowMinutes: 15, message: 'Too many tries. Please wait a few minutes.' });
  const id = randomBytes(12).toString('base64url');
  const secret = randomBytes(32).toString('base64url');
  await db.batch([
    { text: `DELETE FROM telegram_sign_ins WHERE expires_at < now()` },
    {
      text: `INSERT INTO telegram_sign_ins (id, secret_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
      params: [id, hash(secret), String(LIFETIME_MINUTES)],
    },
  ]);
  const bot = await botUsername();
  sendJson(res, 200, { secret, url: `https://t.me/${bot}?start=login_${id}`, bot, expiresInSeconds: LIFETIME_MINUTES * 60 });
};

/** POST /api/auth/telegram/poll {secret}: still waiting, or signed in (once). */
export const pollTelegramSignIn = async (db: Db, req: Req, res: Res) => {
  const { secret } = z.object({ secret: z.string().min(20).max(200) }).parse(req.body);
  await throttle(db, `tg-poll|${clientIp(req)}`, { max: 400, windowMinutes: 15, message: 'Too many tries. Please wait a few minutes.' });
  const [row] = await db.query<{ id: string; username: string | null; approved: boolean; expired: boolean }>(
    `SELECT id, username, approved_at IS NOT NULL AS approved, expires_at < now() AS expired FROM telegram_sign_ins WHERE secret_hash = $1`,
    [hash(secret)],
  );
  if (!row || row.expired) throw new HttpError(410, 'This sign-in has expired. Try again.', 'expired');
  if (!row.approved || !row.username) return sendJson(res, 200, { pending: true });
  // Used once: a second browser with the same secret gets nothing.
  const [used] = await db.query(`DELETE FROM telegram_sign_ins WHERE id = $1 RETURNING id`, [row.id]);
  if (!used) throw new HttpError(410, 'This sign-in has expired. Try again.', 'expired');
  const [account] = await db.query<{ username: string; name: string; role: string; session_version: number }>(
    `SELECT username, name, role, session_version FROM users WHERE username = $1`,
    [row.username],
  );
  if (!account) throw new HttpError(410, 'This sign-in has expired. Try again.', 'expired');
  const user: SessionUser = { username: account.username, name: account.name, role: isRole(account.role) ? account.role : 'User' };
  const version = Number(account.session_version);
  await issueSession(res, req, user, version);
  sendJson(res, 200, { user, token: await mintToken(user, version, TOKEN_SECONDS) });
};

/** /start login_<id> in a connected chat: asks whether to sign that browser in. False when the id is not a sign-in. */
export const askTelegramSignIn = async (
  db: Db,
  id: string,
  lang: Lang,
  reply: (text: string, buttons?: { text: string; data: string }[][]) => Promise<unknown>,
): Promise<boolean> => {
  const [row] = await db.query(`SELECT 1 FROM telegram_sign_ins WHERE id = $1 AND expires_at > now() AND approved_at IS NULL`, [id]);
  if (!row) {
    await reply(COPY[lang].gone);
    return true;
  }
  await reply(COPY[lang].ask, [
    [
      { text: COPY[lang].yes, data: `L:y:${id}` },
      { text: COPY[lang].no, data: `L:n:${id}` },
    ],
  ]);
  return true;
};

/** The Yes or No under that question: Yes signs the browser in as this chat's account. */
export const answerTelegramSignIn = async (db: Db, chatId: number, messageId: number, data: string, username: string, lang: Lang) => {
  const m = /^L:([yn]):(.+)$/.exec(data);
  if (!m) return;
  if (m[1] === 'n') {
    await db.query(`DELETE FROM telegram_sign_ins WHERE id = $1`, [m[2]]);
    return editMessage(chatId, messageId, COPY[lang].refused, []);
  }
  const ok = await db.query(
    `UPDATE telegram_sign_ins SET username = $2, approved_at = now() WHERE id = $1 AND expires_at > now() AND approved_at IS NULL RETURNING id`,
    [m[2], username],
  );
  return editMessage(chatId, messageId, ok.length ? COPY[lang].done : COPY[lang].gone, []);
};
