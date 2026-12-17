/**
 * Where the bytes of attached photos and PDFs live. With Neon Object Storage set up, each file goes to the `uploads` bucket
 * (it branches with the database, so a preview branch has its own copy) and the `attachments.data` column keeps only
 * `neon-storage:<key>`. Without it, the column keeps the whole file as a data: URL, as before. Both kinds are read back
 * the same way, so old rows keep working and nothing has to be moved at once.
 *
 * The settings are the ones `neon env pull` writes (AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY,
 * AWS_REGION). Vercel keeps the AWS_* names for itself, so there the same values go under STORAGE_ENDPOINT,
 * STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY and STORAGE_REGION, which win when both are set.
 */
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { FetchHttpHandler } from '@smithy/fetch-http-handler';
import type { Db } from './db.js';

const BUCKET = process.env.STORAGE_BUCKET || 'uploads';
const PREFIX = 'attachments/';
const MARK = 'neon-storage:';
/** A stored file younger than this is never swept: its row may still be on its way. */
const SWEEP_GRACE_MS = 60 * 60 * 1000;

const settings = () => {
  const env = process.env;
  const endpoint = env.STORAGE_ENDPOINT || env.AWS_ENDPOINT_URL_S3;
  const accessKeyId = env.STORAGE_ACCESS_KEY_ID || (env.STORAGE_ENDPOINT ? undefined : env.AWS_ACCESS_KEY_ID);
  const secretAccessKey = env.STORAGE_SECRET_ACCESS_KEY || (env.STORAGE_ENDPOINT ? undefined : env.AWS_SECRET_ACCESS_KEY);
  // An endpoint is required: on Vercel and AWS the AWS_* keys alone are the platform's own, not Neon's.
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, accessKeyId, secretAccessKey, region: env.STORAGE_REGION || env.AWS_REGION || 'us-east-1' };
};

const fileStoreConfigured = (): boolean => settings() !== null;

let client: S3Client | null = null;
let clientFor = '';
const s3 = (): S3Client => {
  const s = settings();
  if (!s) throw new Error('Object storage is not set up');
  const key = `${s.endpoint}|${s.accessKeyId}|${s.region}`;
  if (!client || clientFor !== key) {
    // Neon speaks path-style S3 only. Requests go through fetch, like every other outside call the server makes.
    client = new S3Client({
      endpoint: s.endpoint,
      region: s.region,
      forcePathStyle: true,
      requestHandler: new FetchHttpHandler({ requestTimeout: 30_000 }),
      credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey },
    });
    clientFor = key;
  }
  return client;
};

const dataUrlRe = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s;

/**
 * Keeps one file and returns what goes in `attachments.data`: a pointer to the bucket when storage is set up, else the
 * data: URL itself.
 */
export const storeFile = async (id: string, mime: string, dataUrl: string): Promise<string> => {
  if (!fileStoreConfigured()) return dataUrl;
  const m = dataUrlRe.exec(dataUrl);
  if (!m) throw new Error('Not a base64 data: URL');
  const key = `${PREFIX}${id}`;
  await s3().send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: Buffer.from(m[2], 'base64'),
      ContentType: mime,
      // The id changes whenever the file does.
      CacheControl: 'private, max-age=31536000, immutable',
    }),
  );
  return `${MARK}${key}`;
};

const isStored = (data: string): boolean => data.startsWith(MARK);

/** The file behind a value of `attachments.data`, wherever it lives. Null when it is neither kind or the object is gone. */
export const readFile = async (data: string): Promise<{ mime: string; bytes: Buffer } | null> => {
  if (isStored(data)) {
    try {
      const res = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: data.slice(MARK.length) }));
      const bytes = await res.Body?.transformToByteArray();
      if (!bytes) return null;
      return { mime: res.ContentType || 'application/octet-stream', bytes: Buffer.from(bytes) };
    } catch (e) {
      if (e instanceof Error && (e.name === 'NoSuchKey' || e.name === 'NotFound')) return null;
      throw e;
    }
  }
  const m = dataUrlRe.exec(data);
  return m ? { mime: m[1], bytes: Buffer.from(m[2], 'base64') } : null;
};

/**
 * Deletes stored files that no row points at any more (a record, a memory or a policy deleted, a photo replaced, the
 * family's data wiped). Run by the daily job, so the many places that delete rows need not know about the bucket.
 */
export const sweepStoredFiles = async (db: Db, now = Date.now()): Promise<number> => {
  if (!fileStoreConfigured()) return 0;
  const kept = new Set(
    (await db.query<{ data: string }>(`SELECT data FROM attachments WHERE data LIKE $1`, [`${MARK}%`])).map((r) => r.data.slice(MARK.length)),
  );
  let removed = 0;
  let token: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: PREFIX, ContinuationToken: token }));
    const stale = (page.Contents ?? []).filter((o) => o.Key && !kept.has(o.Key) && (!o.LastModified || now - o.LastModified.getTime() > SWEEP_GRACE_MS));
    if (stale.length) {
      await s3().send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: stale.map((o) => ({ Key: o.Key as string })), Quiet: true } }));
      removed += stale.length;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return removed;
};
