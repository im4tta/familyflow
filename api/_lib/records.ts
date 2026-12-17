import { randomUUID } from 'node:crypto';
import type { SymptomLog } from '../../shared/illness.js';
import type { DoseLog } from '../../shared/medicine.js';
import { COLLECTIONS, type CollectionName, isCollection } from '../../shared/records.js';
import { attachmentInputSchema } from '../../shared/schemas.js';
import { tellOthers, tellUndone } from './careNews.js';
import type { Db } from './db.js';
import { storeFile } from './fileStore.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { requireParent } from './session.js';

/**
 * The newer family records (shared/records.ts): education, activities and documents. Parents only; child records must name a child of the family; files are only ever attached by the
 * server (a record cannot claim someone else's file).
 */

const MAX_FILES = 5;

const collectionOf = (name: string): CollectionName => {
  if (!isCollection(name)) throw new HttpError(404, 'Unknown collection');
  return name;
};

export const loadRecords = async (db: Db, names: CollectionName[], childId?: string | null) => {
  const rows = await db.query<{ collection: string; data: Record<string, unknown> }>(
    `SELECT collection, data FROM family_records WHERE collection = ANY($1::text[]) AND ($2::text IS NULL OR child_id = $2)
     ORDER BY date NULLS LAST, created_at, id`,
    [names, childId ?? null],
  );
  const out: Record<string, unknown[]> = Object.fromEntries(names.map((n) => [n, []]));
  for (const r of rows) out[r.collection].push(r.data);
  return out;
};

/** GET /records?c=subject,assessment&child=<id>: several collections at once. */
export const getRecords = async (db: Db, req: Req, res: Res, query: URLSearchParams) => {
  await requireParent(req);
  const names = [...new Set((query.get('c') ?? '').split(',').filter(Boolean))].map(collectionOf);
  if (!names.length) throw new HttpError(400, 'Say which records (c=...)');
  sendJson(res, 200, await loadRecords(db, names, query.get('child')));
};

export const putRecord = async (db: Db, req: Req, res: Res, name: string, id: string) => {
  const collection = collectionOf(name);
  const spec = COLLECTIONS[collection];
  const user = await requireParent(req);
  const record = spec.schema.parse(req.body) as Record<string, unknown> & { id: string };
  if (record.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  // A kind whose records belong to a child needs one (the schema insists); others may name one (a goal about a child).
  const childId = typeof record.childId === 'string' && record.childId ? record.childId : null;
  if (childId && !(await db.query(`SELECT 1 FROM caregivers WHERE id = $1 AND role = 'Child'`, [childId])).length)
    throw new HttpError(400, 'Unknown child', 'unknown_child');
  const memberId = typeof record.memberId === 'string' && record.memberId ? record.memberId : null;
  if (memberId && !(await db.query(`SELECT 1 FROM caregivers WHERE id = $1`, [memberId])).length)
    throw new HttpError(400, 'Unknown family member', 'unknown_member');

  const [existing] = await db.query<{ collection: string; data: Record<string, unknown> }>(`SELECT collection, data FROM family_records WHERE id = $1`, [id]);
  if (existing && existing.collection !== collection) throw new HttpError(409, 'That id belongs to another kind of record', 'conflict');
  // Files are attached through their own endpoint; whatever list the request carries is ignored.
  if (spec.files) record.fileIds = (existing?.data.fileIds as string[] | undefined) ?? [];
  else delete record.fileIds;
  const date = spec.dateField ? ((record[spec.dateField] as string | null | undefined) ?? null) : null;

  // One attendance mark per child and day: marking a day again replaces the earlier mark.
  if (collection === 'attendance')
    await db.query(`DELETE FROM family_records WHERE collection = 'attendance' AND child_id = $1 AND date = $2 AND id <> $3`, [childId, date, id]);
  await db.query(
    `INSERT INTO family_records (id, collection, child_id, member_id, date, data, updated_by) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
     ON CONFLICT (id) DO UPDATE SET child_id = EXCLUDED.child_id, member_id = EXCLUDED.member_id, date = EXCLUDED.date, data = EXCLUDED.data,
       updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [id, collection, childId, memberId, date || null, JSON.stringify(record), user.username],
  );
  sendJson(res, 200, { record });
  // A dose or a fever written down in the app: the other parent hears about it (after the answer, once per record).
  if (!existing && collection === 'doseLog') await tellOthers(db, { kind: 'dose', log: record as unknown as DoseLog }, { actor: user.username });
  if (!existing && collection === 'symptomLog') await tellOthers(db, { kind: 'temp', log: record as unknown as SymptomLog }, { actor: user.username });
};

export const deleteRecord = async (db: Db, req: Req, res: Res, name: string, id: string) => {
  const collection = collectionOf(name);
  const user = await requireParent(req);
  const [gone] =
    collection === 'doseLog' ? await db.query<{ data: DoseLog }>(`SELECT data FROM family_records WHERE id = $1 AND collection = 'doseLog'`, [id]) : [];
  await db.batch([
    { text: `DELETE FROM attachments WHERE owner_kind = $1 AND owner_id = $2`, params: [collection, id] },
    { text: `DELETE FROM family_records WHERE id = $1 AND collection = $2`, params: [id, collection] },
  ]);
  sendJson(res, 200, { ok: true });
  // Undone after the other parent was told it was given: they are told it was not.
  if (gone) await tellUndone(db, gone.data, user.username);
};

const recordWithFiles = async (db: Db, collection: CollectionName, id: string) => {
  const [row] = await db.query<{ data: Record<string, unknown> }>(`SELECT data FROM family_records WHERE id = $1 AND collection = $2`, [id, collection]);
  if (!row) throw new HttpError(404, 'That record no longer exists');
  return row.data;
};

/** POST /records/<collection>/<id>/files: keeps a photo or PDF with a record (assignments and documents). */
export const postRecordFile = async (db: Db, req: Req, res: Res, name: string, id: string) => {
  const collection = collectionOf(name);
  const spec = COLLECTIONS[collection];
  if (!spec.files) throw new HttpError(400, 'Files cannot be kept with this record');
  await requireParent(req);
  const data = await recordWithFiles(db, collection, id);
  const files = (data.fileIds as string[] | undefined) ?? [];
  if (files.length >= MAX_FILES) throw new HttpError(400, 'Too many files for this record', 'too_many');
  const file = attachmentInputSchema.parse(req.body);
  const mime = /^data:([^;]+);base64,/.exec(file.dataUrl)?.[1] ?? 'application/octet-stream';
  const bytes = Buffer.byteLength(file.dataUrl.slice(file.dataUrl.indexOf(',') + 1), 'base64');
  const fileId = `att-${randomUUID()}`;
  const stored = await storeFile(fileId, mime, file.dataUrl);
  const record = { ...data, fileIds: [...files, fileId] };
  await db.batch([
    {
      text: `INSERT INTO attachments (id, owner_kind, owner_id, name, mime, size, data) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      params: [fileId, collection, id, file.name, mime, bytes, stored],
    },
    { text: `UPDATE family_records SET data = $2::jsonb, updated_at = now() WHERE id = $1`, params: [id, JSON.stringify(record)] },
  ]);
  sendJson(res, 200, { record, file: { id: fileId, name: file.name, mime, size: bytes } });
};

export const deleteRecordFile = async (db: Db, req: Req, res: Res, name: string, id: string, fileId: string) => {
  const collection = collectionOf(name);
  await requireParent(req);
  const data = await recordWithFiles(db, collection, id);
  const record = { ...data, fileIds: ((data.fileIds as string[] | undefined) ?? []).filter((f) => f !== fileId) };
  await db.batch([
    { text: `DELETE FROM attachments WHERE id = $1 AND owner_kind = $2 AND owner_id = $3`, params: [fileId, collection, id] },
    { text: `UPDATE family_records SET data = $2::jsonb, updated_at = now() WHERE id = $1`, params: [id, JSON.stringify(record)] },
  ]);
  sendJson(res, 200, { record });
};

/** Names and sizes of a record's files, for the app to list them. */
export const getRecordFiles = async (db: Db, req: Req, res: Res, name: string, id: string) => {
  const collection = collectionOf(name);
  await requireParent(req);
  const files = await db.query(`SELECT id, name, mime, size FROM attachments WHERE owner_kind = $1 AND owner_id = $2 ORDER BY created_at`, [collection, id]);
  sendJson(res, 200, { files: files.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: Number(f.size) })) });
};
