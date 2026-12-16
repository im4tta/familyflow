import { z } from 'zod';
import { passwordProblem } from '../../shared/passwordRules.js';
import { isParent, isRole } from '../../shared/permissions.js';
import { changePasswordSchema, loginSchema } from '../../shared/schemas.js';
import type { Db } from './db.js';
import { clientIp, HttpError, type Req, type Res, sendJson } from './http.js';
import { decoyHash, hashPassword, needsRehash, verifyPassword } from './password.js';
import { clear, hit, over, throttle } from './rateLimit.js';
import { clearSession, forgetAccount, issueSession, requireUser, type SessionUser } from './session.js';

const seedEntry = z.object({
  username: z.string().min(1).max(60),
  name: z.string().min(1).max(120),
  role: z.enum(['Admin', 'User']).default('User'),
  // Needed only to create the account. Once everyone has signed in and changed their password in Settings, the passwords can
  // be removed from the environment variable (or the variable removed altogether); existing accounts are never touched.
  password: z.string().min(8).optional(),
});

/**
 * Accounts are created from the FAMILY_USERS environment variable (JSON array). Only accounts that do not exist yet are
 * inserted, and passwords are stored as scrypt hashes; nothing secret lives in source control.
 */
export const seedUsers = async (db: Db, known?: Set<string>) => {
  const raw = process.env.FAMILY_USERS;
  if (!raw) return;
  let entries: z.infer<typeof seedEntry>[];
  try {
    entries = z.array(seedEntry).parse(JSON.parse(raw));
  } catch {
    throw new HttpError(500, 'FAMILY_USERS is not valid JSON: expected [{"username","name","role","password"}] with 8+ character passwords');
  }
  const existing = known ?? new Set((await db.query<{ username: string }>(`SELECT username FROM users`)).map((r) => r.username.toLowerCase()));
  for (const e of entries) {
    if (existing.has(e.username.toLowerCase())) continue;
    if (!e.password) throw new HttpError(500, `FAMILY_USERS: "${e.username}" does not exist yet, so it needs a password (8+ characters) to be created`);
    await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (username) DO NOTHING`, [
      e.username,
      e.name,
      e.role,
      await hashPassword(e.password),
    ]);
  }
};

const MAX_ATTEMPTS = 8;
/** Wrong passwords for one account from any address in 15 minutes. Passkey sign-in is unaffected, so it is never a lock-out. */
const MAX_ACCOUNT_FAILURES = 30;

export const login = async (db: Db, req: Req, res: Res) => {
  const { username, password } = loginSchema.parse(req.body);
  const key = `login|${username.toLowerCase()}|${clientIp(req)}`;
  await throttle(db, key, { max: MAX_ATTEMPTS });
  // Many addresses trying one account (a botnet, or one person rotating networks) is stopped by the account's own counter.
  const accountKey = `login-account|${username.toLowerCase()}`;
  if (await over(db, accountKey, MAX_ACCOUNT_FAILURES)) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.', 'rate_limited');

  const rows = await db.query<{ username: string; name: string; role: string; password_hash: string; session_version: number }>(
    `SELECT username, name, role, password_hash, session_version FROM users WHERE lower(username) = lower($1)`,
    [username],
  );
  const row = rows[0];
  // Always run a hash comparison at today's cost so response time does not reveal whether the username exists.
  const ok = await verifyPassword(password, row?.password_hash ?? decoyHash());
  // A child or a guest signs in only through Telegram: whatever the "password" is, it never opens a session.
  if (!row || !ok || !isParent(isRole(row.role) ? row.role : 'User')) {
    await hit(db, accountKey);
    throw new HttpError(401, 'Invalid username or password', 'invalid_credentials');
  }

  await clear(db, key);
  // A hash made at a lower cost than today's is replaced now that the password is known (only if it has not changed meanwhile).
  if (needsRehash(row.password_hash))
    await db.query(`UPDATE users SET password_hash = $2 WHERE username = $1 AND password_hash = $3`, [
      row.username,
      await hashPassword(password),
      row.password_hash,
    ]);
  const user: SessionUser = { username: row.username, name: row.name, role: isRole(row.role) ? row.role : 'User' };
  await issueSession(res, req, user, Number(row.session_version));
  sendJson(res, 200, { user });
};

export const logout = (_db: Db, _req: Req, res: Res) => {
  clearSession(res);
  sendJson(res, 200, { ok: true });
};

/**
 * Asks for the password again before something destructive (wiping data, copying a database). Wrong guesses are counted per
 * account, so a stolen session cannot be used to guess the password.
 */
export const verifyReauth = async (db: Db, username: string, password: string): Promise<void> => {
  const key = `reauth|${username.toLowerCase()}`;
  await throttle(db, key, { max: 5, message: 'Too many wrong passwords. Try again in 15 minutes.' });
  const [row] = await db.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE username = $1`, [username]);
  if (!(await verifyPassword(password, row?.password_hash ?? decoyHash()))) throw new HttpError(403, 'Password is incorrect', 'invalid_credentials');
  await clear(db, key);
};

/** POST /auth/password: a new password for the signed-in person; every other device is signed out, this one stays. */
export const changePassword = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const { current, next } = changePasswordSchema.parse(req.body);
  await verifyReauth(db, user.username, current);
  const problem = passwordProblem(next, user.username);
  if (problem) throw new HttpError(400, `This password is not allowed (${problem})`, 'weak_password');
  if (next === current) throw new HttpError(400, 'The new password must be different', 'same_password');
  const [row] = await db.query<{ session_version: number }>(
    `UPDATE users SET password_hash = $2, password_changed_at = now(), session_version = session_version + 1 WHERE username = $1 RETURNING session_version`,
    [user.username, await hashPassword(next)],
  );
  forgetAccount(db, user.username);
  await issueSession(res, req, user, Number(row.session_version));
  sendJson(res, 200, { ok: true });
};
