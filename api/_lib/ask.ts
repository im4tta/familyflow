import { z } from 'zod';
import { assistantProvider } from './aiProvider.js';
import { AssistantError, runAssistant } from './assistant.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { requireParent } from './session.js';

/**
 * Ask FamilyFlow: the Telegram bot's assistant (the same model, tools and rules) typed into the app. It answers questions about
 * spending, health, trips and the rest, and records what it is told to ("coffee 2.50 at Brown"), from words, from photos (a
 * receipt, a bank notification, a bill) and from a voice note in Khmer or English. Parents only. Deleting is not possible from
 * here: the Delete / Keep buttons the bot uses are Telegram's, so the assistant sends the person to the record.
 */

/** A photo, after the app has made it smaller (a receipt is a few hundred KB); the request as a whole must stay under Vercel's 4.5 MB. */
const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 1_500_000;
/** The app records at most 45 seconds, as 16 kHz mono WAV: 1.4 MB. */
const MAX_AUDIO_BYTES = 2_000_000;

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Not base64');
// Only a bound here (a request cannot be bigger than 4.5 MB anyway); `checked` gives the clear answer for a file that is too large.
const imageInput = z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: base64.max(6_000_000) });
const audioInput = z.object({ mediaType: z.literal('audio/wav'), data: base64.max(6_000_000) });

const askInput = z
  .object({
    text: z.string().trim().max(2000).default(''),
    /** The last few lines of this conversation, oldest first, so "make that $15" still works. */
    recent: z
      .array(z.object({ role: z.enum(['user', 'bot']), text: z.string().max(2000) }))
      .max(10)
      .default([]),
    images: z.array(imageInput).max(MAX_IMAGES).default([]),
    audio: audioInput.optional(),
  })
  .refine((i) => i.text || i.images.length || i.audio, { message: 'Say or send something', path: ['text'] });

const startsWith = (bytes: Buffer, text: string, at = 0) => bytes.subarray(at, at + text.length).toString('latin1') === text;

/** Whether the bytes are what they are said to be, so the AI is not sent something it cannot read. */
export const isWhatItSays = (mediaType: string, bytes: Buffer): boolean => {
  if (mediaType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mediaType === 'image/png') return startsWith(bytes, '\x89PNG');
  if (mediaType === 'image/webp') return startsWith(bytes, 'RIFF') && startsWith(bytes, 'WEBP', 8);
  return startsWith(bytes, 'RIFF') && startsWith(bytes, 'WAVE', 8); // audio/wav
};

/** Checks one attachment's size and kind, and returns it as the assistant takes it. */
const checked = <T extends { mediaType: string; data: string }>(file: T, maxBytes: number): T => {
  const bytes = Buffer.from(file.data, 'base64');
  if (bytes.length > maxBytes) throw new HttpError(413, 'That file is too large', 'too_large');
  if (!isWhatItSays(file.mediaType, bytes)) throw new HttpError(400, 'That file is not what it says it is', 'bad_media');
  return file;
};

/** GET /ask: whether the AI is set up and whether it can listen (only Gemini can; Claude cannot take audio), so the app shows only what works. */
export const getAskInfo = async (_db: Db, req: Req, res: Res) => {
  await requireParent(req);
  const provider = assistantProvider();
  sendJson(res, 200, { ready: provider !== null, voice: provider === 'gemini' });
};

/** POST /ask: one message in, one reply out, plus the ids of any expenses it recorded (so the app can refresh). */
export const postAsk = async (db: Db, req: Req, res: Res) => {
  const user = await requireParent(req);
  const body = askInput.parse(req.body);
  const provider = assistantProvider();
  if (!provider) throw new HttpError(503, 'No AI is set up yet', 'no_ai');
  if (body.audio && provider !== 'gemini') throw new HttpError(422, 'Voice needs the Gemini AI', 'voice_needs_gemini');
  const images = body.images.map((image) => checked(image, MAX_IMAGE_BYTES));
  const audio = body.audio ? [checked(body.audio, MAX_AUDIO_BYTES)] : [];
  // Every question is a paid call to the AI, so even a parent is limited to a generous number an hour.
  await throttle(db, `ask|${user.username}`, { max: 40, windowMinutes: 60, message: 'Too many questions in the last hour. Try again later.' });
  const saved: string[] = [];
  try {
    const reply = await runAssistant(db, user, { text: body.text, recent: body.recent, saved, inApp: true, images, audio });
    sendJson(res, 200, { reply: reply || '👍', saved });
  } catch (e) {
    if (e instanceof AssistantError) {
      if (e.message === 'refused') throw new HttpError(422, 'The AI would not answer that', 'ai_refused');
      if (e.message === 'busy') throw new HttpError(503, 'The AI is busy right now', 'ai_busy');
      if (e.message === 'unavailable') throw new HttpError(503, 'The AI is not available', 'ai_unavailable');
    }
    throw e;
  }
};
