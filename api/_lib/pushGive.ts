import { z } from 'zod';
import { allergyHit } from '../../shared/allergy.js';
import { clockOf, clockText } from '../../shared/medicine.js';
import { guideFor } from '../../shared/medicineGuide.js';
import type { Lang } from './botCommon.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { giveDose } from './medicine.js';
import { readGive } from './pushAction.js';
import { throttle } from './rateLimit.js';

const COPY: Record<
  Lang,
  { given: string; givenBody: (drug: string, time: string, by: string) => string; notYet: string; open: string; allergy: (allergy: string) => string }
> = {
  en: {
    given: '✅ Written down',
    givenBody: (drug, time, by) => `${drug} given at ${time} (${by}).`,
    notYet: '⚠️ Not written down',
    open: 'It is too soon for this dose, or it was already given. Open the app to see why.',
    allergy: (a) => `On the allergy list (${a}). Open the app and check with a doctor.`,
  },
  km: {
    given: '✅ បានកត់ត្រា',
    givenBody: (drug, time, by) => `បានឲ្យ ${drug} នៅម៉ោង ${time} (${by})។`,
    notYet: '⚠️ មិនទាន់បានកត់ត្រា',
    open: 'ឆាប់ពេកសម្រាប់ដូសនេះ ឬបានឲ្យរួចហើយ។ បើកកម្មវិធីដើម្បីមើលមូលហេតុ។',
    allergy: (a) => `មាននៅក្នុងបញ្ជីអាលែហ្ស៊ី (${a})។ បើកកម្មវិធី ហើយពិគ្រោះគ្រូពេទ្យ។`,
  },
};

/**
 * POST /api/push/give {token}: the "✅ Given" button of a medicine notification. Writes the dose down as given now, by the person the
 * notification went to, under the same spacing rules as the app (a dose that is too soon is not written down; the app says why).
 * Answers with the words of the notification that replaces it.
 */
export const postPushGive = async (db: Db, req: Req, res: Res) => {
  const { token } = z.object({ token: z.string().max(2000) }).parse(req.body);
  const note = readGive(token);
  if (!note) throw new HttpError(403, 'This button has expired. Open the app.', 'expired');
  await throttle(db, `push-give|${note.username}`, { max: 30, windowMinutes: 60, message: 'Too many taps. Open the app.' });
  const [user] = await db.query<{ name: string; language: string | null }>(
    `SELECT u.name, a.language FROM users u LEFT JOIN app_settings a ON a.user_id = u.username WHERE u.username = $1`,
    [note.username],
  );
  if (!user) throw new HttpError(403, 'This button has expired. Open the app.', 'expired');
  const lang: Lang = user.language === 'en' ? 'en' : 'km';
  const by = user.name.replace(/\s*\(.*\)$/, '').trim();
  const now = new Date();
  // A medicine on the child's allergy list is never written down from a notification: the app shows the warning first.
  const [course] = await db.query<{ data: { memberId: string; drugs: { id: string; name: string; generic: string | null }[] } }>(
    `SELECT data FROM family_records WHERE collection = 'medCourse' AND id = $1`,
    [note.courseId],
  );
  const drug = course?.data.drugs.find((d) => d.id === note.drugId);
  if (course && drug) {
    const [child] = await db.query<{ allergies: string | null }>(`SELECT allergies FROM caregivers WHERE id = $1`, [course.data.memberId]);
    const allergy = allergyHit(child?.allergies, drug.name, drug.generic ?? guideFor(drug.name, null)?.name);
    if (allergy) return sendJson(res, 200, { ok: false, title: COPY[lang].notYet, body: COPY[lang].allergy(allergy) });
  }
  const result = await giveDose(db, { courseId: note.courseId, drugId: note.drugId, by, actor: note.username, slot: note.slot, at: now });
  if (result.status !== 'logged') return sendJson(res, 200, { ok: false, title: COPY[lang].notYet, body: COPY[lang].open });
  const what = [result.drug.name, result.log.dose].filter(Boolean).join(' ');
  sendJson(res, 200, { ok: true, title: COPY[lang].given, body: COPY[lang].givenBody(what, clockText(clockOf(now), lang), by) });
};
