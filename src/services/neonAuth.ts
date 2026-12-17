import { request } from './api';

/**
 * Email sign-in through Neon Auth (Managed Better Auth on the Neon branch). The browser signs in to Neon Auth, takes the
 * short-lived JWT it issues and hands it to the app's server, which checks it and decides which family account it is
 * (see api/_lib/neonAuth.ts). The Neon Auth URL comes from the server, so it is never baked into the build; the SDK is
 * loaded only when someone uses this.
 */

export class NeonAuthError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

const makeClient = async (url: string) => (await import('@neon/auth')).createAuthClient(url);
type Client = Awaited<ReturnType<typeof makeClient>>;
let client: Promise<Client | null> | null = null;

const getClient = (): Promise<Client | null> => {
  client ??= request<{ url: string | null }>('GET', '/auth/neon/config')
    .then(({ url }) => (url ? makeClient(url) : null))
    .catch(() => {
      client = null;
      return null;
    });
  return client;
};

/** Whether this deployment offers email sign-in (Neon Auth is set up on the server). */
export const neonAuthAvailable = async (): Promise<boolean> => (await getClient()) !== null;

/** The raw HTTP status of a Neon Auth failure, returned as `{ error }` or thrown (an AuthHttpError keeps it in `error.status`). */
const statusOf = (e: unknown): number | undefined => {
  const err = e as { status?: unknown; error?: { status?: unknown } } | null | undefined;
  const raw = err?.error?.status ?? err?.status;
  return typeof raw === 'number' ? raw : undefined;
};

const failed = (error: unknown): never => {
  const e = error as { message?: string; code?: string } | null | undefined;
  throw new NeonAuthError(e?.message || e?.code || 'Email sign-in failed', statusOf(error));
};

/** Runs one Neon Auth call; a thrown HTTP error becomes a NeonAuthError, a network failure is passed on as it is. */
const call = async <T extends { error?: unknown }>(run: () => Promise<T>): Promise<T> => {
  let result: T;
  try {
    result = await run();
  } catch (e) {
    if (statusOf(e) !== undefined) failed(e);
    throw e;
  }
  if (result.error) failed(result.error);
  return result;
};

/**
 * Signs in to (or, with `name`, creates) a Neon Auth login and returns its JWT. The Neon Auth session itself is ended at
 * once: the app keeps its own session, and this login is only used to prove who someone is.
 */
export const neonAuthToken = async (email: string, password: string, name?: string): Promise<string> => {
  const c = await getClient();
  if (!c) throw new NeonAuthError('Email sign-in is not set up', 404);
  await call(() => (name ? c.signUp.email({ email, password, name }) : c.signIn.email({ email, password })));
  const issued = await call(() => c.token());
  const token = issued.data?.token;
  if (!token) failed(null);
  await c.signOut().catch(() => undefined);
  return token as string;
};
