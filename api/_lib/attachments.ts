import type { Db } from './db.js';
import { fileHeaders, HttpError, type Req, type Res } from './http.js';
import { requireUser } from './session.js';

/** Sends a file kept with a policy or in the memory book (a photo, a PDF) as it was stored. */
export const getAttachment = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  const rows = await db.query<{ name: string; data: string }>(`SELECT name, data FROM attachments WHERE id = $1`, [id]);
  const m = /^data:([^;]+);base64,(.+)$/s.exec(rows[0]?.data ?? '');
  if (!rows[0] || !m) throw new HttpError(404, 'File not found');
  res.status(200);
  res.setHeader('Content-Type', m[1]);
  fileHeaders(res, m[1].startsWith('image/') ? 'image' : 'pdf');
  // The id changes whenever the file does, so a copy can be kept for good.
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(rows[0].name)}`);
  res.send(Buffer.from(m[2], 'base64'));
};
