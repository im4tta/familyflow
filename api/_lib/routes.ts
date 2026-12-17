import { z } from 'zod';
import { INITIAL_CAREGIVERS } from '../../shared/constants.js';
import { phnomPenhDate } from '../../shared/dates.js';
import { isParent } from '../../shared/permissions.js';
import { mergeExpensesSchema, RESOURCE_NAMES, RESOURCE_SCHEMAS, type ResourceName, settingsSchema, statementImportSchema } from '../../shared/schemas.js';
import type { Expense } from '../../shared/types.js';
import { announceAdded, announceStatement } from './announce.js';
import { seedUsers, verifyReauth } from './auth.js';
import { checkBudget } from './budget.js';
import { runChoreTick } from './choreTick.js';
import { type Db, databaseRegion } from './db.js';
import { sweepStoredFiles } from './fileStore.js';
import { pruneShares } from './household.js';
import { clientIp, fileHeaders, HttpError, type Req, type Res, safeEqual, sendJson, sendJsonRevalidated } from './http.js';
import { remindMedicine } from './medicineReminders.js';
import {
  importStatement,
  loadBootstrap,
  loadLimitedBootstrap,
  loadPhoto,
  mergeExpenses,
  remove,
  saveAvatar,
  saveSettings,
  upsert,
  wipeFamilyData,
} from './models.js';
import { prune as pruneAttempts, throttle } from './rateLimit.js';
import { generateRecurringExpenses } from './recurring.js';
import { runReminders } from './reminders.js';
import { issueSession, renewSession, requireUser, signOutEverywhere } from './session.js';
import { pruneTelegramLog } from './telegramBot.js';

const seeded = new WeakSet<Db>();

/** First-run setup: create accounts from FAMILY_USERS and the starter family members (only into an empty table). */
export const firstRun = async (db: Db) => {
  if (seeded.has(db)) return;
  // Both checks in one round trip: this runs on every cold start, before the first request can be answered.
  const [users, has] = await db.batch([{ text: `SELECT username FROM users` }, { text: `SELECT 1 FROM schema_meta WHERE key = 'family_seeded'` }]);
  await seedUsers(db, new Set(users.map((r) => String(r.username).toLowerCase())));
  if (!has.length) {
    const count = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM caregivers`);
    if (Number(count[0].n) === 0) for (const c of INITIAL_CAREGIVERS) await upsert(db, 'caregivers', c);
    await db.query(`INSERT INTO schema_meta (key, value) VALUES ('family_seeded', '1') ON CONFLICT (key) DO NOTHING`);
  }
  seeded.add(db);
};

export const bootstrap = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const [boot, users] = await Promise.all([
    isParent(session.role) ? loadBootstrap(db, session.username) : loadLimitedBootstrap(db, session.username),
    db.query(`SELECT username FROM users WHERE username = $1`, [session.username]),
  ]);
  if (!users.length) throw new HttpError(401, 'Account no longer exists', 'unauthenticated');
  // Opening the app keeps an active session going: a cookie a few days old is replaced by a fresh two-week one.
  await renewSession(req, res, session);
  sendJsonRevalidated(req, res, { user: session, ...boot });
};

/** POST /auth/logout-all: ends every session of this account on every device, and keeps this one signed in. */
export const logoutEverywhere = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const version = await signOutEverywhere(db, session.username);
  await issueSession(res, req, session, version);
  sendJson(res, 200, { ok: true });
};

const isResource = (v: string): v is ResourceName => (RESOURCE_NAMES as string[]).includes(v);

/**
 * POST /api/csp-report: browsers send a short report here when the Content-Security-Policy-Report-Only header in vercel.json
 * sees something it would block. No sign-in is needed (the browser sends it by itself), so it is limited per address and
 * only writes to the server log (Vercel -> Logs), never to the database.
 */
export const cspReport = async (db: Db, req: Req, res: Res) => {
  await throttle(db, `csp|${clientIp(req)}`, { max: 60, windowMinutes: 60 });
  let body: any = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const raw = (Array.isArray(body) ? body[0]?.body : (body?.['csp-report'] ?? body)) ?? {};
  const field = (...names: string[]) => String(names.map((n) => raw?.[n]).find((v) => v !== undefined) ?? '').slice(0, 200);
  console.warn(
    `CSP report: ${field('effective-directive', 'effectiveDirective', 'violated-directive')} blocked ${field('blocked-uri', 'blockedURL')} on ${field('document-uri', 'documentURL')}`,
  );
  sendJson(res, 200, { ok: true });
};

export const putResource = async (db: Db, req: Req, res: Res, resource: string, id: string) => {
  const session = await requireUser(req);
  if (!isResource(resource)) throw new HttpError(404, 'Unknown resource');
  const value = RESOURCE_SCHEMAS[resource].parse(req.body) as any;
  if (value.id !== id) throw new HttpError(400, 'Record id does not match the URL');

  const inserted = await upsert(db, resource, value);
  if (resource === 'expenses' && value.isSubscription) await generateRecurringExpenses(db, phnomPenhDate());
  if (resource === 'expenses') await checkBudget(db);

  if (inserted) await announceAdded(db, session, resource, value, id);
  sendJson(res, 200, { ok: true, inserted });
};

/** A bank statement: its summary plus the expenses chosen from it, saved together, and one alert for the family. */
export const postStatement = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const { statement, expenses, links } = statementImportSchema.parse(req.body);
  const added = await importStatement(
    db,
    {
      ...statement,
      account: statement.account ?? undefined,
      openingBalance: statement.openingBalance ?? undefined,
      closingBalance: statement.closingBalance ?? undefined,
      fileName: statement.fileName ?? undefined,
    },
    expenses as Expense[],
    session.username,
    links.map((l) => ({ ...l, details: l.details ?? undefined })),
  );
  if (added > 0) {
    await announceStatement(db, session, statement, added);
    await checkBudget(db);
  }
  sendJson(res, 200, { ok: true, added, skipped: expenses.length - added });
};

/** Keeps the hand-entered record of a payment that was also imported from the bank, and deletes the bank copy. */
export const postMergeExpenses = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  const { keep, remove: bankCopy } = mergeExpensesSchema.parse(req.body);
  if (!(await mergeExpenses(db, keep, bankCopy))) throw new HttpError(404, 'One of these expenses no longer exists');
  await checkBudget(db);
  sendJson(res, 200, { ok: true });
};

export const deleteResource = async (db: Db, req: Req, res: Res, resource: string, id: string) => {
  await requireUser(req);
  if (!isResource(resource)) throw new HttpError(404, 'Unknown resource');
  sendJson(res, 200, { ok: true, deleted: await remove(db, resource, id) });
};

export const putSettings = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  await saveSettings(db, session.username, settingsSchema.parse(req.body), session.role === 'Admin');
  sendJson(res, 200, { ok: true });
};

export const putAvatar = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const { avatar } = z
    .object({
      avatar: z
        .string()
        .regex(/^data:image\/(jpeg|png|webp);base64,/)
        .max(1_500_000),
    })
    .parse(req.body);
  await saveAvatar(db, session.username, avatar);
  sendJson(res, 200, { ok: true });
};

export const getPhoto = async (db: Db, req: Req, res: Res, parts: string[]) => {
  await requireUser(req);
  const [kind, id, sub] = parts.map(decodeURIComponent);
  if (!kind || !id) throw new HttpError(404, 'Photo not found');
  const { mime, bytes } = await loadPhoto(db, kind, id, sub);
  res.status(200);
  res.setHeader('Content-Type', mime);
  fileHeaders(res, 'image');
  // The URL carries a content hash (?v=...), so a changed photo gets a new URL and old ones can be cached forever.
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(bytes);
};

export const health = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const started = performance.now();
  const rows = await db.query<{ version: string }>(`SELECT version() AS version`);
  sendJson(res, 200, {
    ok: true,
    database: session.role === 'Admin' ? rows[0].version : 'connected',
    // Where the function ran and where the database lives: they should be the same area, close to the family.
    serverRegion: process.env.VERCEL_REGION ?? null,
    databaseRegion: databaseRegion(),
    databaseMs: Math.round(performance.now() - started),
  });
};

export const adminReset = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  if (session.role !== 'Admin') throw new HttpError(403, 'Admins only');
  const { password } = z.object({ password: z.string().max(200), confirm: z.literal('DELETE') }).parse(req.body);
  await verifyReauth(db, session.username, password);
  await wipeFamilyData(db);
  sendJson(res, 200, { ok: true });
};

/** GET /api/cron/tick: the task reminders only (every few minutes from an outside timer). */
export const cronTick = async (db: Db, req: Req, res: Res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(String(req.headers.authorization ?? ''), `Bearer ${secret}`)) throw new HttpError(401, 'Unauthorized');
  sendJson(res, 200, { ...(await runChoreTick(db)), medicine: await remindMedicine(db) });
};

export const cronReminders = async (db: Db, req: Req, res: Res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(String(req.headers.authorization ?? ''), `Bearer ${secret}`)) throw new HttpError(401, 'Unauthorized');
  const result = await runReminders(db);
  await pruneTelegramLog(db);
  await pruneAttempts(db);
  await pruneShares(db);
  // Files in Neon Object Storage whose rows were deleted since yesterday (a failure here must not stop the reminders).
  const filesSwept = await sweepStoredFiles(db).catch((e: unknown) => {
    console.error('sweep stored files', e);
    return 0;
  });
  sendJson(res, 200, { ...result, filesSwept });
};
