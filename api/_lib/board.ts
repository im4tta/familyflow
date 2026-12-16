import { applyBoardAction, BoardError, type BoardState, boardDay, boardSummary } from '../../shared/board.js';
import { defaultBoardState, upgradeBoardLibrary } from '../../shared/boardData.js';
import { boardActionSchema, boardStateSchema } from '../../shared/schemas.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { requireUser } from './session.js';

/**
 * The Family Board is one JSON document per family (table family_board, row 'family'). Changes arrive as small
 * actions and are applied on the server to the latest saved document with a compare-and-swap on updated_at, so when
 * both parents log something at the same moment neither change is lost. PUT replaces the whole document.
 */

const ROW = 'family';
// updated_at to the microsecond, as text: the version a compare-and-swap checks against.
const VERSION_SQL = `(extract(epoch from updated_at) * 1000000)::bigint::text`;

interface Doc {
  state: BoardState;
  updatedAt: string | null;
  updatedBy: string | null;
  version: string;
}

const load = async (db: Db): Promise<Doc> => {
  const doc = await read(db);
  // A board saved before newer starter jobs and rewards existed gets them added (once; a parent's deletions stay).
  const upgraded = upgradeBoardLibrary(doc.state);
  if (upgraded === doc.state) return doc;
  await db.query(`UPDATE family_board SET state = $2::jsonb, updated_at = clock_timestamp() WHERE id = $1 AND ${VERSION_SQL} = $3`, [
    ROW,
    JSON.stringify(upgraded),
    doc.version,
  ]);
  return read(db); // the other parent may have saved first: whatever is stored now (upgraded by one of us) is the truth
};

const read = async (db: Db): Promise<Doc> => {
  const select = () =>
    db.query<{ state: BoardState; updated_by: string | null; updated_at: string | Date; version: string }>(
      `SELECT state, updated_by, updated_at, ${VERSION_SQL} AS version FROM family_board WHERE id = $1`,
      [ROW],
    );
  let rows = await select();
  if (!rows.length) {
    // First visit: save the starter board, so every later change has a version to build on.
    await db.query(`INSERT INTO family_board (id, state, updated_at) VALUES ($1, $2::jsonb, clock_timestamp()) ON CONFLICT (id) DO NOTHING`, [
      ROW,
      JSON.stringify(defaultBoardState()),
    ]);
    rows = await select();
  }
  const r = rows[0];
  const state = typeof r.state === 'string' ? (JSON.parse(r.state) as BoardState) : r.state;
  return { state, updatedBy: r.updated_by ?? null, updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null, version: r.version };
};

/** GET /api/board/summary: just what Home's card shows (a few hundred bytes instead of the whole board). */
export const getBoardSummary = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  const { state } = await load(db);
  sendJson(res, 200, boardSummary(state, boardDay(new Date().toISOString())));
};

/** The board as it is now (upgraded if it needs it), for the daily job. */
export const readBoardState = async (db: Db): Promise<BoardState> => (await load(db)).state;

const send = (res: Res, doc: Doc) => sendJson(res, 200, { state: doc.state, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy });

/** Children on the board are the family members with the Child role. */
const assertChild = async (db: Db, childId: string) => {
  const rows = await db.query(`SELECT 1 FROM caregivers WHERE id = $1 AND role = 'Child'`, [childId]);
  if (!rows.length) throw new HttpError(400, 'Unknown child', 'unknown_child');
};

export const getBoard = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  send(res, await load(db));
};

export const putBoard = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const state = boardStateSchema.parse(req.body);
  await db.query(
    `INSERT INTO family_board (id, state, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, clock_timestamp())
     ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
    [ROW, JSON.stringify(state), session.name],
  );
  send(res, await load(db));
};

export const postBoardAction = async (db: Db, req: Req, res: Res) => {
  const session = await requireUser(req);
  const action = boardActionSchema.parse(req.body);
  if ('childId' in action) await assertChild(db, action.childId);

  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await load(db);
    let next: BoardState;
    try {
      next = applyBoardAction(current.state, action, { now: new Date().toISOString(), by: session.name });
    } catch (e) {
      if (e instanceof BoardError) throw new HttpError(409, e.code, e.code);
      throw e;
    }
    if (next === current.state) return send(res, current); // already applied (a retried request)
    boardStateSchema.parse(next);
    const updated = await db.query(
      `UPDATE family_board SET state = $2::jsonb, updated_by = $3, updated_at = clock_timestamp() WHERE id = $1 AND ${VERSION_SQL} = $4 RETURNING id`,
      [ROW, JSON.stringify(next), session.name, current.version],
    );
    if (updated.length) return send(res, await load(db));
    // The other parent saved in between: apply this change again on top of theirs.
  }
  throw new HttpError(409, 'The board is busy, try again', 'busy');
};
