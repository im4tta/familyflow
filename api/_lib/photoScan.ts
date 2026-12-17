import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { anthropic, assistantProvider, CLAUDE_MODEL } from './aiProvider.js';
import type { Db } from './db.js';
import { AssistantError, BLOCKED, geminiSession } from './gemini.js';
import { HttpError, type Req } from './http.js';
import { imagePart, neonStructured } from './neonAi.js';
import { throttle } from './rateLimit.js';
import { requireUser } from './session.js';

/**
 * Reading one photo with the same AI the Telegram bot uses (Gemini's free tier, or Claude), for the forms that fill themselves in
 * from a photo (a water bill, a lab sheet). The model only reports what it sees, in the given shape; the caller keeps what is sound
 * and the person checks the form before anything is saved.
 */

interface ScanImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Base64, without the data: prefix. */
  data: string;
}

interface Reader {
  instructions: string;
  /** The answer's shape, in the small schema dialect both Gemini and Claude accept. */
  schema: object;
  /** The name of the tool Claude is made to call with the answer. */
  tool: string;
}

const withGemini = async (image: ScanImage, r: Reader): Promise<unknown> => {
  const generate = geminiSession();
  const res = await generate(
    JSON.stringify({
      systemInstruction: { parts: [{ text: r.instructions }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: image.mediaType, data: image.data } }, { text: 'Read this photo.' }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: r.schema, temperature: 0 },
    }),
  );
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  const candidate = json.candidates?.[0];
  if (!candidate) throw json.promptFeedback?.blockReason ? new AssistantError('refused') : new Error('Gemini returned no answer');
  if (BLOCKED.has(candidate.finishReason ?? '')) throw new AssistantError('refused');
  const answer = (candidate.content?.parts ?? [])
    .filter((p) => p.text && !p.thought)
    .map((p) => p.text)
    .join('');
  return JSON.parse(answer);
};

const withClaude = async (image: ScanImage, r: Reader): Promise<unknown> => {
  let response: Anthropic.Message;
  try {
    response = await anthropic().messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      system: r.instructions,
      tools: [{ name: r.tool, description: 'Report what the photo shows.', input_schema: r.schema as unknown as Anthropic.Tool.InputSchema }],
      tool_choice: { type: 'tool', name: r.tool },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
            { type: 'text', text: 'Read this photo.' },
          ],
        },
      ],
    });
  } catch (e) {
    if (e instanceof Error && /rate|overloaded|429|529/i.test(`${e.name} ${e.message}`)) throw new AssistantError('busy');
    throw e;
  }
  if (response.stop_reason === 'refusal') throw new AssistantError('refused');
  const call = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
  if (!call) throw new Error('Claude returned no answer');
  return call.input;
};

/** Reads one photo. Throws AssistantError('busy' | 'refused') or an Error when the model could not be used. */
export const readPhoto = async (image: ScanImage, reader: Reader): Promise<unknown> => {
  const provider = assistantProvider();
  if (!provider) throw new Error('No AI provider is configured');
  if (provider === 'neon')
    return await neonStructured(
      reader.instructions,
      [imagePart(image.mediaType, image.data), { type: 'text', text: 'Read this photo.' }],
      reader.tool,
      reader.schema,
      4000,
    );
  return provider === 'claude' ? await withClaude(image, reader) : await withGemini(image, reader);
};

const MAX_BYTES = 4_000_000;
const bodySchema = z.object({ dataUrl: z.string().max(6_000_000) });

/** The signed-in person's photo from a POST of { dataUrl }, after the daily cap and the checks on what was sent. */
export const scanImageOf = async (db: Db, req: Req): Promise<ScanImage> => {
  const user = await requireUser(req);
  // Each photo costs money on a paid AI key: a generous daily cap per person stops a runaway loop or a stolen session.
  await throttle(db, `scan|${user.username}`, { max: 40, windowMinutes: 24 * 60, message: 'That is a lot of photos for one day. Try again tomorrow.' });
  if (!assistantProvider()) throw new HttpError(503, 'Photo reading needs GEMINI_API_KEY (free) or ANTHROPIC_API_KEY on the server', 'no_ai');
  const { dataUrl } = bodySchema.parse(req.body);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new HttpError(400, 'Send a JPEG, PNG or WebP photo', 'bad_image');
  if (Buffer.byteLength(m[2], 'base64') > MAX_BYTES) throw new HttpError(413, 'The photo is too large', 'too_large');
  return { mediaType: m[1] as ScanImage['mediaType'], data: m[2] };
};

/** What went wrong reading a photo, as the answer the app shows. */
export const scanError = (e: unknown): HttpError => {
  if (e instanceof AssistantError && e.message === 'busy')
    return new HttpError(429, `The AI is busy right now. Try again in a minute.${e.detail ? ` (${e.detail})` : ''}`, 'busy');
  if (e instanceof AssistantError && e.message === 'unavailable')
    return new HttpError(
      503,
      assistantProvider() === 'neon'
        ? `The Neon AI Gateway has no model to answer with${e.detail ? ` (${e.detail})` : ''}`
        : `Google no longer has the AI model this app asks for. Remove GEMINI_MODEL in Vercel (or set gemini-flash-latest) and redeploy.${e.detail ? ` (${e.detail})` : ''}`,
      'ai_unavailable',
    );
  if (e instanceof AssistantError && e.message === 'refused') return new HttpError(422, 'The AI would not read this photo', 'refused');
  return new HttpError(502, `The photo could not be read: ${e instanceof Error ? e.message : 'unknown error'}`, 'scan_failed');
};
