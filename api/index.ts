import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ZodError } from 'zod';
import { enforceAccess } from './_lib/access.js';
import { getAskInfo, postAsk } from './_lib/ask.js';
import { getAttachment } from './_lib/attachments.js';
import { changePassword, login, logout } from './_lib/auth.js';
import { getBackupStatus, getExportChunk, getExportManifest, postBackupNow } from './_lib/backup.js';
import { postWaterScan } from './_lib/billScan.js';
import { getBoard, getBoardSummary, postBoardAction, putBoard } from './_lib/board.js';
import { deleteChore, getChores, postDoNow, postRunAction, putChore } from './_lib/chores.js';
import { getDb } from './_lib/db.js';
import { deleteFamilyDate, getFamilyDates, putDateSettings, putFamilyDate } from './_lib/familyDates.js';
import { deleteContact, deleteLocation, deleteShare, getHousehold, getSharedPlace, postShare, putContact, putLocation } from './_lib/household.js';
import { assertSameOrigin, HttpError, sendJson, withoutNul } from './_lib/http.js';
import { getIllnessPdf, postIllnessPdfToTelegram } from './_lib/illnessPdf.js';
import { postLabScan } from './_lib/labScan.js';
import { postLiveBoard } from './_lib/live.js';
import { deleteLoan, deleteLoanPayment, getLoans, putLoan, putLoanPayment } from './_lib/loans.js';
import { getMedicineInfo, postMedicineParse } from './_lib/medicine.js';
import { deleteMember, getMembers, postInvite, postMember, putMember } from './_lib/members.js';
import { deleteMemory, getMemories, putMemory } from './_lib/memories.js';
import { copyFromOld, copyStatus } from './_lib/migrate.js';
import { getMonthlyPdf } from './_lib/monthlyPdf.js';
import { getNeonAuthConfig, getNeonAuthLink, linkNeonAuth, neonAuthLogin, unlinkNeonAuth } from './_lib/neonAuth.js';
import { authenticationOptions, deletePasskey, listPasskeys, registrationOptions, verifyAuthentication, verifyRegistration } from './_lib/passkeys.js';
import { deletePocketEntry, getPocket, postPocketDecision, postPocketEntry, postPocketRequest, putPocketPlan } from './_lib/pocket.js';
import { deletePayment, deletePolicy, deletePolicyAttachment, getPolicies, postPolicyAttachment, putPayment, putPolicy } from './_lib/policies.js';
import { listNotifications, markRead, pushConfig, sendTest, subscribe, unsubscribe } from './_lib/push.js';
import { postPushGive } from './_lib/pushGive.js';
import { deleteRecord, deleteRecordFile, getRecordFiles, getRecords, postRecordFile, putRecord } from './_lib/records.js';
import {
  adminReset,
  bootstrap,
  cronReminders,
  cronTick,
  cspReport,
  deleteResource,
  firstRun,
  getPhoto,
  health,
  logoutEverywhere,
  postMergeExpenses,
  postStatement,
  putAvatar,
  putResource,
  putSettings,
} from './_lib/routes.js';
import { deleteSavingsEntry, deleteSavingsGoal, getSavings, putSavingsEntry, putSavingsGoal } from './_lib/savings.js';
import { ensureSchema } from './_lib/schema.js';
import { postBought } from './_lib/shopping.js';
import { createTelegramLink, deleteTelegramChat, setupTelegram, telegramStatus, testAi } from './_lib/telegram.js';
import { telegramWebhook } from './_lib/telegramBot.js';
import { pollTelegramSignIn, startTelegramSignIn } from './_lib/telegramSignIn.js';
import { telegramLogin } from './_lib/tma.js';
import { getTripPlan, putTripPlan } from './_lib/tripPlan.js';

export const config = { maxDuration: 60 };

/**
 * One serverless function for the whole API (Vercel's free plan caps the number of functions, and one function
 * means one warm instance instead of a cold start per route).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // A browser files a policy report on its own, from whichever page was open, so it is exempt from the same-origin rule.
    if (!/^\/api\/csp-report\/?$/.test(url.pathname)) assertSameOrigin(req);
    if (req.body && typeof req.body === 'object') req.body = withoutNul(req.body);
    const parts = url.pathname
      .replace(/^\/api\/?/, '')
      .split('/')
      .filter(Boolean);
    const route = `${req.method} /${parts.join('/')}`;
    const db = getDb();
    try {
      await ensureSchema(db);
      await firstRun(db);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      console.error('Database unavailable', e);
      throw new HttpError(503, 'Cannot reach the database. Check DATABASE_URL in Vercel (the current Neon connection string), then redeploy.', 'database');
    }

    // A child or a guest may make only the few requests listed in access.ts; for everyone else this changes nothing.
    await enforceAccess(req, route);

    const [a, b, c, d] = parts;
    switch (true) {
      case route === 'GET /bootstrap':
        return await bootstrap(db, req, res);
      case route === 'POST /csp-report':
        return await cspReport(db, req, res);
      case route === 'POST /auth/login':
        return await login(db, req, res);
      case route === 'POST /auth/telegram':
        return await telegramLogin(db, req, res);
      case route === 'POST /auth/telegram/start':
        return await startTelegramSignIn(db, req, res);
      case route === 'POST /auth/telegram/poll':
        return await pollTelegramSignIn(db, req, res);
      case route === 'GET /auth/neon/config':
        return getNeonAuthConfig(db, req, res);
      case route === 'POST /auth/neon':
        return await neonAuthLogin(db, req, res);
      case route === 'GET /auth/neon/link':
        return await getNeonAuthLink(db, req, res);
      case route === 'POST /auth/neon/link':
        return await linkNeonAuth(db, req, res);
      case route === 'DELETE /auth/neon/link':
        return await unlinkNeonAuth(db, req, res);
      case route === 'GET /members':
        return await getMembers(db, req, res);
      case route === 'POST /members':
        return await postMember(db, req, res);
      case req.method === 'PUT' && a === 'members' && !!b && !c:
        return await putMember(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'members' && !!b && !c:
        return await deleteMember(db, req, res, decodeURIComponent(b));
      case req.method === 'POST' && a === 'members' && !!b && c === 'invite':
        return await postInvite(db, req, res, decodeURIComponent(b));
      case route === 'POST /auth/logout':
        return logout(db, req, res);
      case route === 'POST /auth/password':
        return await changePassword(db, req, res);
      case route === 'POST /auth/logout-all':
        return await logoutEverywhere(db, req, res);
      case route === 'POST /auth/passkey/login/options':
        return await authenticationOptions(db, req, res);
      case route === 'POST /auth/passkey/login/verify':
        return await verifyAuthentication(db, req, res);
      case route === 'POST /auth/passkey/register/options':
        return await registrationOptions(db, req, res);
      case route === 'POST /auth/passkey/register/verify':
        return await verifyRegistration(db, req, res);
      case route === 'GET /passkeys':
        return await listPasskeys(db, req, res);
      case req.method === 'DELETE' && a === 'passkeys' && !!b:
        return await deletePasskey(db, req, res, decodeURIComponent(b));
      case req.method === 'PUT' && a === 'data' && !!b && !!c:
        return await putResource(db, req, res, b, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'data' && !!b && !!c:
        return await deleteResource(db, req, res, b, decodeURIComponent(c));
      case route === 'POST /import/statement':
        return await postStatement(db, req, res);
      case route === 'POST /scan/water':
        return await postWaterScan(db, req, res);
      case route === 'POST /scan/lab':
        return await postLabScan(db, req, res);
      case route === 'POST /medicine/parse':
        return await postMedicineParse(db, req, res);
      case route === 'GET /medicine/info':
        return await getMedicineInfo(db, req, res);
      case route === 'POST /expenses/merge':
        return await postMergeExpenses(db, req, res);
      case route === 'GET /board/summary':
        return await getBoardSummary(db, req, res);
      case route === 'POST /live/board':
        return await postLiveBoard(db, req, res);
      case route === 'GET /board':
        return await getBoard(db, req, res);
      case route === 'PUT /board':
        return await putBoard(db, req, res);
      case route === 'POST /board/actions':
        return await postBoardAction(db, req, res);
      case route === 'GET /policies':
        return await getPolicies(db, req, res);
      case req.method === 'PUT' && a === 'policies' && !!b && !c:
        return await putPolicy(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'policies' && !!b && !c:
        return await deletePolicy(db, req, res, decodeURIComponent(b));
      case req.method === 'PUT' && a === 'policies' && !!b && c === 'payments' && !!d:
        return await putPayment(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'DELETE' && a === 'policies' && !!b && c === 'payments' && !!d:
        return await deletePayment(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'POST' && a === 'policies' && !!b && c === 'attachments' && !d:
        return await postPolicyAttachment(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'policies' && !!b && c === 'attachments' && !!d:
        return await deletePolicyAttachment(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'GET' && a === 'attachment' && !!b:
        return await getAttachment(db, req, res, decodeURIComponent(b));
      case route === 'GET /savings':
        return await getSavings(db, req, res);
      case req.method === 'PUT' && a === 'savings' && !!b && !c:
        return await putSavingsGoal(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'savings' && !!b && !c:
        return await deleteSavingsGoal(db, req, res, decodeURIComponent(b));
      case req.method === 'PUT' && a === 'savings' && !!b && c === 'entries' && !!d:
        return await putSavingsEntry(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'DELETE' && a === 'savings' && !!b && c === 'entries' && !!d:
        return await deleteSavingsEntry(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case route === 'GET /loans':
        return await getLoans(db, req, res);
      case req.method === 'PUT' && a === 'loans' && !!b && !c:
        return await putLoan(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'loans' && !!b && !c:
        return await deleteLoan(db, req, res, decodeURIComponent(b));
      case req.method === 'PUT' && a === 'loans' && !!b && c === 'payments' && !!d:
        return await putLoanPayment(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'DELETE' && a === 'loans' && !!b && c === 'payments' && !!d:
        return await deleteLoanPayment(db, req, res, decodeURIComponent(b), decodeURIComponent(d));
      case req.method === 'POST' && a === 'shopping' && !!b && c === 'bought' && !d:
        return await postBought(db, req, res, decodeURIComponent(b));
      case route === 'GET /pocket':
        return await getPocket(db, req, res);
      case req.method === 'PUT' && a === 'pocket' && b === 'plan' && !!c && !d:
        return await putPocketPlan(db, req, res, decodeURIComponent(c));
      case route === 'POST /pocket/entries':
        return await postPocketEntry(db, req, res);
      case req.method === 'DELETE' && a === 'pocket' && b === 'entries' && !!c && !d:
        return await deletePocketEntry(db, req, res, decodeURIComponent(c));
      case route === 'POST /pocket/requests':
        return await postPocketRequest(db, req, res);
      case req.method === 'POST' && a === 'pocket' && b === 'requests' && !!c && d === 'decision':
        return await postPocketDecision(db, req, res, decodeURIComponent(c));
      case route === 'GET /records':
        return await getRecords(db, req, res, url.searchParams);
      case req.method === 'PUT' && a === 'records' && !!b && !!c && !d:
        return await putRecord(db, req, res, b, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'records' && !!b && !!c && !d:
        return await deleteRecord(db, req, res, b, decodeURIComponent(c));
      case req.method === 'GET' && a === 'records' && !!b && !!c && d === 'files':
        return await getRecordFiles(db, req, res, b, decodeURIComponent(c));
      case req.method === 'POST' && a === 'records' && !!b && !!c && d === 'files':
        return await postRecordFile(db, req, res, b, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'records' && !!b && !!c && d === 'files' && !!parts[4]:
        return await deleteRecordFile(db, req, res, b, decodeURIComponent(c), decodeURIComponent(parts[4]));
      case route === 'GET /trip-plan':
        return await getTripPlan(db, req, res);
      case route === 'PUT /trip-plan':
        return await putTripPlan(db, req, res);
      case route === 'GET /dates':
        return await getFamilyDates(db, req, res);
      case route === 'PUT /dates-settings':
        return await putDateSettings(db, req, res);
      case req.method === 'PUT' && a === 'dates' && !!b && !c:
        return await putFamilyDate(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'dates' && !!b && !c:
        return await deleteFamilyDate(db, req, res, decodeURIComponent(b));
      case route === 'GET /household':
        return await getHousehold(db, req, res);
      case req.method === 'PUT' && a === 'household' && b === 'locations' && !!c && !d:
        return await putLocation(db, req, res, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'household' && b === 'locations' && !!c && !d:
        return await deleteLocation(db, req, res, decodeURIComponent(c));
      case req.method === 'POST' && a === 'household' && b === 'locations' && !!c && d === 'shares':
        return await postShare(db, req, res, decodeURIComponent(c));
      case req.method === 'PUT' && a === 'household' && b === 'contacts' && !!c:
        return await putContact(db, req, res, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'household' && b === 'contacts' && !!c:
        return await deleteContact(db, req, res, decodeURIComponent(c));
      case req.method === 'DELETE' && a === 'household' && b === 'shares' && !!c:
        return await deleteShare(db, req, res, decodeURIComponent(c));
      case req.method === 'GET' && a === 'share' && !!b && !c:
        return await getSharedPlace(db, req, res, decodeURIComponent(b));
      case route === 'GET /memories':
        return await getMemories(db, req, res);
      case req.method === 'PUT' && a === 'memories' && !!b:
        return await putMemory(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'memories' && !!b:
        return await deleteMemory(db, req, res, decodeURIComponent(b));
      case route === 'PUT /settings':
        return await putSettings(db, req, res);
      case route === 'PUT /profile/avatar':
        return await putAvatar(db, req, res);
      case req.method === 'GET' && a === 'photo':
        return await getPhoto(db, req, res, [b, c, d].filter(Boolean));
      case route === 'GET /push/config':
        return pushConfig(db, req, res);
      case route === 'POST /push/subscribe':
        return await subscribe(db, req, res);
      case route === 'POST /push/unsubscribe':
        return await unsubscribe(db, req, res);
      case route === 'POST /push/give':
        return await postPushGive(db, req, res);
      case route === 'POST /push/test':
        return await sendTest(db, req, res);
      case route === 'GET /notifications':
        return await listNotifications(db, req, res);
      case route === 'POST /notifications/read':
        return await markRead(db, req, res);
      case route === 'GET /health':
        return await health(db, req, res);
      case route === 'POST /admin/reset':
        return await adminReset(db, req, res);
      case route === 'GET /admin/copy-old':
        return await copyStatus(db, req, res);
      case route === 'POST /admin/copy-old':
        return await copyFromOld(db, req, res);
      case route === 'GET /backup':
        return await getBackupStatus(db, req, res);
      case route === 'POST /backup/telegram':
        return await postBackupNow(db, req, res);
      case route === 'GET /export':
        return await getExportManifest(db, req, res);
      case req.method === 'GET' && a === 'export' && b === 'table' && !!c:
        return await getExportChunk(db, req, res, decodeURIComponent(c));
      case route === 'GET /ask':
        return await getAskInfo(db, req, res);
      case route === 'POST /ask':
        return await postAsk(db, req, res);
      case route === 'GET /report/monthly':
        return await getMonthlyPdf(db, req, res);
      case route === 'GET /report/illness':
        return await getIllnessPdf(db, req, res);
      case route === 'POST /report/illness/telegram':
        return await postIllnessPdfToTelegram(db, req, res);
      case route === 'POST /telegram/webhook':
        return await telegramWebhook(db, req, res);
      case route === 'GET /telegram/status':
        return await telegramStatus(db, req, res);
      case route === 'POST /telegram/test-ai':
        return await testAi(db, req, res);
      case route === 'POST /telegram/link':
        return await createTelegramLink(db, req, res);
      case route === 'POST /telegram/setup':
        return await setupTelegram(db, req, res);
      case req.method === 'DELETE' && a === 'telegram' && b === 'chats' && !!c:
        return await deleteTelegramChat(db, req, res, decodeURIComponent(c));
      case route === 'GET /chores':
        return await getChores(db, req, res);
      case req.method === 'PUT' && a === 'chores' && !!b && !c:
        return await putChore(db, req, res, decodeURIComponent(b));
      case req.method === 'DELETE' && a === 'chores' && !!b && !c:
        return await deleteChore(db, req, res, decodeURIComponent(b));
      case req.method === 'POST' && a === 'chores' && b === 'runs' && !!c:
        return await postRunAction(db, req, res, decodeURIComponent(c));
      case req.method === 'POST' && a === 'chores' && !!b && c === 'do':
        return await postDoNow(db, req, res, decodeURIComponent(b));
      case route === 'GET /cron/tick':
        return await cronTick(db, req, res);
      case route === 'GET /cron/reminders':
        return await cronReminders(db, req, res);
      default:
        throw new HttpError(404, 'Not found');
    }
  } catch (e) {
    if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, code: e.code });
    if (e instanceof ZodError)
      return sendJson(res, 400, { error: 'Invalid data', code: 'invalid', issues: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    console.error('API error', e);
    return sendJson(res, 500, { error: 'Something went wrong on the server' });
  }
}
