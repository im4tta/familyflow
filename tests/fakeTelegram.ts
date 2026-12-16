import { sign as signInitData } from '@tma.js/init-data-node';
import { forgetCommandMenuCheck, forgetWebhookCheck, webhookSecret } from '../api/_lib/telegram';
import handler from '../api/index';
import { type Captured, mkReq, mkRes } from './helpers';

/**
 * A fake Telegram for the bot's tests: every Bot API call the bot makes is recorded in `out`, in order, and the helpers play the
 * other side (someone sends a message or taps a button). The bot itself runs for real against the in-memory database.
 */

export interface Out {
  method: string;
  chatId: number;
  text?: string;
  parseMode?: string;
  /** Inline buttons under the message. */
  buttons?: { text: string; callback_data: string }[][];
  /** Keys of the main menu keyboard. */
  menu?: { text: string; web_app?: { url: string }; request_location?: boolean }[][];
  lat?: number;
  lng?: number;
  png?: Uint8Array;
  caption?: string;
  /** A file sent as a document: its name and bytes. */
  fileName?: string;
  doc?: Uint8Array;
}

export const out: Out[] = [];
/** The command menu Telegram holds, per language (`default` when none is given), as `setMyCommands` wrote it. */
export const commandMenu: Record<string, { command: string; description: string }[]> = {};
/** Set to true to make sending a picture fail (to see the bot fall back to text). */
export const fake = { failPhoto: false, failDocument: false, photon: { features: [] } as unknown };

export const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

export const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];

/** Routes the bot's calls to Telegram into `out`. Returns the function that puts everything back. */
export const installFakeTelegram = (): (() => void) => {
  const realFetch = globalThis.fetch;
  process.env.TELEGRAM_BOT_TOKEN = '123:test-token';
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    // The place at a shared location (OpenStreetMap's Photon): what the test set in `fake.photon`.
    if (url.startsWith('https://photon.komoot.io/')) return new Response(JSON.stringify(fake.photon), { status: 200 });
    if (!url.startsWith('https://api.telegram.org/')) throw new Error(`Unexpected fetch ${url}`);
    const method = String(url.split('/').pop());
    const form = init?.body instanceof FormData ? init.body : null;
    const body = form ? {} : init?.body ? JSON.parse(String(init.body)) : {};
    if (method === 'sendDocument' && fake.failDocument) return Response.json({ ok: false, description: 'Bad Request: file is too big' }, { status: 400 });
    if (method === 'sendPhoto' && fake.failPhoto) return Response.json({ ok: false, description: 'Bad Request: wrong file' }, { status: 400 });
    if (method === 'sendMessage')
      out.push({
        method,
        chatId: body.chat_id,
        text: body.text,
        parseMode: body.parse_mode,
        buttons: body.reply_markup?.inline_keyboard,
        menu: body.reply_markup?.keyboard,
      });
    else if (method === 'sendLocation') out.push({ method, chatId: body.chat_id, lat: body.latitude, lng: body.longitude });
    else if (method === 'sendPhoto' && form)
      out.push({
        method,
        chatId: Number(form.get('chat_id')),
        caption: String(form.get('caption')),
        png: new Uint8Array(await (form.get('photo') as Blob).arrayBuffer()),
      });
    else if (method === 'sendDocument' && form) {
      const file = form.get('document') as File;
      out.push({
        method,
        chatId: Number(form.get('chat_id')),
        caption: String(form.get('caption') ?? ''),
        fileName: file.name,
        doc: new Uint8Array(await file.arrayBuffer()),
      });
    } else out.push({ method, chatId: body.chat_id, text: JSON.stringify(body) });
    if (method === 'setMyCommands') commandMenu[body.language_code ?? 'default'] = body.commands;
    const result =
      method === 'getMyCommands'
        ? (commandMenu[body.language_code ?? 'default'] ?? [])
        : method === 'getMe'
          ? { username: 'family_test_bot' }
          : method === 'getWebhookInfo'
            ? { url: 'https://x/api/telegram/webhook', allowed_updates: ['message', 'callback_query'] }
            : true;
    return Response.json({ ok: true, result });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = realFetch;
    delete process.env.TELEGRAM_BOT_TOKEN;
  };
};

/** Before each test: nothing recorded yet, and the bot has not checked its webhook. */
export const resetFakeTelegram = () => {
  out.length = 0;
  for (const key of Object.keys(commandMenu)) delete commandMenu[key];
  forgetCommandMenuCheck();
  fake.failPhoto = false;
  fake.failDocument = false;
  fake.photon = { features: [] };
  forgetWebhookCheck();
};

let updateId = 1;
export const webhook = (body: object) =>
  call({ method: 'POST', url: '/api/telegram/webhook', body, headers: { 'x-telegram-bot-api-secret-token': webhookSecret(), origin: '' } });

/** Someone types `text` to the bot in a private chat. */
export const say = (chatId: number, text: string) =>
  webhook({ update_id: updateId++, message: { message_id: updateId, date: 0, chat: { id: chatId, type: 'private', first_name: 'Tester' }, text } });

/** Someone taps the inline button with this callback data, under message `messageId`. */
export const tap = (data: string, chatId = 111, messageId = 77) =>
  webhook({ update_id: updateId++, callback_query: { id: `cb${updateId}`, data, message: { message_id: messageId, chat: { id: chatId, type: 'private' } } } });

/** The last message the bot sent as text. */
export const last = () => out.filter((o) => o.method === 'sendMessage').at(-1);

/** The callback data of the button labelled `label` (exactly, or by pattern) in the last message that had buttons. */
export const button = (label: string | RegExp) => {
  const found = out
    .filter((o) => o.buttons)
    .at(-1)
    ?.buttons?.flat()
    .find((b) => (typeof label === 'string' ? b.text === label : label.test(b.text)));
  if (!found) throw new Error(`No button ${label}`);
  return found.callback_data;
};

/** The labels of the buttons in the last message that had buttons. */
export const labels = () => (out.filter((o) => o.buttons).at(-1)?.buttons ?? []).flat().map((b) => b.text);

/** Switches an account (and so the bot, for the chat connected to it) to English or Khmer. */
export const setLanguage = (cookie: string, language: 'en' | 'km') =>
  call({
    method: 'PUT',
    url: '/api/settings',
    cookie,
    body: {
      font: 'sans',
      density: 'comfortable',
      accentColor: 'rust',
      glassIntensity: 'high',
      cornerRadius: 'large',
      appStyle: 'glass',
      language,
      monthlyBudget: 0,
      liveBackground: 'none',
    },
  });

/** Connects a Telegram chat to the signed-in account, the way Settings → Telegram does. */
export const connectChat = async (cookie: string, chatId: number) => {
  const link = await call({ method: 'POST', url: '/api/telegram/link', cookie });
  await say(chatId, `/start ${new URL(link.body.url).searchParams.get('start')}`);
};

/**
 * What Telegram hands a Mini App when this Telegram user opens it, signed with the bot's token by an independent implementation
 * (@tma.js/init-data-node), so the server's own check is tested against someone else's idea of the rule.
 */
export const initDataFor = (telegramId: number, opts: { authDate?: Date; token?: string; startParam?: string } = {}): string =>
  signInitData(
    {
      user: { id: telegramId, first_name: 'Tester', language_code: 'km' },
      query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
      chat_type: 'private',
      chat_instance: '8428209589180549439',
      ...(opts.startParam ? { start_param: opts.startParam } : {}),
    },
    opts.token ?? '123:test-token',
    opts.authDate ?? new Date(),
  );
