import type { Db } from './db.js';
import { readFile } from './fileStore.js';
import { fileHeaders, HttpError, type Req, type Res } from './http.js';
import { requireUser } from './session.js';

/** Sends a file kept with a policy, a record or in the memory book (a photo, a PDF) as it was stored. */
export const getAttachment = async (db: Db, req: Req, res: Res, id: string) => {
  await requireUser(req);
  const rows = await db.query<{ name: string; data: string }>(`SELECT name, data FROM attachments WHERE id = $1`, [id]);
  // A data: URL in the row, or a pointer to the file in Neon Object Storage (fileStore.ts).
  const file = rows[0] ? await readFile(rows[0].data) : null;
  if (!rows[0] || !file) throw new HttpError(404, 'File not found');
  res.status(200);
  res.setHeader('Content-Type', file.mime);
  fileHeaders(res, file.mime.startsWith('image/') ? 'image' : 'pdf');
  // The id changes whenever the file does, so a copy can be kept for good.
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(rows[0].name)}`);
  res.send(file.bytes);
};
