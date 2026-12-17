/**
 * Neon Realtime: live SQL queries the browser subscribes to over a WebSocket. The server seals each query with
 * NEON_REALTIME_SECRET (the browser can use it but cannot read or change it) after the usual sign-in check; sealed queries
 * last about a minute and the browser fetches a fresh one before then.
 *
 * The family board's live query carries only each board's id and when it last changed. The board itself still comes from
 * GET /board, so what a person may see is decided in one place; the live query only says when to fetch it again.
 */
import { createRealtime, rawSql } from '@neon/realtime/server';
import type { Db } from './db.js';
import { type Req, type Res, sendJson } from './http.js';
import { requireUser } from './session.js';

const settings = () => {
  const url = process.env.NEON_REALTIME_URL?.trim();
  const secret = process.env.NEON_REALTIME_SECRET?.trim();
  const dbUrl = process.env.DATABASE_URL;
  if (!url || !secret || !dbUrl) return null;
  const db = decodeURIComponent(new URL(dbUrl).pathname.replace(/^\//, '')) || 'neondb';
  return { url, secret, db };
};

let server: { key: string; realtime: ReturnType<typeof createRealtime> } | null = null;
const realtime = () => {
  const s = settings();
  if (!s) return null;
  const key = `${s.secret}|${s.db}`;
  if (server?.key !== key) server = { key, realtime: createRealtime({ secret: s.secret, db: s.db }) };
  return { url: s.url, realtime: server.realtime };
};

interface BoardStamp {
  id: string;
  updated_at: Date;
}

/** POST /live/board: a sealed live query of when each family board last changed, and where to subscribe ({ url: null } when Realtime is not set up). */
export const postLiveBoard = async (_db: Db, req: Req, res: Res) => {
  await requireUser(req);
  const rt = realtime();
  if (!rt) return sendJson(res, 200, { url: null, sealed: null });
  const sealed = await rt.realtime.seal({ query: rawSql<BoardStamp>(`SELECT id, updated_at FROM family_board ORDER BY id`) });
  sendJson(res, 200, { url: rt.url, sealed });
};
