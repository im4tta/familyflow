import { type Req, relyingParty } from './http.js';

/**
 * The address people reach the app at, for links the bot sends (share links, the Mini App). It comes from APP_ORIGIN when set,
 * then from Vercel's production address, and otherwise from the last webhook call (Telegram calls the address the bot was set up with).
 */

let lastSeen: string | null = null;

/** Remembers the address a webhook call arrived on. */
export const rememberOrigin = (req: Req) => {
  lastSeen = relyingParty(req).origins[0] ?? null;
};

/** The address the Mini App opens at. Telegram only accepts https, so on a plain http address (a test, local work) there is none. */
export const webAppUrl = (): string | null => {
  const origin = appOrigin();
  return origin?.startsWith('https://') ? origin : null;
};

export const appOrigin = (): string | null => {
  const configured = process.env.APP_ORIGIN?.split(',')[0]?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}` : lastSeen;
};
