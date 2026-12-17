import type { LabScan } from '@shared/labs';
import type { PrescriptionDraft } from '@shared/medicineParse';
import type { NotifKind, NotifParams } from '@shared/notifCopy';
import type { AiCheck, AppSettings, BankStatement, Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, StatementLink, Trip, User } from '@shared/types';
import type { WaterScan } from '@shared/water';

/** Thin client for the FamilyFlow API. The browser never talks to the database directly. */

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public issues?: { path: string; message: string }[],
    /** The whole JSON answer, for the few errors that carry data (a conflict hands back the latest copy). */
    public body?: unknown,
  ) {
    super(message);
  }
}

export const UNAUTHENTICATED_EVENT = 'familyflow:unauthenticated';

/**
 * The Mini App's sign-in token, kept for the life of the tab. Inside Telegram Web the app runs in an iframe where cookies are blocked,
 * so the token is sent in a header instead; everywhere else it is never set and the cookie does the work.
 */
const TOKEN_KEY = 'familyflow:token';
export const authToken = {
  get: (): string | null => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* the page still works for as long as it stays open */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* nothing stored */
    }
  },
};

export const request = async <T = unknown>(method: string, path: string, body?: unknown): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(authToken.get() ? { Authorization: `Bearer ${authToken.get()}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline.', 'offline');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event(UNAUTHENTICATED_EVENT));
    // Without a JSON body the function itself crashed or timed out; Vercel names the reason in x-vercel-error.
    const reason = data?.error ?? (res.headers.get('x-vercel-error') || res.statusText || 'Server error');
    throw new ApiError(res.status, reason, data?.code, data?.issues, data ?? undefined);
  }
  return data as T;
};

/** A file as bytes (a photo or PDF attached to a record), sent with the same sign-in as every other request. */
export const requestBytes = async (path: string): Promise<Uint8Array> => {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { credentials: 'same-origin', headers: authToken.get() ? { Authorization: `Bearer ${authToken.get()}` } : undefined });
  } catch {
    throw new ApiError(0, 'You appear to be offline.', 'offline');
  }
  if (!res.ok) throw new ApiError(res.status, res.statusText || 'Could not load the file');
  return new Uint8Array(await res.arrayBuffer());
};

// ---------- session ----------
export interface FamilyData {
  milestones: Milestone[];
  growth: GrowthRecord[];
  health: MedicalRecord[];
  expenses: Expense[];
  trips: Trip[];
  caregivers: Caregiver[];
  statements: BankStatement[];
}

export interface Bootstrap {
  user: User;
  data: FamilyData;
  /** Everyone with a sign-in (for recognising transfers between the family's own bank accounts). */
  accounts?: { username: string; name: string }[];
  settings: AppSettings | null;
  avatar: string | null;
  unread: number;
}

export const fetchBootstrap = () => request<Bootstrap>('GET', '/bootstrap');
export const loginWithPassword = (username: string, password: string) => request<{ user: User }>('POST', '/auth/login', { username, password });
/** Neon Auth (email sign-in): the JWT from neonAuth.ts in, the family account it is linked to out. */
export const loginWithNeonAuth = (token: string) => request<{ user: User }>('POST', '/auth/neon', { token });
export const fetchNeonAuthLink = () => request<{ configured: boolean; linked: string | null }>('GET', '/auth/neon/link');
export const linkNeonAuth = (token: string) => request<{ linked: string }>('POST', '/auth/neon/link', { token });
export const unlinkNeonAuth = () => request<{ linked: null }>('DELETE', '/auth/neon/link');
/** Signing in with Telegram on a browser: a request and the link that opens the bot on it, then asked every few seconds until Yes is tapped there. */
export const startTelegramSignIn = () => request<{ secret: string; url: string; bot: string; expiresInSeconds: number }>('POST', '/auth/telegram/start');
export const pollTelegramSignIn = (secret: string) => request<{ pending: true } | { user: User; token: string }>('POST', '/auth/telegram/poll', { secret });
export const logoutRequest = async () => {
  try {
    await request('POST', '/auth/logout');
  } finally {
    authToken.clear();
  }
};
/** Ends every sign-in of this account on every device; this device stays signed in. */
export const signOutEverywhere = () => request('POST', '/auth/logout-all');
/** A new password for the signed-in person; other devices are signed out. Rejects with code wrong/`weak_password`/`same_password`. */
export const changePassword = (current: string, next: string) => request('POST', '/auth/password', { current, next });

// ---------- records ----------
const put = (resource: string, id: string, value: unknown) => request('PUT', `/data/${resource}/${encodeURIComponent(id)}`, value);
const del = (resource: string, id: string) => request('DELETE', `/data/${resource}/${encodeURIComponent(id)}`);

export const saveMilestone = (m: Milestone) => put('milestones', m.id, m);
export const deleteMilestone = (id: string) => del('milestones', id);
export const saveGrowthRecord = (g: GrowthRecord) => put('growth', g.id, g);
export const deleteGrowthRecord = (id: string) => del('growth', id);
export const saveHealthRecord = (r: MedicalRecord) => put('health', r.id, r);
export const deleteHealthRecord = (id: string) => del('health', id);
export const saveExpense = (e: Expense) => put('expenses', e.id, e);
export const deleteExpense = (id: string) => del('expenses', id);
export const saveTrip = (t: Trip) => put('trips', t.id, t);
export const deleteTrip = (id: string) => del('trips', id);
export const saveCaregiver = (c: Caregiver) => put('caregivers', c.id, c);
export const deleteCaregiver = (id: string) => del('caregivers', id);

export const saveSettings = (s: AppSettings) => request('PUT', '/settings', s);
export const importStatement = (statement: Omit<BankStatement, 'importedAt' | 'importedBy'>, expenses: Expense[], links: StatementLink[] = []) =>
  request<{ ok: boolean; added: number; skipped: number }>('POST', '/import/statement', { statement, expenses, links });
/** Reads a photo of a water bill (or the meter) with the AI; nothing is saved, the form is filled in for checking. */
export const scanWaterPhoto = (dataUrl: string) => request<WaterScan>('POST', '/scan/water', { dataUrl });
/** Reads a photo of a lab sheet with the AI; nothing is saved, the form is filled in for checking. */
export const scanLabPhoto = (dataUrl: string) => request<LabScan>('POST', '/scan/lab', { dataUrl });
/** Reads a prescription (a pasted summary, words, or photos) into a draft to check; nothing is saved. */
export const parsePrescription = (body: { text?: string; images?: { mediaType: 'image/jpeg'; data: string }[] }) =>
  request<{ draft: PrescriptionDraft; memberId: string | null; source: 'paste' | 'ai' }>('POST', '/medicine/parse', body);
/** Whether the AI can read photos and words, and whether reminders arrive at their exact times. */
export const fetchMedicineInfo = () => request<{ ai: boolean; timed: boolean }>('GET', '/medicine/info');
/** A PDF from the server, for the browser to save or share. */
const fetchPdf = async (path: string): Promise<Blob> => {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: authToken.get() ? { Authorization: `Bearer ${authToken.get()}` } : {},
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline.', 'offline');
  }
  if (!res.ok) {
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
    throw new ApiError(res.status, data?.error ?? (res.statusText || 'Server error'), data?.code);
  }
  return res.blob();
};
/** The family's month as a PDF (money, subscriptions, health, what is coming up). */
export const fetchMonthlyReport = (month: string, lang: 'en' | 'km') => fetchPdf(`/report/monthly?month=${encodeURIComponent(month)}&lang=${lang}`);
/** The summary of an illness for the doctor, as a PDF. */
export const fetchIllnessPdf = (id: string, lang: 'en' | 'km') => fetchPdf(`/report/illness?id=${encodeURIComponent(id)}&lang=${lang}`);
/** The same PDF, sent by the bot to the person's own Telegram chat (inside the Mini App, where files cannot be saved). */
export const sendIllnessPdfToTelegram = (id: string, lang: 'en' | 'km') => request<{ ok: boolean }>('POST', '/report/illness/telegram', { id, lang });

/** One question to the assistant (the Telegram bot's brain), with any photos (JPEG, base64) and one voice note (WAV, base64). `saved` lists any expenses it recorded, so the app can refresh. */
export const askFamily = (body: {
  text: string;
  recent: { role: 'user' | 'bot'; text: string }[];
  images?: { mediaType: 'image/jpeg'; data: string }[];
  audio?: { mediaType: 'audio/wav'; data: string };
}) => request<{ reply: string; saved: string[] }>('POST', '/ask', body);
/** Whether the AI is set up and can listen to a voice note (only Gemini can). */
export const fetchAskInfo = () => request<{ ready: boolean; voice: boolean }>('GET', '/ask');
export const mergeExpenses = (keep: string, remove: string) => request<{ ok: boolean }>('POST', '/expenses/merge', { keep, remove });
export const saveUserAvatar = (dataUrl: string) => request('PUT', '/profile/avatar', { avatar: dataUrl });

// ---------- notifications ----------
export interface AppNotification {
  id: number;
  kind: NotifKind;
  params: NotifParams;
  url: string;
  createdAt: string;
  read: boolean;
}

export const fetchNotifications = () => request<{ notifications: AppNotification[] }>('GET', '/notifications').then((r) => r.notifications);
export const markNotificationsRead = (target: { ids: number[] } | { all: true }) => request('POST', '/notifications/read', target);
export const fetchPushKey = () => request<{ publicKey: string | null }>('GET', '/push/config').then((r) => r.publicKey);
export const registerPushSubscription = (sub: PushSubscriptionJSON) => request('POST', '/push/subscribe', sub);
export const removePushSubscription = (endpoint: string) => request('POST', '/push/unsubscribe', { endpoint });
export const sendTestPush = () => request('POST', '/push/test');

// ---------- admin ----------
export interface ServerHealth {
  ok: boolean;
  database: string;
  serverRegion: string | null;
  databaseRegion: string | null;
  databaseMs: number;
}
export const checkServer = () => request<ServerHealth>('GET', '/health');

export interface CopyStep {
  done: boolean;
  next: { table: string; offset: number } | null;
  progress: number;
}
export const fetchCopyStatus = () => request<{ available: boolean; from: string | null; to: string | null }>('GET', '/admin/copy-old');
export const copyOldDatabase = (body: { password: string } | { cursor: { table: string; offset: number } }) =>
  request<CopyStep>('POST', '/admin/copy-old', body);
export const wipeFamilyData = (password: string) => request('POST', '/admin/reset', { password, confirm: 'DELETE' });

export interface TelegramStatus {
  configured: boolean;
  /** Which AI understands free text and photos: Claude (ANTHROPIC_API_KEY), Gemini (GEMINI_API_KEY) or the Neon AI Gateway; null when none is set. */
  ai: 'claude' | 'gemini' | 'neon' | null;
  bot: string | null;
  chats: { chatId: number; title: string; linkedAt: string }[];
  /** Admins only: whether Telegram has been pointed at this deployment. */
  webhook?: { connected: boolean; elsewhere: string | null; error: string | null } | null;
}
export const fetchTelegramStatus = () => request<TelegramStatus>('GET', '/telegram/status');
export const createTelegramLink = () => request<{ url: string; bot: string }>('POST', '/telegram/link');
export const disconnectTelegramChat = (chatId: number) => request('DELETE', `/telegram/chats/${chatId}`);
export const testTelegramAi = () => request<AiCheck>('POST', '/telegram/test-ai');
export const setupTelegramWebhook = () => request<{ ok: true; bot: string }>('POST', '/telegram/setup');
