/**
 * Calling Google's Gemini over HTTP, shared by the Telegram assistant and the photo reader of the app: which model, and
 * what to do when the free tier is overloaded, out of quota, or when Google has retired the model asked for.
 */

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

// The "-latest" names are Google's own aliases for its current Flash models, so they keep working when a numbered model
// is retired. GEMINI_MODEL (when set) goes first; the numbered ones are the last resort. Each model has its own free quota.
const ALIASES = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
const LEGACY = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const GEMINI_RETRY_MS = 1500;
const GEMINI_BUDGET_MS = 40_000;
/** A model Google said does not exist is not asked again for this long (it costs a round trip every message). */
const GONE_MS = 6 * 60 * 60 * 1000;

/**
 * `refused`: the model declined. `busy`: the provider's rate limit (the free Gemini tier allows only a few per minute).
 * `unavailable`: Google does not have any of the models asked for (retired or renamed): waiting will not help.
 */
export class AssistantError extends Error {
  constructor(
    message: 'refused' | 'busy' | 'unavailable' | 'too many steps',
    /** What each model answered, e.g. "gemini-2.5-flash 503", shown to the family so they know it is Google's side. */
    public detail?: string,
  ) {
    super(message);
  }
}

/** Google's own explanation, e.g. "API key not valid" or "User location is not supported for the API use". */
const googleError = async (res: Response): Promise<string> => {
  const body = await res.text();
  try {
    return (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
};

/** Finish reasons that mean Google would not answer. */
export const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION']);

interface ListedModel {
  name?: string;
  supportedGenerationMethods?: string[];
}

// Specialised models (images, speech, live audio, embeddings, experiments) cannot answer a chat or read a photo as text.
const SPECIAL = /image|tts|live|audio|embedding|thinking|exp|robotics|computer|native|dialog|vision|learnlm|gemma/;

/**
 * The text models of Google's list this key can use, best first: the newest version, "flash" before "flash-lite", finished
 * models before previews. Only Flash-class models are chosen: they are the ones with a free tier.
 */
export const pickFlashModels = (list: ListedModel[]): string[] => {
  const rank = (name: string) => {
    const version = Number(/^gemini-(\d+(?:\.\d+)?)-/.exec(name)?.[1] ?? 0);
    return [-version, name.includes('flash-lite') ? 1 : 0, name.includes('preview') ? 1 : 0, name] as const;
  };
  return list
    .filter((m) => m.name && m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => (m.name as string).replace(/^models\//, ''))
    .filter((n) => /^gemini-\d+(?:\.\d+)?-flash(?:-lite)?(?:-[\w.]+)*$/.test(n) && !SPECIAL.test(n))
    .sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3].localeCompare(y[3]);
    })
    .slice(0, 4);
};

/** Asks Google which models this key can use (only done after a 404, never on the happy path). Empty when it cannot be told. */
const discover = async (): Promise<string[]> => {
  try {
    const res = await fetch(`${API}?pageSize=200`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    return pickFlashModels(((await res.json()) as { models?: ListedModel[] }).models ?? []);
  } catch {
    return [];
  }
};

/** Models Google answered "not found" for, and when. Kept while the server instance lives. */
const gone = new Map<string, number>();
/** Forgets which models were missing (for tests; a real server instance simply restarts now and then). */
export const forgetMissingModels = () => gone.clear();
const isGone = (model: string) => {
  const at = gone.get(model);
  return at !== undefined && Date.now() - at < GONE_MS;
};

/**
 * One conversation with Gemini. Google's free models are often briefly overloaded (503) or out of quota (429): retry once,
 * then move to the next model and stay on it for the rest of the conversation. A model that does not exist (404) is
 * dropped for good, and Google is asked which models do exist.
 */
export const geminiSession = () => {
  const wanted = [...new Set([process.env.GEMINI_MODEL?.trim() || '', ...ALIASES, ...LEGACY].filter(Boolean))];
  const alive = wanted.filter((m) => !isGone(m));
  const queue = alive.length ? alive : wanted;
  const asked = new Set<string>();
  const tried: string[] = [];
  let listed = false;
  let overloaded = false;
  const started = Date.now();
  let used = '';

  const generate = async (body: string): Promise<Response> => {
    let retried = false;
    while (queue.length && Date.now() - started < GEMINI_BUDGET_MS) {
      const model = queue[0];
      asked.add(model);
      let res: Response | null = null;
      try {
        res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
          body,
          signal: AbortSignal.timeout(25_000),
        });
      } catch (e) {
        if (!(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))) throw e;
      }
      if (res?.ok) {
        used = model;
        return res;
      }
      tried.push(`${model} ${res?.status ?? 'timeout'}`);

      if (res?.status === 404) {
        gone.set(model, Date.now());
        queue.shift();
        retried = false;
        if (!listed) {
          // Google knows best which models are left: try the newest of them before the old names that remain.
          listed = true;
          queue.unshift(...(await discover()).filter((m) => !asked.has(m) && !queue.includes(m)));
        }
        continue;
      }
      const busy = !res || res.status >= 500;
      if (busy && !retried) {
        retried = true;
        await new Promise((r) => setTimeout(r, GEMINI_RETRY_MS));
        continue;
      }
      if (busy || res?.status === 429) {
        overloaded = true;
        queue.shift();
        retried = false;
        continue;
      }
      throw new Error(`Gemini (${model}) ${res?.status}: ${res ? await googleError(res) : 'no response'}`);
    }
    // Every model said "not found": nothing is busy, so waiting a minute will not help.
    throw new AssistantError(overloaded || !tried.length ? 'busy' : 'unavailable', tried.join(', '));
  };
  /** `model()` is the one that answered last. */
  return Object.assign(generate, { model: () => used });
};
