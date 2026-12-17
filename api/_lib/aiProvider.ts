import Anthropic from '@anthropic-ai/sdk';

import { neonAiConfigured } from './neonAi.js';

type AiProvider = 'claude' | 'gemini' | 'neon';

/**
 * Which model reads the bot's messages: Claude when ANTHROPIC_API_KEY is set, else Gemini when GEMINI_API_KEY is set, else the
 * Neon AI Gateway when its token and URL are set (`neon env pull` writes them). A key set on purpose wins over the gateway.
 */
export const assistantProvider = (): AiProvider | null =>
  process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.GEMINI_API_KEY ? 'gemini' : neonAiConfigured() ? 'neon' : null;

export const CLAUDE_MODEL = 'claude-opus-5-5';

let client: Anthropic | null = null;
/** The Claude client, made once (it is only used when ANTHROPIC_API_KEY is set). */
export const anthropic = (): Anthropic => {
  client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 });
  return client;
};
