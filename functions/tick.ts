/**
 * A Neon Function that runs the app's tick job (/api/cron/tick: the day's chores, reminders, follow-ups, snoozed tasks and
 * medicine reminders) every five minutes from a schedule trigger in neon.ts. Vercel's free plan can only run a job once a
 * day, so without an outside timer each task waits for the morning run (docs/ARCHITECTURE.md → Jobs).
 *
 * POST from the trigger: calls APP_URL/api/cron/tick with CRON_SECRET, the same way Vercel's own cron does. Only Neon can
 * send a trigger delivery (the Functions proxy strips x-neon-* headers from public requests), so no other secret is needed.
 * GET: a health check that the function and the branch's Postgres answer (counts nothing private).
 */
import { attachDatabasePool } from '@neon/functions';
import { parseTriggerDelivery } from '@neon/functions/triggers';
import { Pool } from 'pg';

// Neon URLs say sslmode=require; asking pg for verify-full keeps the same checks without its deprecation warning.
const pool = new Pool({ connectionString: process.env.DATABASE_URL?.replace('sslmode=require', 'sslmode=verify-full'), max: 2 });
attachDatabasePool(pool);

const health = async (): Promise<Response> => {
  const started = Date.now();
  const { rows } = await pool.query<{ ok: number }>('SELECT 1 AS ok');
  return Response.json({ ok: rows[0]?.ok === 1, db: 'ok', ms: Date.now() - started, branch: process.env.NEON_BRANCH ?? null });
};

const tick = async (scheduledAt: string | null): Promise<Response> => {
  const app = process.env.APP_URL?.trim().replace(/\/+$/, '');
  const secret = process.env.CRON_SECRET?.trim();
  if (!app || !secret) return Response.json({ ran: false, reason: 'APP_URL and CRON_SECRET are not set on this function', scheduledAt });
  const res = await fetch(`${app}/api/cron/tick`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(60_000) });
  const body = (await res.text()).slice(0, 2000);
  if (!res.ok) console.error(`tick ${res.status}: ${body}`);
  return new Response(JSON.stringify({ ran: res.ok, status: res.status, scheduledAt, result: res.ok ? JSON.parse(body) : body }), {
    status: res.ok ? 200 : 502,
    headers: { 'Content-Type': 'application/json' },
  });
};

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'GET') return health();
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const parsed = await parseTriggerDelivery(request);
  if (!parsed.ok) return new Response(parsed.error, { status: parsed.error === 'invalid_body' ? 400 : 401 });
  const invocation = parsed.invocation;
  return tick(invocation.type === 'schedule' ? invocation.data.scheduledAt : null);
}
