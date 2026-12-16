import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The "✅ Given" button on a medicine notification. The notification carries a signed note of which dose it is and whom it was sent
 * to; tapping the button sends the note back (POST /api/push/give), and the server writes the dose down as given by that person. The
 * phone does not need to be signed in for it, so the note is signed with SESSION_SECRET and lasts 24 hours, as long as the notification.
 */

interface GiveNote {
  /** The plan (medicine course) and the medicine in it. */
  courseId: string;
  drugId: string;
  /** The planned time it answers ("08:00"), or null for a medicine given when needed. */
  slot: string | null;
  /** Who the notification went to. */
  username: string;
  /** When the note stops working (ms since 1970). */
  expires: number;
}

// As long as the notification itself can be delivered (24 hours).
const LIFETIME_MS = 24 * 60 * 60_000;
const sign = (body: string) =>
  createHmac('sha256', `push-give:${process.env.SESSION_SECRET ?? ''}`)
    .update(body)
    .digest('base64url');

export const signGive = (note: Omit<GiveNote, 'expires'>, now = Date.now()): string => {
  const body = Buffer.from(JSON.stringify({ ...note, expires: now + LIFETIME_MS })).toString('base64url');
  return `${body}.${sign(body)}`;
};

/** The note, when it is ours, untouched and not expired; null otherwise. */
export const readGive = (token: string, now = Date.now()): GiveNote | null => {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const note = JSON.parse(Buffer.from(body, 'base64url').toString()) as GiveNote;
    if (typeof note.courseId !== 'string' || typeof note.drugId !== 'string' || typeof note.username !== 'string') return null;
    return note.expires > now ? note : null;
  } catch {
    return null;
  }
};
