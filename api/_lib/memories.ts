import { randomUUID } from 'node:crypto';
import { isRealDate } from '../../shared/policy.js';
import { type Memory, memoryInputSchema } from '../../shared/schemas.js';
import type { Db, Row } from './db.js';
import { storeFile } from './fileStore.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { requireUser } from './session.js';

/** The memory book (Family Board → Progress): moments, good deeds and milestones, each with a caption and maybe a photo. */

const toMemory = (r: Row): Memory => ({
  id: r.id,
  childId: r.child_id,
  date: r.date,
  caption: r.caption ?? '',
  kind: r.kind,
  by: r.added_by ?? null,
  photoId: r.photo_id ?? null,
});

const send = async (db: Db, res: Res) => {
  const rows = await db.query(`SELECT * FROM memories ORDER BY date DESC, created_at DESC LIMIT 500`);
  sendJson(res, 200, { memories: rows.map(toMemory) });
};

export const getMemories = async (db: Db, req: Req, res: Res) => {
  await requireUser(req);
  await send(db, res);
};

export const putMemory = async (db: Db, req: Req, res: Res, id: string) => {
  const session = await requireUser(req);
  const m = memoryInputSchema.parse(req.body);
  if (m.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  if (!isRealDate(m.date)) throw new HttpError(400, 'The date is not a real date', 'invalid');
  if (!m.caption.trim() && !m.photo) throw new HttpError(400, 'Add a photo or a few words', 'invalid');
  if (!(await db.query(`SELECT 1 FROM caregivers WHERE id = $1 AND role = 'Child'`, [m.childId])).length)
    throw new HttpError(400, 'Unknown child', 'unknown_child');

  const before = (await db.query(`SELECT photo_id FROM memories WHERE id = $1`, [id]))[0]?.photo_id as string | null | undefined;
  let photoId = before ?? null;
  if (m.photo) {
    photoId = `att-${randomUUID()}`;
    const bytes = Buffer.byteLength(m.photo.slice(m.photo.indexOf(',') + 1), 'base64');
    const mime = /^data:([^;]+);/.exec(m.photo)?.[1] ?? 'image/jpeg';
    await db.query(`INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ($1,'memory',$2,$3,$4,$5,$6)`, [
      photoId,
      id,
      'photo.jpg',
      mime,
      bytes,
      await storeFile(photoId, mime, m.photo),
    ]);
    if (before) await db.query(`DELETE FROM attachments WHERE id = $1`, [before]);
  }
  await db.query(
    `INSERT INTO memories (id, child_id, date, caption, kind, added_by, photo_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO UPDATE SET child_id = EXCLUDED.child_id, date = EXCLUDED.date, caption = EXCLUDED.caption, kind = EXCLUDED.kind, photo_id = EXCLUDED.photo_id`,
    [id, m.childId, m.date, m.caption.trim(), m.kind, session.name, photoId],
  );
  await send(db, res);
};

export const deleteMemory = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  await db.batch([
    { text: `DELETE FROM attachments WHERE owner_kind = 'memory' AND owner_id = $1`, params: [id] },
    { text: `DELETE FROM memories WHERE id = $1`, params: [id] },
  ]);
  await send(db, res);
};
