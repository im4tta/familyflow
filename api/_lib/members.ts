import { canManageMembers, isRole, type Role } from '../../shared/permissions.js';
import { memberInputSchema, memberUpdateSchema } from '../../shared/schemas.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { hashPassword } from './password.js';
import { forgetAccount, requireUser, type SessionUser, signOutEverywhere } from './session.js';
import { telegramConfigured, telegramLinkFor } from './telegram.js';
import { randomToken } from './token.js';

/**
 * The people who can sign in, managed by an Admin: add a child or a guest, invite them to connect their Telegram, change a role, remove
 * them. A child or a guest has no password (a random one nobody knows is stored): they come in only through Telegram, as the account
 * made for them. An admin account is made from the FAMILY_USERS setting and is not changed from here (a parent account removed here is
 * made again at the next start, because that setting still lists it).
 */

/** Invitations last a day: the person may open the link later than the admin sends it. */
const INVITE_MINUTES = 24 * 60;

const requireAdmin = async (req: Req): Promise<SessionUser> => {
  const user = await requireUser(req);
  if (!canManageMembers(user.role)) throw new HttpError(403, 'Only an admin can manage the people', 'forbidden');
  return user;
};

interface Member {
  username: string;
  name: string;
  role: Role;
  /** How many Telegram chats are connected to this account (0: not signed in anywhere yet). */
  chats: number;
  /** The language of their screens and of the bot's replies. */
  language: 'km' | 'en';
}

const list = async (db: Db): Promise<Member[]> =>
  (
    await db.query(
      `SELECT u.username, u.name, u.role, a.language, (SELECT count(*)::int FROM telegram_chats t WHERE t.username = u.username) AS chats
       FROM users u LEFT JOIN app_settings a ON a.user_id = u.username ORDER BY (u.role = 'Admin') DESC, u.created_at, u.username`,
    )
  ).map((r) => ({
    username: String(r.username),
    name: String(r.name),
    role: isRole(r.role) ? r.role : 'User',
    chats: Number(r.chats),
    language: r.language === 'en' ? 'en' : 'km',
  }));

/** Their language lives with their other settings (a child cannot change settings themselves, so the admin picks it). */
const setLanguage = (db: Db, username: string, language: 'km' | 'en') =>
  db.query(`INSERT INTO app_settings (user_id, language) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET language = EXCLUDED.language`, [
    username,
    language,
  ]);

const send = async (db: Db, res: Res, extra: object = {}) => sendJson(res, 200, { members: await list(db), telegram: telegramConfigured(), ...extra });

export const getMembers = async (db: Db, req: Req, res: Res) => {
  await requireAdmin(req);
  await send(db, res);
};

/** Adds a child or a guest and returns the link they open in Telegram to connect (a person has to be invited to be able to sign in). */
export const postMember = async (db: Db, req: Req, res: Res) => {
  await requireAdmin(req);
  const input = memberInputSchema.parse(req.body);
  const password = await hashPassword(randomToken(40));
  let username = '';
  for (let attempt = 0; attempt < 5 && !username; attempt++) {
    const candidate = `${input.role.toLowerCase()}-${randomToken(6).toLowerCase()}`;
    const made = await db.query(
      `INSERT INTO users (username, name, role, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING RETURNING username`,
      [candidate, input.name.trim(), input.role, password],
    );
    if (made.length) username = candidate;
  }
  if (!username) throw new HttpError(500, 'Could not make an account name. Please try again.');
  if (input.language) await setLanguage(db, username, input.language);
  const invite = telegramConfigured() ? await telegramLinkFor(db, username, INVITE_MINUTES) : null;
  await send(db, res, { added: username, invite });
};

const memberOf = async (db: Db, username: string): Promise<Member> => {
  const found = (await list(db)).find((m) => m.username === username);
  if (!found) throw new HttpError(404, 'Unknown person');
  // An admin account is made from the FAMILY_USERS setting; changing or removing it here could lock the family out of its own app.
  if (found.role === 'Admin') throw new HttpError(400, 'An admin account is managed in the FAMILY_USERS setting', 'protected');
  return found;
};

export const postInvite = async (db: Db, req: Req, res: Res, username: string) => {
  await requireAdmin(req);
  await memberOf(db, username);
  if (!telegramConfigured())
    throw new HttpError(503, 'The Telegram bot is not set up. Add TELEGRAM_BOT_TOKEN in Vercel, then redeploy.', 'telegram_unconfigured');
  await send(db, res, { invite: await telegramLinkFor(db, username, INVITE_MINUTES) });
};

export const putMember = async (db: Db, req: Req, res: Res, username: string) => {
  await requireAdmin(req);
  const input = memberUpdateSchema.parse(req.body);
  const member = await memberOf(db, username);
  await db.query(`UPDATE users SET name = coalesce($2, name), role = coalesce($3, role) WHERE username = $1`, [
    username,
    input.name?.trim() ?? null,
    input.role ?? null,
  ]);
  if (input.language) await setLanguage(db, username, input.language);
  // A changed role takes effect now, not when the cached copy expires: the person is signed in again as what they now are.
  if (input.role && input.role !== member.role) await signOutEverywhere(db, username);
  else forgetAccount(db, username);
  await send(db, res);
};

export const deleteMember = async (db: Db, req: Req, res: Res, username: string) => {
  await requireAdmin(req);
  await memberOf(db, username);
  await db.batch([
    { text: `DELETE FROM telegram_chats WHERE username = $1`, params: [username] },
    { text: `DELETE FROM telegram_link_codes WHERE username = $1`, params: [username] },
    { text: `DELETE FROM push_subscriptions WHERE username = $1`, params: [username] },
    { text: `DELETE FROM app_settings WHERE user_id = $1`, params: [username] },
    { text: `DELETE FROM user_profiles WHERE user_id = $1`, params: [username] },
    { text: `DELETE FROM users WHERE username = $1`, params: [username] },
  ]);
  forgetAccount(db, username);
  await send(db, res);
};
