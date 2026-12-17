/**
 * Signing in with an email and password kept by Neon Auth (Managed Better Auth on the Neon branch), next to the app's own
 * passwords, passkeys and Telegram. Neon Auth only proves who someone is; which family account that is stays the app's
 * call: a person links their Neon Auth login while signed in (Settings → Account security), and from then on it signs in
 * to that account. An email is never matched to an account on its own, because Neon Auth does not verify emails unless
 * "Verify email at signup" is turned on for the branch.
 *
 * The browser signs in to Neon Auth directly and hands the app the short-lived JWT Neon Auth issues (EdDSA, 15 minutes),
 * which is checked here against the branch's JWKS, issuer and audience.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { isRole } from '../../shared/permissions.js';
import type { Db } from './db.js';
import { clientIp, HttpError, type Req, type Res, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { issueSession, requireUser, type SessionUser } from './session.js';

const settings = () => {
  const base = process.env.NEON_AUTH_BASE_URL?.trim();
  const jwks = process.env.NEON_AUTH_JWKS_URL?.trim();
  return base && jwks ? { base: base.replace(/\/+$/, ''), issuer: new URL(base).origin, jwks } : null;
};

const neonAuthConfigured = (): boolean => settings() !== null;

let keys: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;
const keySet = (url: string) => {
  if (keys?.url !== url) keys = { url, set: createRemoteJWKSet(new URL(url)) };
  return keys.set;
};

interface NeonIdentity {
  sub: string;
  email: string | null;
}

/** The person a Neon Auth JWT names, once its signature, issuer, audience and expiry check out. */
const verifyNeonToken = async (token: string): Promise<NeonIdentity> => {
  const s = settings();
  if (!s) throw new HttpError(404, 'Not found');
  try {
    const { payload } = await jwtVerify(token, keySet(s.jwks), { issuer: s.issuer, audience: s.issuer, algorithms: ['EdDSA'] });
    if (!payload.sub) throw new Error('no subject');
    if (payload.banned === true) throw new Error('banned');
    return { sub: payload.sub, email: typeof payload.email === 'string' ? payload.email : null };
  } catch {
    throw new HttpError(401, 'The email sign-in could not be confirmed. Please try again.', 'neon_auth_invalid');
  }
};

const tokenBody = z.object({ token: z.string().min(20).max(8192) });

/** GET /auth/neon/config: where the browser signs in (public, read by the sign-in screen). */
export const getNeonAuthConfig = (_db: Db, _req: Req, res: Res) => sendJson(res, 200, { url: settings()?.base ?? null });

/** POST /auth/neon { token }: signs in the family account this Neon Auth login was linked to. */
export const neonAuthLogin = async (db: Db, req: Req, res: Res) => {
  const { token } = tokenBody.parse(req.body);
  await throttle(db, `neonauth|${clientIp(req)}`, { max: 30, windowMinutes: 15, message: 'Too many tries. Please wait a few minutes.' });
  const { sub } = await verifyNeonToken(token);
  const [row] = await db.query<{ username: string; name: string; role: string; session_version: number }>(
    `SELECT username, name, role, session_version FROM users WHERE neon_auth_sub = $1`,
    [sub],
  );
  if (!row)
    throw new HttpError(
      403,
      'This email login is not linked to a FamilyFlow account yet. Sign in another way, then link it in Settings → Account security.',
      'neon_auth_not_linked',
    );
  const user: SessionUser = { username: row.username, name: row.name, role: isRole(row.role) ? row.role : 'User' };
  await issueSession(res, req, user, Number(row.session_version));
  sendJson(res, 200, { user });
};

/** GET /auth/neon/link: the email login linked to the signed-in account, if any. */
export const getNeonAuthLink = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const [row] = await db.query<{ neon_auth_email: string | null; neon_auth_sub: string | null }>(
    `SELECT neon_auth_email, neon_auth_sub FROM users WHERE username = $1`,
    [user.username],
  );
  sendJson(res, 200, { configured: neonAuthConfigured(), linked: row?.neon_auth_sub ? (row.neon_auth_email ?? '') : null });
};

/** POST /auth/neon/link { token }: links a Neon Auth login to the signed-in account (one login per account and the other way round). */
export const linkNeonAuth = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const { token } = tokenBody.parse(req.body);
  await throttle(db, `neonauth-link|${user.username}`, { max: 20, windowMinutes: 60, message: 'Too many tries. Please wait a while.' });
  const { sub, email } = await verifyNeonToken(token);
  const [taken] = await db.query<{ username: string }>(`SELECT username FROM users WHERE neon_auth_sub = $1 AND username <> $2`, [sub, user.username]);
  if (taken) throw new HttpError(409, 'That email login is already linked to another account.', 'neon_auth_taken');
  await db.query(`UPDATE users SET neon_auth_sub = $2, neon_auth_email = $3 WHERE username = $1`, [user.username, sub, email]);
  sendJson(res, 200, { linked: email ?? '' });
};

/** DELETE /auth/neon/link: the email login no longer signs in to this account. */
export const unlinkNeonAuth = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  await db.query(`UPDATE users SET neon_auth_sub = NULL, neon_auth_email = NULL WHERE username = $1`, [user.username]);
  sendJson(res, 200, { linked: null });
};
