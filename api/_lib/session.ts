import { jwtVerify, SignJWT } from 'jose';
import { isParent, isRole, type Role } from '../../shared/permissions.js';
import { type Db, getDb } from './db.js';
import { HttpError, isLocalHost, parseCookies, type Req, type Res } from './http.js';

const COOKIE = 'ff_session';
/** A session lasts two weeks from the last time the app was opened (see `renewSession`), not a fixed month from sign-in. */
const MAX_AGE_S = 60 * 60 * 24 * 14;
/** A token older than this is replaced by a fresh one the next time the app starts, so active people stay signed in. */
const RENEW_AFTER_S = 60 * 60 * 24 * 3;
/** How long one server instance trusts what it last read about an account (role, session version). */
const ACCOUNT_TTL_MS = 30_000;

export interface SessionUser {
  username: string;
  name: string;
  role: Role;
}

const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new HttpError(500, 'SESSION_SECRET must be set to at least 32 characters');
  return new TextEncoder().encode(s);
};

/** A signed session token. `sv` is the account's session version: bumping it in the database ends every session issued before (see signOutEverywhere). */
export const mintToken = (user: SessionUser, version: number, seconds: number): Promise<string> =>
  new SignJWT({ name: user.name, role: user.role, sv: version })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.username)
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(secret());

export const issueSession = async (res: Res, req: Req, user: SessionUser, version: number) => {
  const token = await mintToken(user, version, MAX_AGE_S);
  const secure = !isLocalHost(String(req.headers.host ?? '')) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_S}${secure}`);
};

export const clearSession = (res: Res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
};

interface Token {
  username: string;
  /** Session version the token was issued for. Tokens from before versions existed carry none, which means version 1. */
  version: number;
  issuedAt: number;
}

/**
 * The token of a request: the Authorization header when there is one (the Telegram Mini App on Telegram Web runs in a frame, where
 * browsers refuse cookies), otherwise the cookie. A header is never attached by a browser on its own, so it cannot be used for
 * cross-site request forgery the way a cookie can.
 */
const tokenOf = (req: Req): string | undefined => {
  const header = String(req.headers.authorization ?? '');
  return header.startsWith('Bearer ') ? header.slice(7) : parseCookies(req.headers.cookie)[COOKIE];
};

const readToken = async (req: Req): Promise<Token | null> => {
  const token = tokenOf(req);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (!payload.sub) return null;
    return { username: payload.sub, version: typeof payload.sv === 'number' ? payload.sv : 1, issuedAt: payload.iat ?? 0 };
  } catch {
    return null;
  }
};

interface Account {
  name: string;
  role: Role;
  version: number;
}

/** What each server instance last read about an account, per database, so a request does not always cost a query. */
const accounts = new WeakMap<Db, Map<string, { account: Account | null; at: number }>>();

const loadAccount = async (db: Db, username: string): Promise<Account | null> => {
  const perDb = accounts.get(db) ?? new Map<string, { account: Account | null; at: number }>();
  accounts.set(db, perDb);
  const hit = perDb.get(username);
  if (hit && Date.now() - hit.at < ACCOUNT_TTL_MS) return hit.account;
  const [row] = await db.query<{ name: string; role: string; session_version: number }>(`SELECT name, role, session_version FROM users WHERE username = $1`, [
    username,
  ]);
  const account: Account | null = row ? { name: row.name, role: isRole(row.role) ? row.role : 'User', version: Number(row.session_version) } : null;
  perDb.set(username, { account, at: Date.now() });
  return account;
};

/** Forget what was cached for an account (after its version or role changed on this instance). */
export const forgetAccount = (db: Db, username: string) => {
  accounts.get(db)?.delete(username);
};

/**
 * The signed-in person, or a 401. The cookie only proves who signed in and when; the account's role and whether it still
 * exists come from the database (cached for 30 s per server instance), so removing an account, demoting an admin or
 * signing out everywhere takes effect within half a minute instead of at the end of the cookie's life.
 */
export const readUser = async (req: Req): Promise<SessionUser | null> => {
  const token = await readToken(req);
  if (!token) return null;
  const account = await loadAccount(getDb(), token.username);
  if (!account || account.version !== token.version) return null;
  return { username: token.username, name: account.name, role: account.role };
};

export const requireUser = async (req: Req): Promise<SessionUser> => {
  const user = await readUser(req);
  if (!user) throw new HttpError(401, 'Sign in required', 'unauthenticated');
  return user;
};

/** The signed-in person, who must be a parent (Admin or User): the places that change the family's own information. */
export const requireParent = async (req: Req): Promise<SessionUser> => {
  const user = await requireUser(req);
  if (!isParent(user.role)) throw new HttpError(403, 'This account cannot do that', 'forbidden');
  return user;
};

/** Gives an active person a fresh cookie once the current one is a few days old, so a session lasts two weeks from last use. */
export const renewSession = async (req: Req, res: Res, user: SessionUser) => {
  const token = await readToken(req);
  if (!token || Date.now() / 1000 - token.issuedAt < RENEW_AFTER_S) return;
  await issueSession(res, req, user, token.version);
};

/** Ends every session of this account (all devices) and returns the new version; callers issue a fresh cookie for this device. */
export const signOutEverywhere = async (db: Db, username: string): Promise<number> => {
  const [row] = await db.query<{ session_version: number }>(
    `UPDATE users SET session_version = session_version + 1 WHERE username = $1 RETURNING session_version`,
    [username],
  );
  forgetAccount(db, username);
  if (!row) throw new HttpError(404, 'Account not found');
  return Number(row.session_version);
};
