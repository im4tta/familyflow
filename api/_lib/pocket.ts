import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { isParent } from '../../shared/permissions.js';
import {
  allowanceDue,
  allowanceId,
  balanceText,
  overdrawn,
  type PocketChild,
  type PocketEntry,
  type PocketPlan,
  type PocketRequest,
  pocketBalances,
  pocketEntrySchema,
  pocketPlanId,
  pocketPlanSchema,
  pocketRequestSchema,
  pocketView,
} from '../../shared/pocket.js';
import { MONEYS, type Money, moneyText, toMinor } from '../../shared/sharedCosts.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { notify } from './push.js';
import { requireParent, requireUser, type SessionUser } from './session.js';
import { type Buttons, sendMessage, telegramConfigured } from './telegram.js';

/**
 * Pocket money: a weekly allowance per Child account, a balance made of what came in and went out, and requests a child makes that a
 * parent approves or declines (in the app or in Telegram). Everything is kept as family records of three kinds (so it is in every
 * backup); the generic records routes do not offer these kinds, because a request must only change through the rules here.
 */

const KINDS = ['pocketPlan', 'pocketEntry', 'pocketRequest'];
const todayS = () => toISODate(phnomPenhDate());
const money = z.enum(MONEYS as [string, ...string[]]) as z.ZodType<Money>;

const save = (db: Db, collection: string, record: { id: string; date?: string | null }, by: string) =>
  db.query(
    `INSERT INTO family_records (id, collection, date, data, updated_by) VALUES ($1,$2,$3,$4::jsonb,$5)
     ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [record.id, collection, record.date || null, JSON.stringify(record), by],
  );

const childAccounts = (db: Db, username?: string) =>
  db.query<{ username: string; name: string }>(
    `SELECT username, name FROM users WHERE role = 'Child' AND ($1::text IS NULL OR username = $1) ORDER BY name, username`,
    [username ?? null],
  );

const requireChild = async (db: Db, username: string) => {
  const [child] = await childAccounts(db, username);
  if (!child) throw new HttpError(400, 'That is not a child account', 'unknown_child');
  return child;
};

/** The records of the given children (all of them when none is named). */
const loadDocs = async (db: Db, owners: string[]) => {
  const rows = await db.query<{ collection: string; data: Record<string, unknown> }>(
    `SELECT collection, data FROM family_records WHERE collection = ANY($1::text[]) AND data->>'owner' = ANY($2::text[])`,
    [KINDS, owners],
  );
  const of = <T>(kind: string) => rows.filter((r) => r.collection === kind).map((r) => r.data as T);
  return { plans: of<PocketPlan>('pocketPlan'), entries: of<PocketEntry>('pocketEntry'), requests: of<PocketRequest>('pocketRequest') };
};

/** What this person may see: a parent every child, a child only themselves. */
export const pocketFor = async (db: Db, user: SessionUser): Promise<PocketChild[]> => {
  const children = await childAccounts(db, isParent(user.role) ? undefined : user.username);
  const { plans, entries, requests } = await loadDocs(
    db,
    children.map((c) => c.username),
  );
  return pocketView(children, plans, entries, requests);
};

const respond = async (db: Db, res: Res, user: SessionUser) => sendJson(res, 200, { children: await pocketFor(db, user) });

const balancesOf = async (db: Db, owner: string) => pocketBalances((await loadDocs(db, [owner])).entries);

export const getPocket = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (!isParent(user.role) && user.role !== 'Child') throw new HttpError(403, 'This account cannot do that', 'forbidden');
  await respond(db, res, user);
};

const planInput = z.object({
  amount: z.number().positive().max(1_000_000_000),
  currency: money,
  weekday: z.number().int().min(0).max(6),
  active: z.boolean(),
  startDate: z.string().optional(),
});

/** PUT /pocket/plan/<child>: the weekly allowance (a parent). The start date is kept when the allowance is changed later. */
export const putPocketPlan = async (db: Db, req: Req, res: Res, owner: string) => {
  const user = await requireParent(req);
  await requireChild(db, owner);
  const body = planInput.parse(req.body);
  const [existing] = await db.query<{ data: PocketPlan }>(`SELECT data FROM family_records WHERE id = $1`, [pocketPlanId(owner)]);
  const plan = pocketPlanSchema.parse({ ...body, id: pocketPlanId(owner), owner, startDate: body.startDate ?? existing?.data.startDate ?? todayS() });
  await save(db, 'pocketPlan', plan, user.username);
  await respond(db, res, user);
};

const entryInput = z.object({
  owner: z.string().min(1),
  kind: z.enum(['bonus', 'deduct']),
  amount: z.number().positive().max(1_000_000_000),
  currency: money,
  note: z.string().trim().max(120).nullish(),
});

const insufficient = (balance: Partial<Record<Money, number>>) =>
  new HttpError(400, `That is more than is in the pocket (${balanceText(balance)})`, 'insufficient');

/** POST /pocket/entries: money added or taken away by a parent (a bonus, a deduction). */
export const postPocketEntry = async (db: Db, req: Req, res: Res) => {
  const user = await requireParent(req);
  const body = entryInput.parse(req.body);
  await requireChild(db, body.owner);
  const entry = pocketEntrySchema.parse({ ...body, id: randomUUID(), date: todayS(), at: new Date().toISOString() });
  const balances = await balancesOf(db, body.owner);
  if (entry.kind === 'deduct' && overdrawn(balances, entry.amount, entry.currency)) throw insufficient(balances);
  await save(db, 'pocketEntry', entry, user.username);
  await respond(db, res, user);
};

/** DELETE /pocket/entries/<id>: takes back a bonus, a deduction or a spend. An allowance is reversed with a deduction instead. */
export const deletePocketEntry = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireParent(req);
  const [row] = await db.query<{ data: PocketEntry }>(`SELECT data FROM family_records WHERE id = $1 AND collection = 'pocketEntry'`, [id]);
  if (!row) throw new HttpError(404, 'That entry no longer exists');
  if (row.data.kind === 'allowance') throw new HttpError(400, 'Take an allowance back with a deduction', 'allowance');
  await db.query(`DELETE FROM family_records WHERE id = $1`, [id]);
  await respond(db, res, user);
};

const requestInput = z.object({
  owner: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(80),
  amount: z.number().positive().max(1_000_000_000),
  currency: money,
});

const parentChats = (db: Db, except: string) =>
  db.query<{ chat_id: string; language: string | null }>(
    `SELECT t.chat_id, a.language FROM telegram_chats t JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
     WHERE u.role IN ('Admin', 'User') AND t.username <> $1`,
    [except],
  );

/** The text and the Approve / Decline buttons a parent gets in Telegram for a request (also what /pocket shows for each waiting one). */
export const requestMessage = (
  lang: 'en' | 'km',
  name: string,
  r: Pick<PocketRequest, 'id' | 'title' | 'amount' | 'currency'>,
): { text: string; buttons: Buttons } => {
  const amount = moneyText(toMinor(r.amount, r.currency), r.currency);
  return lang === 'km'
    ? {
        text: `🙋 ${name} សុំចំណាយ ${amount} សម្រាប់ ${r.title}`,
        buttons: [
          [
            { text: '✅ អនុញ្ញាត', data: `p:a:${r.id}` },
            { text: '✖ មិនអនុញ្ញាត', data: `p:d:${r.id}` },
          ],
        ],
      }
    : {
        text: `🙋 ${name} asks to spend ${amount} on ${r.title}`,
        buttons: [
          [
            { text: '✅ Approve', data: `p:a:${r.id}` },
            { text: '✖ Decline', data: `p:d:${r.id}` },
          ],
        ],
      };
};

/**
 * A child asks to spend some of their pocket money (a parent may also write the request down for them). The parents are told in the
 * inbox and, in Telegram, with the two buttons that answer it. Asking for more than is there is refused at once, with what there is.
 */
export const createRequest = async (
  db: Db,
  user: SessionUser,
  input: { owner?: string; title: string; amount: number; currency: Money },
): Promise<PocketRequest> => {
  const owner = isParent(user.role) ? input.owner : user.username;
  if (!owner) throw new HttpError(400, 'Say which child', 'unknown_child');
  const child = await requireChild(db, owner);
  const request = pocketRequestSchema.parse({
    id: randomUUID(),
    owner,
    title: input.title,
    amount: input.amount,
    currency: input.currency,
    date: todayS(),
    at: new Date().toISOString(),
    status: 'pending',
  });
  const balances = await balancesOf(db, owner);
  if (overdrawn(balances, request.amount, request.currency)) throw insufficient(balances);
  await save(db, 'pocketRequest', request, user.username);
  const amount = moneyText(toMinor(request.amount, request.currency), request.currency);
  await notify(db, {
    kind: 'pocketRequest',
    params: { name: child.name, title: request.title, amount, module: 'Pocket' },
    url: '/pocket',
    actor: user.username,
    dedupeKey: `pocketreq:${request.id}`,
    telegram: false,
  });
  if (telegramConfigured())
    for (const chat of await parentChats(db, user.username)) {
      const { text, buttons } = requestMessage(chat.language === 'en' ? 'en' : 'km', child.name, request);
      await sendMessage(Number(chat.chat_id), text, buttons).catch(() => {});
    }
  return request;
};

export const postPocketRequest = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (!isParent(user.role) && user.role !== 'Child') throw new HttpError(403, 'This account cannot do that', 'forbidden');
  await createRequest(db, user, requestInput.parse(req.body));
  await respond(db, res, user);
};

type Decision = { request: PocketRequest; problem?: undefined } | { request?: PocketRequest; problem: 'missing' | 'done' | 'insufficient' };

/**
 * A parent's answer. Approving takes the amount out of the pocket in the same step that marks the request approved, so a request can
 * only be answered once (two parents tapping together, or a tap on an old message, finds it already answered). The child is told.
 */
export const decideRequest = async (db: Db, id: string, approve: boolean, by: string, reply?: string | null): Promise<Decision> => {
  const [row] = await db.query<{ data: PocketRequest }>(`SELECT data FROM family_records WHERE id = $1 AND collection = 'pocketRequest'`, [id]);
  if (!row) return { problem: 'missing' };
  const request = row.data;
  if (request.status !== 'pending') return { problem: 'done', request };
  if (approve && overdrawn(await balancesOf(db, request.owner), request.amount, request.currency)) return { problem: 'insufficient', request };

  const decided: PocketRequest = { ...request, status: approve ? 'approved' : 'declined', decidedOn: todayS(), decidedBy: by, reply: reply?.trim() || null };
  const spend: PocketEntry = {
    id: `spend-${request.id}`,
    owner: request.owner,
    date: todayS(),
    at: new Date().toISOString(),
    kind: 'spend',
    amount: request.amount,
    currency: request.currency,
    note: request.title,
    requestId: request.id,
  };
  const changed = approve
    ? await db.query(
        `WITH decided AS (UPDATE family_records SET data = $2::jsonb, date = $3, updated_at = now(), updated_by = $4 WHERE id = $1 AND data->>'status' = 'pending' RETURNING id)
         INSERT INTO family_records (id, collection, date, data, updated_by) SELECT $5, 'pocketEntry', $3, $6::jsonb, $4 FROM decided ON CONFLICT (id) DO NOTHING RETURNING id`,
        [id, JSON.stringify(decided), decided.decidedOn, by, spend.id, JSON.stringify(spend)],
      )
    : await db.query(
        `UPDATE family_records SET data = $2::jsonb, date = $3, updated_at = now(), updated_by = $4 WHERE id = $1 AND data->>'status' = 'pending' RETURNING id`,
        [id, JSON.stringify(decided), decided.decidedOn, by],
      );
  if (!changed.length) return { problem: 'done', request };
  await notify(db, {
    kind: 'pocketDecision',
    params: {
      title: request.title,
      amount: moneyText(toMinor(request.amount, request.currency), request.currency),
      approved: approve,
      reply: decided.reply ?? undefined,
      module: 'Pocket',
    },
    url: '/pocket',
    audience: request.owner,
    actor: by,
    dedupeKey: `pocketdec:${request.id}`,
  });
  return { request: decided };
};

const decisionInput = z.object({ approve: z.boolean(), reply: z.string().trim().max(120).nullish() });

export const postPocketDecision = async (db: Db, req: Req, res: Res, id: string) => {
  const user = await requireParent(req);
  const body = decisionInput.parse(req.body);
  const result = await decideRequest(db, id, body.approve, user.username, body.reply);
  if (result.problem === 'missing') throw new HttpError(404, 'That request no longer exists');
  if (result.problem === 'done') throw new HttpError(409, 'That request was already answered', 'conflict');
  if (result.problem === 'insufficient') throw new HttpError(400, 'There is not enough in the pocket for that', 'insufficient');
  await respond(db, res, user);
};

/**
 * The daily job: credits each child's allowance on its weekday (and makes up a few missed ones; see CATCH_UP_DAYS). A day is credited
 * once however often this runs, because the entry's id is made from the child and the day.
 */
export const creditAllowances = async (db: Db, today: string): Promise<string[]> => {
  const plans = (await db.query<{ data: PocketPlan }>(`SELECT data FROM family_records WHERE collection = 'pocketPlan'`))
    .map((r) => r.data)
    .filter((p) => p.active);
  if (!plans.length) return [];
  const children = new Set((await childAccounts(db)).map((c) => c.username));
  const keys: string[] = [];
  for (const plan of plans.filter((p) => children.has(p.owner))) {
    const have = new Set(
      (
        await db.query<{ date: string }>(
          `SELECT date FROM family_records WHERE collection = 'pocketEntry' AND data->>'owner' = $1 AND data->>'kind' = 'allowance'`,
          [plan.owner],
        )
      ).map((r) => r.date),
    );
    for (const day of allowanceDue(plan, today, have)) {
      const entry: PocketEntry = {
        id: allowanceId(plan.owner, day),
        owner: plan.owner,
        date: day,
        at: new Date().toISOString(),
        kind: 'allowance',
        amount: plan.amount,
        currency: plan.currency,
        note: null,
      };
      const added = await db.query(
        `INSERT INTO family_records (id, collection, date, data, updated_by) VALUES ($1,'pocketEntry',$2,$3::jsonb,'system') ON CONFLICT (id) DO NOTHING RETURNING id`,
        [entry.id, day, JSON.stringify(entry)],
      );
      if (!added.length) continue;
      keys.push(`pocket:${entry.id}`);
      await notify(db, {
        kind: 'pocketAllowance',
        params: { amount: moneyText(toMinor(plan.amount, plan.currency), plan.currency), module: 'Pocket' },
        url: '/pocket',
        audience: plan.owner,
        dedupeKey: `pocket:${entry.id}`,
      });
    }
  }
  return keys;
};
