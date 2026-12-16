import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { checkAi } from './aiCheck.js';
import { assistantProvider } from './aiProvider.js';
import type { Db } from './db.js';
import { HttpError, type Req, type Res, relyingParty, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { requireUser } from './session.js';

/**
 * The family's Telegram bot: a thin client for the Bot API plus the routes the app uses to connect a chat to an account.
 * What the bot does with a message lives in telegramBot.ts.
 *
 * Setup needs one environment variable, TELEGRAM_BOT_TOKEN (from @BotFather). The webhook secret Telegram sends back on
 * every update is derived from the token and SESSION_SECRET, so it never has to be configured by hand.
 */

const API = 'https://api.telegram.org';
const MAX_MESSAGE = 4000; // Telegram's limit is 4096 characters

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
export const telegramConfigured = () => !!token();

/** Letters, digits, _ and - only (Telegram's rule for secret_token). */
export const webhookSecret = () =>
  process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ||
  createHmac('sha256', process.env.SESSION_SECRET ?? '')
    .update(`telegram-webhook:${token()}`)
    .digest('base64url');

export const secretMatches = (given: unknown) => {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(webhookSecret());
  return a.length === b.length && timingSafeEqual(a, b);
};

const call = async <T>(method: string, body: object = {}): Promise<T> => {
  // Files go up as multipart form data (fetch sets the boundary itself); everything else is JSON.
  const res = await fetch(`${API}/bot${token()}/${method}`, {
    method: 'POST',
    ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
  return json.result as T;
};

/** Rows of tap-able buttons under a message; `data` comes back in a callback_query when tapped (64 bytes at most). */
export type Buttons = { text: string; data: string }[][];
/**
 * Keys that stand in for the phone keyboard (the main menu); tapping one sends its label as an ordinary message. A key with a
 * `webApp` address instead opens the Mini App at that address (https only), and sends nothing; a `location` key shares where the phone is.
 */
export interface Menu {
  menu: (string | { text: string; webApp: string } | { text: string; location: true })[][];
}
/** At most `max` characters, never cutting an emoji in half (a lone half would make Telegram refuse the whole message). */
export const clipText = (text: string, max: number): string => {
  const chars = Array.from(text.trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

const keyboard = (buttons?: Buttons | Menu) =>
  !buttons
    ? {}
    : 'menu' in buttons
      ? {
          reply_markup: {
            keyboard: buttons.menu.map((row) =>
              row.map((key) =>
                typeof key === 'string'
                  ? { text: key }
                  : 'location' in key
                    ? { text: key.text, request_location: true }
                    : { text: key.text, web_app: { url: key.webApp } },
              ),
            ),
            resize_keyboard: true,
            is_persistent: true,
          },
        }
      : { reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: clipText(b.text, 64) || '·', callback_data: b.data }))) } };

/** POST /api/telegram/test-ai: asks the AI one word and reports which model answered, or why none did. */
export const testAi = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (user.role !== 'Admin') throw new HttpError(403, 'Admins only');
  // It calls the paid AI each time, so even an admin can only run it a few times an hour.
  await throttle(db, `test-ai|${user.username}`, { max: 10, windowMinutes: 60, message: 'The AI check was run too often. Try again later.' });
  sendJson(res, 200, await checkAi());
};

/** Sends plain text (no Markdown, so nothing a reply contains can break the formatting), split to fit Telegram's limit. */
export const sendMessage = async (chatId: number, text: string, buttons?: Buttons | Menu) => {
  const chunks: string[] = [];
  let rest = text.trim() || '…';
  while (rest.length > MAX_MESSAGE) {
    const cut = rest.lastIndexOf('\n', MAX_MESSAGE) > MAX_MESSAGE / 2 ? rest.lastIndexOf('\n', MAX_MESSAGE) : MAX_MESSAGE;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  chunks.push(rest);
  for (const [i, chunk] of chunks.entries())
    await call('sendMessage', {
      chat_id: chatId,
      text: chunk,
      link_preview_options: { is_disabled: true },
      ...(i === chunks.length - 1 ? keyboard(buttons) : {}),
    });
};

/** Sends a file (a CSV export) with an optional caption. */
export const sendDocument = async (chatId: number, fileName: string, content: string | Uint8Array, caption?: string, type = 'text/csv') => {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('document', new Blob([content as BlobPart], { type }), fileName);
  if (caption) form.set('caption', caption.slice(0, 1000));
  await call('sendDocument', form);
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Sends text in a block that Telegram lets you copy with one tap (a <pre> block), so a delivery note or an address goes into
 * another app without selecting anything. The text is escaped, so nothing in it can be read as formatting.
 */
export const sendCopyable = (chatId: number, text: string, buttons?: Buttons) =>
  call('sendMessage', {
    chat_id: chatId,
    text: `<pre>${escapeHtml(text.slice(0, MAX_MESSAGE - 20))}</pre>`,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...keyboard(buttons),
  });

/** Sends a map pin: Telegram shows the place on a map that can be opened in any maps app and forwarded. */
export const sendLocation = (chatId: number, latitude: number, longitude: number) => call('sendLocation', { chat_id: chatId, latitude, longitude });

/** Sends a PNG image (a QR code) with an optional caption. */
export const sendPhoto = async (chatId: number, fileName: string, png: Uint8Array, caption?: string) => {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('photo', new Blob([png as BlobPart], { type: 'image/png' }), fileName);
  if (caption) form.set('caption', caption.slice(0, 1000));
  await call('sendPhoto', form);
};

/** Replaces the text (and buttons) of a message the bot sent earlier. */
export const editMessage = (chatId: number, messageId: number, text: string, buttons?: Buttons) =>
  call('editMessageText', { chat_id: chatId, message_id: messageId, text: text.slice(0, MAX_MESSAGE), ...keyboard(buttons) }).catch(() => {});

/** Swaps only the buttons under a message the bot sent earlier. */
export const editButtons = (chatId: number, messageId: number, buttons: Buttons) =>
  call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, ...keyboard(buttons) }).catch(() => {});

/** Stops the button's loading spinner; `text` shows as a small toast. */
export const answerButton = (id: string, text?: string) => call('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) }).catch(() => {});

export const sendTyping = (chatId: number) => call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});

/** Downloads a file someone sent the bot (Telegram serves files up to 20 MB to bots). */
export const downloadFile = async (fileId: string): Promise<Uint8Array> => {
  const file = await call<{ file_path?: string }>('getFile', { file_id: fileId });
  if (!file.file_path) throw new Error('Telegram did not return the file');
  const res = await fetch(`${API}/file/bot${token()}/${file.file_path}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Could not download the file (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
};

let botName: string | null = null;
export const botUsername = async (): Promise<string> => {
  try {
    botName ??= process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') || (await call<{ username: string }>('getMe')).username;
  } catch {
    throw new HttpError(
      502,
      'Telegram did not accept TELEGRAM_BOT_TOKEN. Copy the token from @BotFather again, update it in Vercel and redeploy.',
      'telegram_token',
    );
  }
  return botName;
};

/** What the bot needs Telegram to send: messages, and taps on the buttons under them. */
const UPDATES = ['message', 'callback_query'];
const WEBHOOK_CHECK_MS = 60 * 60 * 1000;
let webhookCheckedAt = 0;

/** Forgets that the webhook was checked (for tests; a real server instance simply restarts now and then). */
export const forgetWebhookCheck = () => {
  webhookCheckedAt = 0;
};

/**
 * Telegram only sends the kinds of update a webhook was registered for. The first version of the bot registered "messages"
 * only, so a bot set up back then never hears a tap on a button: the menu keys work (they are messages) and every button
 * under a question does nothing, while Settings still says "Connected" because the address is right. This looks at what
 * Telegram is sending and, when taps are missing, registers the same address again with them added. At most once an hour
 * per server instance. True when it repaired something.
 */
export const ensureWebhookUpdates = async (): Promise<boolean> => {
  if (!telegramConfigured() || Date.now() - webhookCheckedAt < WEBHOOK_CHECK_MS) return false;
  webhookCheckedAt = Date.now();
  try {
    const info = await call<{ url?: string; allowed_updates?: string[] }>('getWebhookInfo');
    // No list at all means Telegram sends everything.
    if (!info.url || !info.allowed_updates?.length || UPDATES.every((u) => info.allowed_updates?.includes(u))) return false;
    await call('setWebhook', { url: info.url, secret_token: webhookSecret(), allowed_updates: UPDATES, max_connections: 10 });
    console.warn(`Telegram webhook only sent ${info.allowed_updates.join(', ')}; now also sends button taps`);
    return true;
  } catch (e) {
    console.error('Could not check the Telegram webhook', e);
    webhookCheckedAt = 0;
    return false;
  }
};

let commandsCheckedAt = 0;

/**
 * The "/" menu is only written when someone runs Settings → Telegram → Set up, so a command added later (or one the menu never had)
 * is missing from it, and the menu and the commands the bot answers drift apart. This compares the menu with the bot's own list and
 * writes it again when they differ: at most once an hour per server instance, so a deploy is enough to bring the menu up to date.
 */
export const ensureCommandMenu = async (): Promise<void> => {
  if (!telegramConfigured() || Date.now() - commandsCheckedAt < WEBHOOK_CHECK_MS) return;
  commandsCheckedAt = Date.now();
  try {
    for (const lang of [undefined, 'km'] as const) {
      const want = commandsFor(lang);
      const have = await call<{ command: string; description: string }[] | boolean>('getMyCommands', lang ? { language_code: lang } : {});
      const same =
        Array.isArray(have) &&
        JSON.stringify(have.map((c) => [c.command, c.description])) === JSON.stringify(want.commands.map((c) => [c.command, c.description]));
      if (!same) await call('setMyCommands', want);
    }
  } catch (e) {
    console.error('Could not check the Telegram command menu', e);
    commandsCheckedAt = 0;
  }
};

/** Forgets that the command menu was checked (for tests). */
export const forgetCommandMenuCheck = () => {
  commandsCheckedAt = 0;
};

// ---------- routes used by the app (Settings → Telegram) ----------

const requireConfigured = () => {
  if (!telegramConfigured())
    throw new HttpError(503, 'The Telegram bot is not set up. Add TELEGRAM_BOT_TOKEN in Vercel, then redeploy.', 'telegram_unconfigured');
};

/** GET: whether the bot is set up, and which Telegram chats are connected to this account. */
export const telegramStatus = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (!telegramConfigured()) return sendJson(res, 200, { configured: false, ai: assistantProvider(), bot: null, chats: [] });
  const here = `${relyingParty(req).origins[0]}/api/telegram/webhook`;
  // An admin opening Settings also repairs a webhook that stopped sending button taps (see ensureWebhookUpdates).
  if (user.role === 'Admin') await ensureWebhookUpdates();
  const [chats, bot, webhook] = await Promise.all([
    db.query(`SELECT chat_id, title, linked_at FROM telegram_chats WHERE username = $1 ORDER BY linked_at`, [user.username]),
    botUsername().catch(() => null),
    user.role === 'Admin' ? call<{ url: string; last_error_message?: string }>('getWebhookInfo').catch(() => null) : Promise.resolve(null),
  ]);
  sendJson(res, 200, {
    configured: true,
    ai: assistantProvider(),
    bot,
    chats: chats.map((c) => ({ chatId: Number(c.chat_id), title: c.title ?? '', linkedAt: c.linked_at })),
    // Telegram sends to one address. If it points somewhere else (another deployment), "Set up" moves it here.
    webhook: webhook
      ? {
          connected: webhook.url === here,
          elsewhere: webhook.url && webhook.url !== here ? new URL(webhook.url).host : null,
          error: webhook.last_error_message ?? null,
        }
      : null,
  });
};

/** POST: a one-time link that opens the bot and connects that Telegram chat to this account (valid 15 minutes). */
/** A one-time link that connects whoever opens it in Telegram to this account (15 minutes by default; an invitation for someone else lasts longer). */
export const telegramLinkFor = async (db: Db, username: string, minutes = 15): Promise<{ url: string; bot: string }> => {
  requireConfigured();
  const code = randomBytes(12).toString('base64url');
  await db.batch([
    { text: `DELETE FROM telegram_link_codes WHERE username = $1 OR expires_at < now()`, params: [username] },
    {
      text: `INSERT INTO telegram_link_codes (code, username, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
      params: [code, username, String(minutes)],
    },
  ]);
  const bot = await botUsername();
  return { url: `https://t.me/${bot}?start=${code}`, bot };
};

export const createTelegramLink = async (db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  sendJson(res, 200, await telegramLinkFor(db, user.username));
};

/** DELETE: disconnects one of this account's chats. */
export const deleteTelegramChat = async (db: Db, req: Req, res: Res, chatId: string) => {
  const user = await requireUser(req);
  const id = z.coerce.number().int().parse(chatId);
  await db.query(`DELETE FROM telegram_chats WHERE chat_id = $1 AND username = $2`, [id, user.username]);
  sendJson(res, 200, { ok: true });
};

/** The command menu Telegram shows (the "/" list), in Khmer and in English. Every command the bot answers is here. */
const COMMANDS: Record<'km' | 'en', { command: string; description: string }[]> = {
  km: [
    { command: 'today', description: 'សង្ខេបថ្ងៃនេះ' },
    { command: 'spent', description: 'ចំណាយខែនេះ' },
    { command: 'water', description: 'វិក្កយបត្រទឹកចុងក្រោយ' },
    { command: 'tasks', description: 'ការងារនៅផ្ទះថ្ងៃនេះ' },
    { command: 'address', description: 'ផ្ញើអាសយដ្ឋានរបស់យើង' },
    { command: 'emergency', description: 'លេខសង្គ្រោះបន្ទាន់' },
    { command: 'medical', description: 'កាតសុខភាពរបស់សមាជិកគ្រួសារ' },
    { command: 'split', description: 'ចំណាយរួមគ្នា៖ អ្នកណាជំពាក់អ្នកណា' },
    { command: 'pocket', description: 'ប្រាក់ហោប៉ៅ' },
    { command: 'ask', description: 'សុំចំណាយប្រាក់ហោប៉ៅ (កូន)' },
    { command: 'buy', description: 'ដាក់របស់ចូលបញ្ជីទិញ' },
    { command: 'list', description: 'បញ្ជីទិញ' },
    { command: 'medicine', description: 'ផែនការថ្នាំ' },
    { command: 'sick', description: 'អ្នកឈឺ សីតុណ្ហភាព និងដូសបន្ទាប់' },
    { command: 'dates', description: 'ថ្ងៃកំណើត និងខួបដែលជិតមកដល់' },
    { command: 'report', description: 'របាយការណ៍ចំណាយ' },
    { command: 'wifi', description: 'ឈ្មោះ និងពាក្យសម្ងាត់ Wi-Fi' },
    { command: 'expense', description: 'បន្ថែមចំណាយ' },
    { command: 'growth', description: 'បន្ថែមការវាស់កំណើន' },
    { command: 'health', description: 'បន្ថែមកំណត់ត្រាសុខភាព' },
    { command: 'menu', description: 'បង្ហាញម៉ឺនុយ' },
    { command: 'notify', description: 'ការកំណត់ការជូនដំណឹង' },
    { command: 'undo', description: 'លុបការកត់ត្រាចុងក្រោយ' },
    { command: 'cancel', description: 'បោះបង់សំណួរដែលកំពុងសួរ' },
    { command: 'help', description: 'អ្វីដែលខ្ញុំអាចធ្វើបាន' },
    { command: 'unlink', description: 'ផ្តាច់ការភ្ជាប់' },
  ],
  en: [
    { command: 'today', description: "Today's summary" },
    { command: 'spent', description: 'Spending this month' },
    { command: 'water', description: 'Latest water bill' },
    { command: 'tasks', description: 'Tasks at home today' },
    { command: 'address', description: 'Send our address' },
    { command: 'emergency', description: 'Emergency numbers' },
    { command: 'medical', description: 'Medical card of a family member' },
    { command: 'split', description: 'Shared costs: who owes whom' },
    { command: 'pocket', description: 'Pocket money' },
    { command: 'ask', description: 'Ask to spend pocket money (children)' },
    { command: 'buy', description: 'Put things on the shopping list' },
    { command: 'list', description: 'The shopping list' },
    { command: 'medicine', description: 'The medicine plan' },
    { command: 'sick', description: 'Who is sick, temperature and next dose' },
    { command: 'dates', description: 'Birthdays and anniversaries coming up' },
    { command: 'report', description: 'Spending report' },
    { command: 'wifi', description: 'Wi-Fi name and password' },
    { command: 'expense', description: 'Add an expense' },
    { command: 'growth', description: 'Add a growth measurement' },
    { command: 'health', description: 'Add a health record' },
    { command: 'menu', description: 'Show the menu' },
    { command: 'notify', description: 'Notification settings' },
    { command: 'undo', description: 'Remove the last quick entry' },
    { command: 'cancel', description: 'Stop the current question' },
    { command: 'help', description: 'What I can do' },
    { command: 'unlink', description: 'Disconnect this chat' },
  ],
};

/** The menu body for `setMyCommands`; no language means the default (English) list. */
const commandsFor = (lang?: string) => ({ commands: lang === 'km' ? COMMANDS.km : COMMANDS.en, ...(lang ? { language_code: lang } : {}) });

/** POST (admin): points Telegram at this deployment's webhook and registers the command menu. Safe to run again. */
export const setupTelegram = async (_db: Db, req: Req, res: Res) => {
  const user = await requireUser(req);
  if (user.role !== 'Admin') throw new HttpError(403, 'Admins only');
  requireConfigured();
  const origin = relyingParty(req).origins[0];
  if (!origin.startsWith('https://')) throw new HttpError(400, 'Telegram needs an https address. Run this from the deployed app, not localhost.');
  await call('setWebhook', {
    url: `${origin}/api/telegram/webhook`,
    secret_token: webhookSecret(),
    allowed_updates: UPDATES,
    max_connections: 10,
  });
  await Promise.all([
    call('setMyCommands', commandsFor()),
    call('setMyCommands', commandsFor('km')),
    // The button beside the message box opens the Mini App (this address is https, checked above).
    call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'FamilyFlow', web_app: { url: origin } } }),
  ]);
  sendJson(res, 200, { ok: true, bot: await botUsername() });
};
