import type { AiCheck } from '../../shared/types.js';
import { anthropic, assistantProvider, CLAUDE_MODEL } from './aiProvider.js';
import { AssistantError, geminiSession } from './gemini.js';
import { neonChat } from './neonAi.js';

/**
 * A one-word question to the AI, to find out whether it answers and which model does. When it does not, the reason is
 * Google's own (a retired model, a bad key, the free quota), so the fix is clear instead of a guess.
 */
export const checkAi = async (): Promise<AiCheck> => {
  const provider = assistantProvider();
  if (!provider) return { ok: false, provider, problem: 'no_ai' };
  const started = Date.now();
  try {
    if (provider === 'claude') {
      await anthropic().messages.create({ model: CLAUDE_MODEL, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with the single word: ok' }] });
      return { ok: true, provider, model: CLAUDE_MODEL, ms: Date.now() - started };
    }
    if (provider === 'neon') {
      const { model } = await neonChat({ messages: [{ role: 'user', content: 'Reply with the single word: ok' }], max_tokens: 16, temperature: 0 });
      return { ok: true, provider, model, ms: Date.now() - started };
    }
    const generate = geminiSession();
    await generate(
      JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ok' }] }],
        generationConfig: { maxOutputTokens: 64, temperature: 0 },
      }),
    );
    return { ok: true, provider, model: generate.model(), ms: Date.now() - started };
  } catch (e) {
    if (e instanceof AssistantError)
      return {
        ok: false,
        provider,
        problem: e.message === 'busy' || e.message === 'unavailable' || e.message === 'refused' ? e.message : 'error',
        detail: e.detail,
      };
    return { ok: false, provider, problem: 'error', detail: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
};
