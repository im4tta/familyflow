import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { unzlibSync } from 'fflate';
import jsQR from 'jsqr';
import type { Db } from '../api/_lib/db';

let shared: PGlite | null = null;

/**
 * In-memory Postgres (real SQL semantics: jsonb, ON CONFLICT, xmax) behind the same interface as the Neon driver.
 * The engine boots once per test file; each call returns a clean database (tables emptied, schema kept).
 */
export const memoryDb = async (): Promise<Db> => {
  if (!shared) {
    shared = new PGlite();
    await shared.waitReady;
  }
  const pg = shared;
  const tables = (await pg.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_meta'`)).rows;
  if (tables.length) await pg.exec(`TRUNCATE ${tables.map((t) => t.tablename).join(', ')} RESTART IDENTITY CASCADE`);
  await pg.exec(
    `DO $$ BEGIN IF to_regclass('schema_meta') IS NOT NULL THEN DELETE FROM schema_meta WHERE key IN ('family_seeded', 'policies_seeded', 'chore_tick', 'chore_tick_gap', 'backup_last') OR key LIKE 'backup_sent:%'; END IF; END $$`,
  );
  return {
    query: async (text, params = []) => (await pg.query(text, params as any[])).rows as any[],
    batch: async (statements) =>
      pg.transaction(async (tx) => {
        const out: any[][] = [];
        for (const s of statements) out.push((await tx.query(s.text, (s.params ?? []) as any[])).rows as any[]);
        return out;
      }),
  };
};

export const mkReq = (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): any => ({
  method: o.method ?? 'GET',
  url: o.url,
  body: o.body,
  headers: { host: 'localhost:3000', origin: 'http://localhost:3000', ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.headers ?? {}) },
  socket: { remoteAddress: '203.0.113.9' },
});

export interface Captured {
  status: number;
  headers: Record<string, string>;
  body: any;
}

export const mkRes = () => {
  const out: Captured = { status: 200, headers: {}, body: undefined };
  const res: any = {
    status(c: number) {
      out.status = c;
      return res;
    },
    setHeader(k: string, v: string) {
      out.headers[k.toLowerCase()] = v;
    },
    json(b: unknown) {
      out.body = b;
      return res;
    },
    send(b: unknown) {
      out.body = b;
      return res;
    },
  };
  return { res, out };
};

// ---------- a software passkey (what a phone's secure enclave does), used to exercise the real WebAuthn verification ----------
const cbor = (v: any): Buffer => {
  const head = (major: number, n: number) => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  };
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, val]) => [cbor(k), cbor(val)])]);
  throw new Error('unsupported cbor value');
};

const b64u = (b: Buffer) => b.toString('base64url');

export class VirtualAuthenticator {
  private keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  readonly credentialId = randomBytes(32);
  private counter = 0;

  constructor(
    private rpID = 'localhost',
    private origin = 'http://localhost:3000',
  ) {}

  private rpHash = () => createHash('sha256').update(this.rpID).digest();

  private cose = (): Buffer => {
    const jwk = this.keys.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    return cbor(
      new Map<number, any>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, 'base64url')],
        [-3, Buffer.from(jwk.y, 'base64url')],
      ]),
    );
  };

  private clientData = (type: string, challenge: string, origin = this.origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

  create(challenge: string) {
    const attested = Buffer.concat([
      this.rpHash(),
      Buffer.from([0x45]),
      Buffer.alloc(4),
      Buffer.alloc(16),
      Buffer.from([0, this.credentialId.length]),
      this.credentialId,
      this.cose(),
    ]);
    const attestationObject = cbor(
      new Map<string, any>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', attested],
      ]),
    );
    return {
      id: b64u(this.credentialId),
      rawId: b64u(this.credentialId),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(this.clientData('webauthn.create', challenge)), attestationObject: b64u(attestationObject), transports: ['internal'] },
    };
  }

  get(challenge: string, opts: { origin?: string } = {}) {
    this.counter += 1;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([this.rpHash(), Buffer.from([0x05]), counter]);
    const clientDataJSON = this.clientData('webauthn.get', challenge, opts.origin);
    const signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]), this.keys.privateKey);
    return {
      id: b64u(this.credentialId),
      rawId: b64u(this.credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature) },
    };
  }
}

/**
 * Reads a QR code out of a PNG written by `qrPng` (8-bit greyscale, no filters) with a real QR decoder, and returns what it says.
 * Used to prove that what the bot sends can be scanned.
 */
export const decodeQrPng = (png: Uint8Array): string | null => {
  const view = new DataView(png.buffer, png.byteOffset);
  const size = view.getUint32(16);
  const idatLength = view.getUint32(33);
  const raw = unzlibSync(png.subarray(41, 41 + idatLength));
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const g = raw[y * (size + 1) + 1 + x];
      rgba.set([g, g, g, 255], (y * size + x) * 4);
    }
  return jsQR(rgba, size, size)?.data ?? null;
};
