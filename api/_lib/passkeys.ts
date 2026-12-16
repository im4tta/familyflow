import { createHash, randomUUID } from 'node:crypto';
import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { z } from 'zod';
import { isRole } from '../../shared/permissions.js';
import type { Db } from './db.js';
import { clientIp, HttpError, type Req, type Res, relyingParty, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { issueSession, requireUser, type SessionUser } from './session.js';

const RP_NAME = 'FamilyFlow';
const CHALLENGE_TTL_MIN = 5;

const clientChallenge = (response: { response: { clientDataJSON: string } }): string => {
  try {
    return JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString('utf8')).challenge;
  } catch {
    throw new HttpError(400, 'Malformed passkey response');
  }
};

const saveChallenge = async (db: Db, challenge: string, kind: 'register' | 'login', username: string | null) => {
  await db.query(`DELETE FROM auth_challenges WHERE expires_at < now()`);
  await db.query(`INSERT INTO auth_challenges (id, challenge, kind, username, expires_at) VALUES ($1,$2,$3,$4, now() + ($5 || ' minutes')::interval)`, [
    randomUUID(),
    challenge,
    kind,
    username,
    String(CHALLENGE_TTL_MIN),
  ]);
};

/** Challenges are single-use: consuming one deletes it, so a captured response cannot be replayed. */
const consumeChallenge = async (db: Db, challenge: string, kind: 'register' | 'login'): Promise<{ username: string | null }> => {
  const rows = await db.query<{ username: string | null }>(
    `DELETE FROM auth_challenges WHERE challenge = $1 AND kind = $2 AND expires_at > now() RETURNING username`,
    [challenge, kind],
  );
  if (!rows[0]) throw new HttpError(400, 'This sign-in request expired. Please try again.', 'challenge_expired');
  return rows[0];
};

const parseTransports = (raw: string | null): AuthenticatorTransport[] | undefined => {
  try {
    return raw ? (JSON.parse(raw) as AuthenticatorTransport[]) : undefined;
  } catch {
    return undefined;
  }
};

export const registrationOptions = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const { rpID } = relyingParty(req);
  const existing = await db.query<{ id: string; transports: string | null }>(`SELECT id, transports FROM passkey_credentials WHERE username = $1`, [
    user.username,
  ]);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.username,
    userDisplayName: user.name,
    userID: createHash('sha256').update(user.username).digest(),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: parseTransports(c.transports) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  await saveChallenge(db, options.challenge, 'register', user.username);
  sendJson(res, 200, options);
};

const registerBody = z.object({
  response: z.custom<RegistrationResponseJSON>((v) => typeof v === 'object' && v !== null),
  label: z.string().max(80).optional(),
});

export const verifyRegistration = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const { response, label } = registerBody.parse(req.body);
  const { rpID, origins } = relyingParty(req);
  const challenge = clientChallenge(response);
  const stored = await consumeChallenge(db, challenge, 'register');
  if (stored.username !== user.username) throw new HttpError(403, 'Passkey request belongs to another user');

  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    requireUserVerification: false,
  }).catch((e: Error) => {
    console.warn('Passkey registration rejected:', e.message);
    throw new HttpError(400, 'Passkey could not be verified', 'passkey_invalid');
  });
  if (!verification.verified) throw new HttpError(400, 'Passkey could not be verified', 'passkey_invalid');

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  await db.query(
    `INSERT INTO passkey_credentials (id, username, public_key, counter, transports, device_type, backed_up, label)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET public_key = EXCLUDED.public_key, counter = EXCLUDED.counter, transports = EXCLUDED.transports, label = EXCLUDED.label`,
    [
      credential.id,
      user.username,
      Buffer.from(credential.publicKey).toString('base64url'),
      credential.counter,
      JSON.stringify(credential.transports ?? []),
      credentialDeviceType,
      credentialBackedUp,
      label ?? 'Passkey',
    ],
  );
  sendJson(res, 200, { ok: true, id: credential.id });
};

export const authenticationOptions = async (db: Db, req: Req, res: Res) => {
  // Nobody is signed in yet, and every call stores a challenge: limit them per address so they cannot fill the table.
  await throttle(db, `passkey-options|${clientIp(req)}`, { max: 30 });
  const { rpID } = relyingParty(req);
  // No allowCredentials: the device offers whichever passkey it holds for this site, so no username is needed.
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
  await saveChallenge(db, options.challenge, 'login', null);
  sendJson(res, 200, options);
};

const loginBody = z.object({ response: z.custom<AuthenticationResponseJSON>((v) => typeof v === 'object' && v !== null) });

export const verifyAuthentication = async (db: Db, req: Req, res: Res) => {
  await throttle(db, `passkey-verify|${clientIp(req)}`, { max: 30 });
  const { response } = loginBody.parse(req.body);
  const { rpID, origins } = relyingParty(req);
  const challenge = clientChallenge(response);
  await consumeChallenge(db, challenge, 'login');

  const rows = await db.query<{
    id: string;
    username: string;
    public_key: string;
    counter: string;
    transports: string | null;
    name: string;
    role: string;
    session_version: number;
  }>(
    `SELECT c.id, c.username, c.public_key, c.counter, c.transports, u.name, u.role, u.session_version FROM passkey_credentials c JOIN users u ON u.username = c.username WHERE c.id = $1`,
    [response.id],
  );
  const cred = rows[0];
  if (!cred) throw new HttpError(401, 'This passkey is not registered. Sign in with your password and add it in Settings.', 'unknown_passkey');

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    credential: {
      id: cred.id,
      publicKey: Buffer.from(cred.public_key, 'base64url'),
      counter: Number(cred.counter),
      transports: parseTransports(cred.transports),
    },
    requireUserVerification: false,
  }).catch((e: Error) => {
    console.warn('Passkey sign-in rejected:', e.message);
    throw new HttpError(401, 'Passkey could not be verified', 'passkey_invalid');
  });
  if (!verification.verified) throw new HttpError(401, 'Passkey could not be verified', 'passkey_invalid');

  await db.query(`UPDATE passkey_credentials SET counter = $2, last_used_at = now() WHERE id = $1`, [cred.id, verification.authenticationInfo.newCounter]);
  const user: SessionUser = { username: cred.username, name: cred.name, role: isRole(cred.role) ? cred.role : 'User' };
  await issueSession(res, req, user, Number(cred.session_version));
  sendJson(res, 200, { user });
};

export const listPasskeys = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  const rows = await db.query(
    `SELECT id, label, device_type, backed_up, created_at, last_used_at FROM passkey_credentials WHERE username = $1 ORDER BY created_at DESC`,
    [user.username],
  );
  sendJson(res, 200, {
    passkeys: rows.map((r) => ({
      id: r.id,
      label: r.label,
      deviceType: r.device_type,
      backedUp: r.backed_up,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
    })),
  });
};

export const deletePasskey = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireUser(req);
  const rows = await db.query(`DELETE FROM passkey_credentials WHERE id = $1 AND username = $2 RETURNING id`, [id, user.username]);
  if (!rows.length) throw new HttpError(404, 'Passkey not found');
  sendJson(res, 200, { ok: true });
};
