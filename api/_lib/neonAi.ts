/**
 * The Neon AI Gateway (one Neon token for many providers' models), spoken in its OpenAI-compatible chat-completions dialect
 * so every model in the branch's catalog works the same way. Used by the assistant, the photo reader, the prescription
 * reader and the AI check when NEON_AI_GATEWAY_TOKEN and NEON_AI_GATEWAY_BASE_URL are set (see aiProvider.ts).
 */
import { AssistantError } from './gemini.js';

/** Models tried in this order when NEON_AI_MODEL is not set: good at tool use, and all but the last two read photos. */
const PREFERRED = ['claude-sonnet-4-6', 'claude-haiku-4-5', 'gemini-3-flash', 'gpt-5-mini', 'kimi-k3-1-pro', 'glm-5-4', 'llama-4-maverick'];
const CATALOG_MS = 10 * 60 * 1000;
const RETRY_MS = 1500;

const base = () => (process.env.NEON_AI_GATEWAY_BASE_URL ?? '').trim().replace(/\/+$/, '');
const headers = () => ({ Authorization: `Bearer ${process.env.NEON_AI_GATEWAY_TOKEN ?? ''}`, 'Content-Type': 'application/json' });

export const neonAiConfigured = (): boolean => !!(process.env.NEON_AI_GATEWAY_TOKEN && base());

interface CatalogModel {
  id: string;
  enabled?: boolean;
  unavailable_reason?: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
}

let catalog: { at: number; models: CatalogModel[] } | null = null;
/** Forgets the cached catalog (for tests). */
export const forgetNeonCatalog = () => {
  catalog = null;
};

const listModels = async (): Promise<CatalogModel[]> => {
  if (catalog && Date.now() - catalog.at < CATALOG_MS) return catalog.models;
  const res = await fetch(`${base()}/v1/models`, { headers: headers(), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Neon AI Gateway ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const models = ((await res.json()) as { data?: CatalogModel[] }).data ?? [];
  catalog = { at: Date.now(), models };
  return models;
};

const isChat = (m: CatalogModel) => !/embed|bge-|gte-/.test(m.id) && (m.architecture?.output_modalities ?? ['text']).includes('text');

/**
 * The model to ask: NEON_AI_MODEL when set, else the first enabled one of PREFERRED, else any enabled chat model (ones that
 * read images first). When the catalog has none enabled, the gateway's reason is passed on: a new Neon account has no AI
 * credits, so every model reads "paid_plan_required" until a card is added and credits are bought on the Billing page.
 */
export const pickNeonModel = (models: CatalogModel[], wanted = process.env.NEON_AI_MODEL?.trim()): string => {
  if (wanted) return wanted;
  const enabled = models.filter((m) => m.enabled !== false && isChat(m));
  const preferred = PREFERRED.find((id) => enabled.some((m) => m.id === id));
  if (preferred) return preferred;
  const seeing = enabled.find((m) => m.architecture?.input_modalities?.includes('image'));
  const any = seeing ?? enabled[0];
  if (any) return any.id;
  const reason = models.find((m) => m.unavailable_reason)?.unavailable_reason;
  throw new AssistantError(
    'unavailable',
    reason === 'paid_plan_required' ? 'Neon AI Gateway: no AI credits yet (Neon Console → Billing)' : `Neon AI Gateway: ${reason ?? 'no models'}`,
  );
};

export type NeonContent = string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[];
export type NeonMessage =
  | { role: 'system' | 'user'; content: NeonContent }
  | { role: 'assistant'; content: string | null; tool_calls?: NeonToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export interface NeonToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
export interface NeonTool {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}
interface NeonChoice {
  message: { content?: string | null; tool_calls?: NeonToolCall[]; refusal?: string | null };
  finish_reason?: string;
}

export const imagePart = (mediaType: string, data: string) => ({ type: 'image_url' as const, image_url: { url: `data:${mediaType};base64,${data}` } });

/** One chat-completions call. A busy gateway (429, 5xx, timeout) is retried once, then reported as AssistantError('busy'). */
export const neonChat = async (body: {
  messages: NeonMessage[];
  tools?: NeonTool[];
  tool_choice?: 'auto' | { type: 'function'; function: { name: string } };
  max_tokens?: number;
  temperature?: number;
}): Promise<{ choice: NeonChoice; model: string }> => {
  const model = pickNeonModel(await listModels());
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(`${base()}/v1/chat/completions`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ model, ...body }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (e) {
      if (!(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))) throw e;
    }
    if (res?.ok) {
      const json = (await res.json()) as { choices?: NeonChoice[] };
      const choice = json.choices?.[0];
      if (!choice) throw new Error('Neon AI Gateway returned no answer');
      if (choice.message.refusal || choice.finish_reason === 'content_filter') throw new AssistantError('refused');
      return { choice, model };
    }
    const status = res?.status ?? 0;
    const text = res ? (await res.text()).slice(0, 300) : 'timeout';
    if ((status === 0 || status === 429 || status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, RETRY_MS));
      continue;
    }
    if (status === 0 || status === 429 || status >= 500) throw new AssistantError('busy', `${model} ${status || 'timeout'}`);
    if (status === 403 || status === 404) {
      catalog = null;
      throw new AssistantError(
        'unavailable',
        /paid_plan_required/.test(text) ? `${model}: no AI credits yet (Neon Console → Billing)` : `${model} ${status}: ${text}`,
      );
    }
    throw new Error(`Neon AI Gateway (${model}) ${status}: ${text}`);
  }
};

/** Asks for one answer in a given shape by making the model call a single tool, and returns that tool's arguments. */
export const neonStructured = async (instructions: string, content: NeonContent, tool: string, schema: object, maxTokens = 3000): Promise<unknown> => {
  const { choice } = await neonChat({
    messages: [
      { role: 'system', content: instructions },
      { role: 'user', content },
    ],
    tools: [{ type: 'function', function: { name: tool, description: 'Report the answer.', parameters: schema } }],
    tool_choice: { type: 'function', function: { name: tool } },
    max_tokens: maxTokens,
    temperature: 0,
  });
  const call = choice.message.tool_calls?.find((c) => c.function.name === tool);
  if (call) return JSON.parse(call.function.arguments || '{}');
  // Some models answer in plain JSON instead of calling the tool.
  const text = (choice.message.content ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!text) throw new Error('Neon AI Gateway returned no answer');
  return JSON.parse(text);
};
