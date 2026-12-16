import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Passwords are stored as `scrypt$<N>$<salt>$<key>` (r = 8, p = 1). N is the CPU/memory cost and is read back from each
 * stored hash when checking, so the cost can be raised later without locking anyone out: a login with an older, cheaper
 * hash succeeds and the hash is then replaced by one at the current cost (see `needsRehash`).
 *
 * Default N = 2^16 (64 MiB, about a third of a second): five times the work of the 2^14 used before. Set
 * PASSWORD_SCRYPT_LOG_N (13 to 18) to change it, for example 17 for OWASP's first choice on a larger function.
 */
const KEYLEN = 64;
const R = 8;
const MIN_LOG_N = 10;
const MAX_LOG_N = 20;

export const targetCost = (): number => {
  const log = Number(process.env.PASSWORD_SCRYPT_LOG_N);
  return 2 ** (Number.isInteger(log) && log >= 13 && log <= 18 ? log : 16);
};

const derive = (password: string, salt: Buffer, cost: number): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password, salt, KEYLEN, { N: cost, r: R, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

const costOf = (stored: string): number | null => {
  const [scheme, n] = stored.split('$');
  const cost = Number(n);
  return scheme === 'scrypt' && Number.isInteger(cost) && cost >= 2 ** MIN_LOG_N && cost <= 2 ** MAX_LOG_N && (cost & (cost - 1)) === 0 ? cost : null;
};

export const hashPassword = async (password: string, cost = targetCost()): Promise<string> => {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return `scrypt$${cost}$${salt.toString('base64')}$${key.toString('base64')}`;
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [, , saltB64, keyB64] = stored.split('$');
  const cost = costOf(stored);
  if (!cost || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await derive(password, Buffer.from(saltB64, 'base64'), cost);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

/** True when a stored hash was made at a lower cost than today's, so the next successful login should replace it. */
export const needsRehash = (stored: string): boolean => {
  const cost = costOf(stored);
  return cost !== null && cost < targetCost();
};

/** A hash nobody knows the password of, at today's cost: checked when the username does not exist so the timing is the same. */
export const decoyHash = (): string => `scrypt$${targetCost()}$AAAAAAAAAAAAAAAAAAAAAA==$AAAA`;
