import Anthropic from '@anthropic-ai/sdk';

/** Which model reads the bot's messages: Claude when ANTHROPIC_API_KEY is set, else Gemini when GEMINI_API_KEY is set. */
export const assistantProvider = (): 'claude' | 'gemini' | null => (process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.GEMINI_API_KEY ? 'gemini' : null);

export const CLAUDE_MODEL = 'claude-opus-5-5';

let client: Anthropic | null = null;
/** The Claude client, made once (it is only used when ANTHROPIC_API_KEY is set). */
export const anthropic = (): Anthropic => {
  client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 });
  return client;
};
