import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { forgetMissingModels } from '../api/_lib/gemini';
import { runReminders } from '../api/_lib/reminders';
import { forgetWebhookCheck, webhookSecret } from '../api/_lib/telegram';
import handler from '../api/index';
import { addDays, phnomPenhDate, toISODate } from '../shared/dates';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

// --- Claude: each test scripts the responses it wants, in order ---
const claude = vi.hoisted(() => ({ script: [] as any[], requests: [] as any[] }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = {
      messages: {
        create: async (params: any) => {
          claude.requests.push(structuredClone(params));
          const next = claude.script.shift();
          if (!next) throw new Error('No scripted Claude response left');
          return next;
        },
      },
    };
  },
}));
vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const toolUse = (name: string, input: object, id = `tu_${name}`) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id, name, input }],
});
const say = (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

// --- Gemini: scripted generateContent responses (status + body), and the requests the bot made ---
const gemini = {
  script: [] as { status?: number; body: object }[],
  requests: [] as { url: string; key: string | null; body: any }[],
  /** What Google's model list answers (asked only after a "not found"). */
  models: [] as { name: string; supportedGenerationMethods: string[] }[],
  lists: 0,
};
const geminiCall = (name: string, args: object) => ({
  candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }],
});
const geminiSays = (text: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });

// --- Telegram: a fake Bot API that records what the bot sends ---
const sent: { chatId: number; text: string; buttons?: { text: string; callback_data: string }[][]; menu?: any }[] = [];
/** Every other Bot API call (edits, button answers), in order. */
const calls: { method: string; body: any }[] = [];
const files: Record<string, Uint8Array> = {};
/** What Telegram says about the webhook (getWebhookInfo); `allowed_updates` is set when the webhook was registered for particular kinds. */
let webhookInfo: { url: string; allowed_updates?: string[] } = { url: 'https://example.com/api/telegram/webhook' };
const realFetch = globalThis.fetch;

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string; headers?: Record<string, string> }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

const login = async (username: string, password: string) => {
  const r = await call({ method: 'POST', url: '/api/auth/login', body: { username, password } });
  return String(r.headers['set-cookie']).split(';')[0];
};

let updateId = 1;
const message = (chatId: number, fields: object) => ({
  update_id: updateId++,
  message: { message_id: updateId, date: 0, chat: { id: chatId, type: 'private', first_name: 'Tester' }, ...fields },
});
const webhook = (body: object, secret = webhookSecret()) =>
  call({ method: 'POST', url: '/api/telegram/webhook', body, headers: { 'x-telegram-bot-api-secret-token': secret, origin: '' } });
const say2bot = (chatId: number, text: string) => webhook(message(chatId, { text }));
const repliesTo = (chatId: number) => sent.filter((m) => m.chatId === chatId).map((m) => m.text);
/** Taps an inline button under message `messageId`. */
const tap = (data: string, chatId = DAD_CHAT, messageId = 77) =>
  webhook({ update_id: updateId++, callback_query: { id: `cb${updateId}`, data, message: { message_id: messageId, chat: { id: chatId, type: 'private' } } } });
/** The callback data of the button labelled `label` (exactly, or by pattern) in the last message to that chat. */
const button = (label: string | RegExp, chatId = DAD_CHAT) => {
  const last = sent.filter((m) => m.chatId === chatId).at(-1);
  const found = (last?.buttons ?? []).flat().find((b) => (typeof label === 'string' ? b.text === label : label.test(b.text)));
  if (!found) throw new Error(`No button ${label} under "${last?.text}"`);
  return found.callback_data;
};
const lastReply = (chatId = DAD_CHAT) => repliesTo(chatId).at(-1) ?? '';
const todayPP = () => toISODate(phnomPenhDate());

const DAD_CHAT = 111;
const MOM_CHAT = 222;
const STRANGER = 999;

describe('Telegram bot', () => {
  let dad = '';
  let mom = '';

  /** Switches that parent's app (and so the bot) to English, optionally with a family monthly budget. */
  const english = (cookie: string, monthlyBudget = 0) =>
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
        language: 'en',
        monthlyBudget,
        liveBackground: 'none',
      },
    });
  const expense = (cookie: string, id: string, title: string, amount: number, date: string, category = 'Food') =>
    call({ method: 'PUT', url: `/api/data/expenses/${id}`, cookie, body: { id, title, amount, category, date, isSubscription: false } });
  const data = async (cookie = dad) => (await call({ url: '/api/bootstrap', cookie })).body.data;

  const connect = async (cookie: string, chatId: number) => {
    const r = await call({ method: 'POST', url: '/api/telegram/link', cookie });
    expect(r.status).toBe(200);
    const code = new URL(r.body.url).searchParams.get('start');
    await say2bot(chatId, `/start ${code}`);
    return code;
  };

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
    process.env.TELEGRAM_BOT_TOKEN = '123:test-token';
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://generativelanguage.googleapis.com/')) {
        if (init?.method !== 'POST') {
          gemini.lists++;
          return Response.json({ models: gemini.models });
        }
        gemini.requests.push({ url, key: new Headers(init?.headers).get('x-goog-api-key'), body: JSON.parse(String(init?.body)) });
        const next = gemini.script.shift();
        if (!next) throw new Error('No scripted Gemini response left');
        return Response.json(next.body, { status: next.status ?? 200 });
      }
      if (!url.startsWith('https://api.telegram.org/')) throw new Error(`Unexpected fetch ${url}`);
      const file = /\/file\/bot[^/]+\/(.+)$/.exec(url);
      if (file) return new Response(files[file[1]] as BodyInit);
      const method = url.split('/').pop();
      // Files arrive as multipart form data; everything else is JSON.
      const body = init?.body instanceof FormData ? init.body : init?.body ? JSON.parse(String(init.body)) : {};
      const result =
        method === 'getMe'
          ? { username: 'family_test_bot' }
          : method === 'getFile'
            ? { file_path: body.file_id }
            : method === 'getWebhookInfo'
              ? webhookInfo
              : true;
      if (method === 'sendMessage' && JSON.stringify(body.reply_markup ?? '').includes('BOOM'))
        return Response.json({ ok: false, description: 'Bad Request: BUTTON_DATA_INVALID' }, { status: 400 });
      if (method === 'sendMessage')
        sent.push({
          chatId: body.chat_id,
          text: body.text,
          buttons: body.reply_markup?.inline_keyboard,
          menu: body.reply_markup?.keyboard ? body.reply_markup : undefined,
        });
      else calls.push({ method: String(method), body });
      return Response.json({ ok: true, result });
    }) as typeof fetch;
  });

  afterAll(() => {
    globalThis.fetch = realFetch;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
  });

  beforeEach(async () => {
    sent.length = 0;
    calls.length = 0;
    claude.script.length = 0;
    claude.requests.length = 0;
    gemini.script.length = 0;
    gemini.requests.length = 0;
    gemini.models = [];
    gemini.lists = 0;
    forgetMissingModels();
    webhookInfo = { url: 'https://example.com/api/telegram/webhook' };
    forgetWebhookCheck();
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
  });

  it('only accepts updates that carry the webhook secret', async () => {
    expect((await webhook(message(DAD_CHAT, { text: 'hi' }), 'wrong')).status).toBe(401);
    expect((await webhook(message(DAD_CHAT, { text: 'hi' }), '')).status).toBe(401);
    expect(sent).toEqual([]);
  });

  it('tells strangers how to connect and shows them nothing', async () => {
    await say2bot(STRANGER, 'How much did we spend?');
    await say2bot(STRANGER, '/today');
    expect(repliesTo(STRANGER)).toHaveLength(2);
    for (const text of repliesTo(STRANGER)) expect(text).toMatch(/Settings → Telegram/);
    expect(claude.requests).toEqual([]);
  });

  it('connects a chat with a one-time code from Settings', async () => {
    const code = await connect(dad, DAD_CHAT);
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/Connected to FamilyFlow as Dad|ភ្ជាប់ជាមួយ FamilyFlow ក្នុងនាម Dad/);
    const status = await call({ url: '/api/telegram/status', cookie: dad });
    expect(status.body).toMatchObject({ configured: true, bot: 'family_test_bot', chats: [{ chatId: DAD_CHAT }] });

    // The code works once.
    await say2bot(STRANGER, `/start ${code}`);
    expect(repliesTo(STRANGER)[0]).toMatch(/expired|ផុតកំណត់/);
    expect((await call({ url: '/api/telegram/status', cookie: mom })).body.chats).toEqual([]);

    // /unlink disconnects it again.
    await say2bot(DAD_CHAT, '/unlink');
    expect((await call({ url: '/api/telegram/status', cookie: dad })).body.chats).toEqual([]);
  });

  it('handles a retried update only once', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    const update = message(DAD_CHAT, { text: '/help' });
    await webhook(update);
    await webhook(update);
    expect(repliesTo(DAD_CHAT)).toHaveLength(1);
  });

  it('answers /today without the AI', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    await say2bot(DAD_CHAT, '/today');
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/\$0\.00/);
    // A temperature is written down without the AI too.
    await say2bot(DAD_CHAT, 'Vichea has a fever 38.5');
    expect(repliesTo(DAD_CHAT)[1]).toMatch(/^🌡 Vichea 38\.5 °C/);
    // A question still needs the AI, and says how to turn it on.
    await say2bot(DAD_CHAT, 'How much did we spend on school this year?');
    expect(repliesTo(DAD_CHAT)[2]).toMatch(/ANTHROPIC_API_KEY/);
  });

  it('saves plain spending without any AI, and /undo takes it back', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    await say2bot(DAD_CHAT, 'lunch 4.50 at Lucky');
    await say2bot(DAD_CHAT, 'សាំង ៨០០០០');
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/Lunch \$4\.50.*Lucky/);
    expect(repliesTo(DAD_CHAT)[1]).toMatch(/80,000៛ \(\$20\.00\)/);
    const boot = await call({ url: '/api/bootstrap', cookie: mom });
    expect(boot.body.data.expenses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'Lunch', amount: 4.5, category: 'Food', location: 'Lucky', source: 'telegram' }),
        expect.objectContaining({ title: 'សាំង', amount: 20, currency: 'KHR', category: 'Fuel' }),
      ]),
    );
    expect(claude.requests).toEqual([]);
    expect(gemini.requests).toEqual([]);

    await say2bot(DAD_CHAT, '/undo');
    await say2bot(DAD_CHAT, '/undo');
    await say2bot(DAD_CHAT, '/undo');
    expect(repliesTo(DAD_CHAT).slice(2)).toEqual([
      expect.stringMatching(/សាំង \$20\.00/),
      expect.stringMatching(/Lunch \$4\.50/),
      expect.stringMatching(/Nothing to undo|គ្មានអ្វីត្រូវលុប/),
    ]);
    expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toEqual([]);
  });

  it('fixes the category and undoes from the buttons under a quick entry', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    await say2bot(DAD_CHAT, 'milk 12');
    const buttons = sent[0].buttons ?? [];
    expect(buttons[0].map((b) => b.callback_data)).toEqual([expect.stringMatching(/^u:tg-/), expect.stringMatching(/^c:tg-/)]);
    const ref = buttons[0][0].callback_data.slice(2);

    // Category → a grid of categories → pick one.
    await tap(`c:${ref}`);
    const grid = calls.find((c) => c.method === 'editMessageReplyMarkup')?.body.reply_markup.inline_keyboard.flat();
    expect(grid.map((b: any) => b.callback_data)).toContain(`s:${ref}:Food`);
    await tap(`s:${ref}:Food`);
    expect(calls.find((c) => c.method === 'editMessageText')?.body.text).toMatch(/Milk \$12\.00 · (Food|អាហារ)/);
    expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toMatchObject([{ title: 'Milk', category: 'Food' }]);

    // Another chat can't touch it; this chat can undo it.
    await tap(`u:${ref}`, MOM_CHAT);
    expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toHaveLength(1);
    await tap(`u:${ref}`);
    expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toEqual([]);
    expect(calls.filter((c) => c.method === 'answerCallbackQuery')).toHaveLength(4);
  });

  it('records a growth measurement for the child without any AI', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    await say2bot(DAD_CHAT, 'Vichea 88cm 12.4kg');
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/Vichea.*88 cm · 12\.4 kg/);
    const growth = (await call({ url: '/api/bootstrap', cookie: mom })).body.data.growth;
    expect(growth).toMatchObject([{ heightCm: 88, weightKg: 12.4 }]);
    expect(growth[0].ageMonths).toBeGreaterThan(24);
    expect(sent[0].buttons?.[0]).toHaveLength(1); // undo only
    await say2bot(DAD_CHAT, '/undo');
    expect((await call({ url: '/api/bootstrap', cookie: mom })).body.data.growth).toEqual([]);
    expect(claude.requests).toEqual([]);
  });

  it('lists this month by category with /spent', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    await say2bot(DAD_CHAT, 'coffee 2.50');
    await say2bot(DAD_CHAT, 'grab 20k');
    await say2bot(DAD_CHAT, '/spent');
    expect(repliesTo(DAD_CHAT)[2]).toMatch(/(Travel|ធ្វើដំណើរ)[^\n]*\$5\.00[\s\S]*\$2\.50[\s\S]*= \$7\.50/);
  });

  it('records an expense from plain words, in dollars, through Claude', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    claude.script.push(toolUse('add_expense', { title: 'Noodle soup', amount: 18000, currency: 'KHR', category: 'Food' }), say('Saved Noodle soup $4.50'));
    await say2bot(DAD_CHAT, 'noodle soup yesterday 18000 riel');

    expect(repliesTo(DAD_CHAT)).toEqual(['Saved Noodle soup $4.50']);
    const boot = await call({ url: '/api/bootstrap', cookie: mom });
    expect(boot.body.data.expenses).toMatchObject([{ title: 'Noodle soup', amount: 4.5, currency: 'KHR', category: 'Food', source: 'telegram' }]);

    const [first, second] = claude.requests;
    expect(first).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(first.tools.map((t: any) => t.name)).toContain('add_expense');
    expect(JSON.stringify(first.messages[0].content)).toContain('noodle soup yesterday 18000 riel');
    // The tool result goes back with the same id.
    expect(second.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_add_expense' });
  });

  it('never adds the same forwarded bank payment twice', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    await connect(dad, DAD_CHAT);
    const payment = { title: 'Brown Coffee', amount: 3.25, currency: 'USD', category: 'Food', bank_ref: '100FT123' };
    claude.script.push(toolUse('add_expense', payment), say('ok'), toolUse('add_expense', payment), say('already there'));
    await webhook(
      message(DAD_CHAT, { text: '$3.25 paid to BROWN COFFEE. Trx. ID: 100FT123', forward_origin: { type: 'user', sender_user: { first_name: 'ABA' } } }),
    );
    await webhook(
      message(DAD_CHAT, { text: '$3.25 paid to BROWN COFFEE. Trx. ID: 100FT123', forward_origin: { type: 'user', sender_user: { first_name: 'ABA' } } }),
    );

    expect(JSON.stringify(claude.requests[0].messages[0].content)).toContain('Forwarded message from ABA');
    expect(JSON.parse(claude.requests[3].messages.at(-1).content[0].content)).toMatchObject({ alreadyRecorded: true });
    const boot = await call({ url: '/api/bootstrap', cookie: dad });
    expect(boot.body.data.expenses).toHaveLength(1);
  });

  it('reports bad tool input back to Claude instead of saving it, and cannot delete a record that is not there', async () => {
    process.env.ANTHROPIC_API_KEY = 'test';
    await connect(dad, DAD_CHAT);
    claude.script.push(
      toolUse('add_expense', { title: 'Mystery', amount: -5, currency: 'USD', category: 'Food' }),
      toolUse('delete_record', { kind: 'expense', id: 'x' }),
      say('Which one?'),
    );
    await say2bot(DAD_CHAT, 'delete the mystery one');
    expect(claude.requests[1].messages.at(-1).content[0]).toMatchObject({ is_error: true });
    expect(JSON.parse(claude.requests[2].messages.at(-1).content[0].content)).toMatchObject({ error: expect.stringMatching(/No expense with id x/) });
    expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toEqual([]);
    expect(sent.at(-1)?.buttons).toBeUndefined();
  });

  describe('deleting from the chat needs a tap, not the AI’s say-so', () => {
    const askToDelete = async (input: object = { kind: 'expense', id: 'e1' }) => {
      process.env.ANTHROPIC_API_KEY = 'test';
      await english(dad);
      await connect(dad, DAD_CHAT);
      await expense(dad, 'e1', 'Lunch', 4.5, '2026-10-01');
      claude.script.push(toolUse('delete_record', input), say('Delete the Lunch from 1 October?'));
      sent.length = 0;
      await say2bot(DAD_CHAT, 'delete the lunch');
    };
    const expenseCount = async () => (await data()).expenses.length;

    it('only asks: the record stays and the reply carries Delete and Keep buttons', async () => {
      await askToDelete();
      expect(await expenseCount()).toBe(1);
      expect(lastReply()).toContain('Delete the Lunch');
      expect(button(/^🗑️ Delete Lunch/)).toMatch(/^dx:/);
      expect(button('✖ Keep it')).toMatch(/^dn:/);
      expect(JSON.parse(claude.requests.at(-1)!.messages.at(-1).content[0].content)).toMatchObject({ awaitingConfirmation: true });
    });

    it('deletes when Delete is tapped, once', async () => {
      await askToDelete();
      const yes = button(/^🗑️ Delete/);
      await tap(yes);
      expect(await expenseCount()).toBe(0);
      expect(lastReply()).toMatch(/Deleted: Lunch/);
      sent.length = 0;
      await tap(yes);
      expect(lastReply()).toMatch(/expired/);
    });

    it('does nothing when Keep is tapped, and the Delete button is dead afterwards', async () => {
      await askToDelete();
      const yes = button(/^🗑️ Delete/);
      await tap(button('✖ Keep it'));
      expect(lastReply()).toMatch(/Kept/);
      await tap(yes);
      expect(await expenseCount()).toBe(1);
    });

    it('ignores a model that claims the person already confirmed', async () => {
      await askToDelete({ kind: 'expense', id: 'e1', confirmed: true });
      expect(await expenseCount()).toBe(1);
      expect(button(/^🗑️ Delete/)).toMatch(/^dx:/);
    });

    it('cannot be run from another chat, even one linked to another parent', async () => {
      await askToDelete();
      const yes = button(/^🗑️ Delete/);
      await english(mom);
      await connect(mom, MOM_CHAT);
      sent.length = 0;
      await tap(yes, MOM_CHAT);
      expect(await expenseCount()).toBe(1);
      expect(lastReply(MOM_CHAT)).toMatch(/expired/);
    });

    it('expires after a few minutes', async () => {
      await askToDelete();
      const yes = button(/^🗑️ Delete/);
      await getDb().query(`UPDATE telegram_pending SET expires_at = now() - interval '1 minute'`);
      await tap(yes);
      expect(await expenseCount()).toBe(1);
      expect(lastReply()).toMatch(/expired/);
    });

    it('is refused for a record that is not there', async () => {
      await askToDelete({ kind: 'expense', id: 'nope' });
      expect(JSON.parse(claude.requests.at(-1)!.messages.at(-1).content[0].content)).toMatchObject({ error: expect.stringMatching(/No expense/) });
      expect(await expenseCount()).toBe(1);
      expect(await getDb().query(`SELECT 1 FROM telegram_pending`)).toHaveLength(0);
    });
  });

  describe('what the AI is allowed to see about the family', () => {
    const setting = (cookie: string, aiSharePersonal?: boolean) =>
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
          language: 'en',
          monthlyBudget: 0,
          liveBackground: 'none',
          ...(aiSharePersonal === undefined ? {} : { aiSharePersonal }),
        },
      });
    /** Asks the bot something, with the model looking up the family members; returns what the model was sent and what the tool answered. */
    const ask = async () => {
      process.env.ANTHROPIC_API_KEY = 'test';
      await connect(dad, DAD_CHAT);
      claude.script.push(toolUse('find_records', { kind: 'member' }), say('Done'));
      await say2bot(DAD_CHAT, 'who is in the family?');
      const context = JSON.stringify(claude.requests.at(-2)!.messages[0].content);
      const members = JSON.parse(claude.requests.at(-1)!.messages.at(-1).content[0].content);
      return { context, members };
    };

    it('keeps birthdays, blood types and allergies from the AI unless an admin allows it', async () => {
      await call({
        method: 'PUT',
        url: '/api/data/caregivers/c3',
        cookie: dad,
        body: {
          id: 'c3',
          name: 'Vichea (Son)',
          role: 'Child',
          phone: '',
          email: '',
          accessLevel: 'ViewOnly',
          lastActive: '',
          dateOfBirth: '2023-05-14',
          bloodType: 'O+',
          allergies: 'Peanuts',
        },
      });
      const { context, members } = await ask();
      expect(context).not.toContain('2023-05-14');
      expect(context).toMatch(/Vichea \(Son\) \(Child, age \d/);
      const vichea = members.find((m: any) => m.name.startsWith('Vichea'));
      expect(vichea).toMatchObject({ role: 'Child', age: expect.stringMatching(/^age \d/) });
      expect(JSON.stringify(members)).not.toMatch(/2023-05-14|O\+|Peanuts/);
    });

    it('shares them once an admin switches it on', async () => {
      await call({
        method: 'PUT',
        url: '/api/data/caregivers/c3',
        cookie: dad,
        body: {
          id: 'c3',
          name: 'Vichea (Son)',
          role: 'Child',
          phone: '',
          email: '',
          accessLevel: 'ViewOnly',
          lastActive: '',
          dateOfBirth: '2023-05-14',
          bloodType: 'O+',
          allergies: 'Peanuts',
        },
      });
      expect((await setting(dad, true)).status).toBe(200);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.settings.aiSharePersonal).toBe(true);
      const { context, members } = await ask();
      expect(context).toContain('born 2023-05-14');
      expect(members.find((m: any) => m.name.startsWith('Vichea'))).toMatchObject({ dateOfBirth: '2023-05-14', bloodType: 'O+', allergies: 'Peanuts' });
    });

    it('cannot be switched on by someone who is not an admin, and ordinary saves do not change it', async () => {
      expect((await setting(mom, true)).status).toBe(200);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.settings.aiSharePersonal).toBe(false);
      await setting(dad, true);
      await setting(mom); // an older app that does not know the setting saves the rest
      await english(dad);
      expect((await call({ url: '/api/bootstrap', cookie: mom })).body.settings.aiSharePersonal).toBe(true);
      await setting(mom, false); // and a non-admin cannot switch it off either
      expect((await call({ url: '/api/bootstrap', cookie: mom })).body.settings.aiSharePersonal).toBe(true);
    });
  });

  it('sends family alerts to the other parent’s chat, not to the person who made the change', async () => {
    await connect(dad, DAD_CHAT);
    await connect(mom, MOM_CHAT);
    sent.length = 0;
    const r = await call({
      method: 'PUT',
      url: '/api/data/health/h1',
      cookie: mom,
      body: { id: 'h1', type: 'Visit', title: 'Check-up', date: '2026-10-09', status: 'Scheduled' },
    });
    expect(r.status).toBe(200);
    expect(repliesTo(DAD_CHAT)).toEqual([expect.stringMatching(/🔔[\s\S]*Mom[\s\S]*Check-up/)]);
    expect(repliesTo(MOM_CHAT)).toEqual([]);
  });

  it('imports a statement file sent to the bot, skipping transfers to family', async () => {
    await connect(dad, DAD_CHAT);
    sent.length = 0;
    files['stmt.csv'] = new TextEncoder().encode(
      'Date,Description,Debit,Credit,Balance\n2026-05-01,"Lucky Supermarket, BKK1",12.50,,100.00\n2026-05-02,Salary,,900,1000\n2026-05-03,Transfer to Mom,50,,950\n',
    );
    await webhook(message(DAD_CHAT, { document: { file_id: 'stmt.csv', file_name: 'May.csv', mime_type: 'text/csv', file_size: 200 } }));
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/added 1 expense|បានបន្ថែមចំណាយ 1/);
    const boot = await call({ url: '/api/bootstrap', cookie: dad });
    expect(boot.body.data.expenses).toMatchObject([{ title: 'Lucky Supermarket, BKK1', amount: 12.5, category: 'Food', source: 'statement' }]);

    // Sending it again adds nothing.
    await webhook(message(DAD_CHAT, { document: { file_id: 'stmt.csv', file_name: 'May.csv', mime_type: 'text/csv', file_size: 200 } }));
    expect(repliesTo(DAD_CHAT)[1]).toMatch(/already in FamilyFlow|មាននៅក្នុង FamilyFlow រួចហើយ/);
  });

  it('does not add a statement line someone already entered by hand, and links it instead', async () => {
    await connect(dad, DAD_CHAT);
    const coffee = { id: 'c1', title: 'Coffee', amount: 4.5, category: 'Food', date: '2026-05-05', isSubscription: false };
    await call({ method: 'PUT', url: '/api/data/expenses/c1', cookie: mom, body: coffee });
    sent.length = 0;
    files['stmt.csv'] = new TextEncoder().encode(
      'Date,Description,Debit,Credit,Balance\n2026-05-06,PURCHASE AT DAK DAM COFFEE REF# 100FT55,4.50,,95.50\n2026-05-06,PURCHASE AT KOI REF# 100FT56,3.00,,92.50\n',
    );
    await webhook(message(DAD_CHAT, { document: { file_id: 'stmt.csv', file_name: 'May.csv', mime_type: 'text/csv', file_size: 200 } }));
    expect(repliesTo(DAD_CHAT)[0]).toMatch(/added 1 expense|បានបន្ថែមចំណាយ 1/);
    const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
    expect(expenses).toHaveLength(2);
    expect(expenses.find((e: any) => e.id === 'c1')).toMatchObject({ title: 'Coffee', ref: '100FT55' });
  });

  it('repairs a webhook set up by an early version that never received button taps, and tells the chat', async () => {
    await connect(dad, DAD_CHAT);
    // An old webhook: the right address, but registered for messages only.
    webhookInfo = { url: 'https://example.com/api/telegram/webhook', allowed_updates: ['message'] };
    forgetWebhookCheck();
    sent.length = 0;
    calls.length = 0;
    await say2bot(DAD_CHAT, '/today');
    const set = calls.filter((c) => c.method === 'setWebhook');
    expect(set).toHaveLength(1);
    expect(set[0].body).toMatchObject({
      url: 'https://example.com/api/telegram/webhook',
      allowed_updates: ['message', 'callback_query'],
      secret_token: webhookSecret(),
    });
    expect(repliesTo(DAD_CHAT).some((r) => /Fixed|បានជួសជុល/.test(r))).toBe(true);
    expect(repliesTo(DAD_CHAT).some((r) => /Today|ថ្ងៃនេះ/.test(r))).toBe(true);

    // Only once an hour per server instance: the next message does not ask Telegram again.
    calls.length = 0;
    await say2bot(DAD_CHAT, '/today');
    expect(calls.filter((c) => c.method === 'setWebhook')).toHaveLength(0);
  });

  it('leaves a healthy webhook alone, and does not tell strangers anything', async () => {
    await connect(dad, DAD_CHAT);
    for (const info of [
      { url: 'https://example.com/api/telegram/webhook' },
      { url: 'https://example.com/api/telegram/webhook', allowed_updates: ['callback_query', 'message'] },
    ]) {
      webhookInfo = info;
      forgetWebhookCheck();
      calls.length = 0;
      await say2bot(DAD_CHAT, '/today');
      expect(calls.filter((c) => c.method === 'setWebhook')).toHaveLength(0);
    }
    // A stranger's message still repairs the webhook (it is the bot's own setting) but they are told nothing.
    webhookInfo = { url: 'https://example.com/api/telegram/webhook', allowed_updates: ['message'] };
    forgetWebhookCheck();
    sent.length = 0;
    calls.length = 0;
    await say2bot(999, 'hello');
    expect(calls.filter((c) => c.method === 'setWebhook')).toHaveLength(1);
    expect(repliesTo(999).some((r) => /Fixed|បានជួសជុល/.test(r))).toBe(false);
  });

  it('repairs it when an admin opens Settings, and a plain member opening Settings changes nothing', async () => {
    webhookInfo = { url: 'https://example.com/api/telegram/webhook', allowed_updates: ['message'] };
    forgetWebhookCheck();
    calls.length = 0;
    await call({ url: '/api/telegram/status', cookie: mom });
    expect(calls.filter((c) => c.method === 'setWebhook')).toHaveLength(0);
    await call({ url: '/api/telegram/status', cookie: dad });
    expect(calls.filter((c) => c.method === 'setWebhook')).toHaveLength(1);
  });

  it('lets only admins point Telegram at the webhook', async () => {
    expect((await call({ method: 'POST', url: '/api/telegram/setup', cookie: mom })).status).toBe(403);
    // localhost is not https, so the admin gets a clear message instead of a broken webhook.
    const r = await call({ method: 'POST', url: '/api/telegram/setup', cookie: dad });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/https/);
  });

  describe('menu, guided entry, reports and notification settings', () => {
    beforeEach(async () => {
      await english(dad);
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      calls.length = 0;
    });

    it('shows the main menu keyboard on /menu, and its keys work in either language', async () => {
      await say2bot(DAD_CHAT, '/menu');
      expect(sent[0].menu).toMatchObject({ resize_keyboard: true, is_persistent: true });
      expect(sent[0].menu.keyboard.map((row: any[]) => row.map((k) => k.text))).toEqual([
        ['📍 Address', '📋 Tasks'],
        ['➕ Expense', '📍 Place'],
        ['🤒 Sick', '💊 Medicine'],
        ['🩺 Health', '📏 Growth'],
        ['📅 Today', '📊 Report'],
        ['🆘 Emergency', '🔔 Notifications'],
      ]);
      await say2bot(DAD_CHAT, '📅 ថ្ងៃនេះ');
      expect(lastReply()).toMatch(/^📅 Today \d{4}-/);
      await say2bot(DAD_CHAT, '/help');
      expect(sent.at(-1)?.menu).toBeDefined();
    });

    it('adds an expense step by step from button taps and typed answers', async () => {
      await expense(mom, 'old', 'Brown Coffee', 3, '2026-09-01');
      sent.length = 0;
      await say2bot(DAD_CHAT, '➕ Expense');
      expect(lastReply()).toMatch(/Which category/);
      expect(sent[0].buttons?.at(-1)).toEqual([{ text: '✖ Cancel', callback_data: 'x' }]);
      for (const b of (sent[0].buttons ?? []).flat()) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
      const food = button('Food');
      await tap(food);
      // The answered question loses its buttons, and a second tap on it changes nothing.
      expect(calls.find((c) => c.method === 'editMessageReplyMarkup')?.body.reply_markup.inline_keyboard).toEqual([]);
      expect(lastReply()).toMatch(/Food: send the amount/);
      await tap(food);
      expect(calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)?.body.text).toBe('That question was already answered.');
      expect(lastReply()).toMatch(/Food: send the amount/);

      await say2bot(DAD_CHAT, 'lots');
      expect(lastReply()).toMatch(/could not read that amount/);
      await say2bot(DAD_CHAT, '៥០k');
      expect(lastReply()).toMatch(/What was it for/);
      expect((sent.at(-1)?.buttons ?? []).flat().map((b) => b.text)).toEqual(['Brown Coffee', 'Skip', '✖ Cancel']);
      await say2bot(DAD_CHAT, 'Noodles');
      expect(lastReply()).toMatch(/When\?/);
      await tap(button('Yesterday'));
      const yesterday = addDays(todayPP(), -1);
      expect(lastReply()).toBe(`✅ Saved: Noodles 50,000៛ ($12.50) · Food · ${yesterday}`);
      expect(sent.at(-1)?.buttons?.[0].map((b) => b.callback_data)).toEqual([expect.stringMatching(/^u:tg-/), expect.stringMatching(/^c:tg-/)]);
      expect((await data()).expenses).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: 'Noodles', amount: 12.5, currency: 'KHR', category: 'Food', date: yesterday, source: 'telegram' }),
        ]),
      );

      // Gas asks for the litres and keeps the price per litre.
      await say2bot(DAD_CHAT, '➕ Expense');
      await tap(button(/Gas/));
      await say2bot(DAD_CHAT, '$40');
      await tap(button('Skip'));
      await tap(button('Today'));
      expect(lastReply()).toMatch(/How many litres/);
      await say2bot(DAD_CHAT, '32 L');
      expect(lastReply()).toMatch(/Saved: Gas \$40\.00/);
      expect((await data()).expenses.find((e: any) => e.category === 'Gas')).toMatchObject({ amount: 40, liters: 32, pricePerLiter: 1.25 });

      // Undo works on it like on a quick entry.
      await say2bot(DAD_CHAT, '/undo');
      expect(lastReply()).toMatch(/Removed: Gas/);
    });

    it('answers every tap at once, before the work, so the button never keeps spinning', async () => {
      await say2bot(DAD_CHAT, '➕ Expense');
      calls.length = 0;
      await tap(button('Food'));
      const methods = calls.map((c) => c.method);
      expect(methods.indexOf('answerCallbackQuery')).toBe(0);
      expect(methods).toContain('editMessageReplyMarkup');
      expect(calls.filter((c) => c.method === 'answerCallbackQuery')).toHaveLength(1);

      // The same for a quick entry's second level (🏷️ Category, then a category).
      await say2bot(DAD_CHAT, '/cancel');
      await say2bot(DAD_CHAT, 'coffee 2.50');
      calls.length = 0;
      await tap(button(/Category/));
      expect(calls.map((c) => c.method)[0]).toBe('answerCallbackQuery');
      const grid = calls.find((c) => c.method === 'editMessageReplyMarkup')?.body.reply_markup.inline_keyboard.flat();
      await tap(grid.find((b: any) => /:Food$/.test(b.callback_data)).callback_data);
      expect(calls.filter((c) => c.method === 'answerCallbackQuery')).toHaveLength(2);
      expect(calls.at(-1)?.method).toBe('editMessageText');
    });

    it('still asks the question, with the choices written out, when Telegram refuses its buttons', async () => {
      await expense(mom, 'boom', 'BOOM', 3, '2026-09-01');
      sent.length = 0;
      await say2bot(DAD_CHAT, '➕ Expense');
      await tap(button('Food'));
      await say2bot(DAD_CHAT, '5');
      // The title question's buttons include the saved title "BOOM", which the fake Telegram refuses.
      expect(lastReply()).toMatch(/What was it for/);
      expect(lastReply()).toContain('• BOOM');
      expect(lastReply()).toMatch(/Type your answer/);
      expect(sent.at(-1)?.buttons).toBeUndefined();
      // Typing an answer carries on as usual.
      await say2bot(DAD_CHAT, 'Noodles');
      expect(lastReply()).toMatch(/When\?/);
    });

    it('tells the chat what went wrong when saving fails after a tap, instead of staying silent', async () => {
      await say2bot(DAD_CHAT, '➕ Expense');
      await tap(button('Food'));
      await say2bot(DAD_CHAT, '5');
      await say2bot(DAD_CHAT, 'Noodles');
      const real = getDb();
      setDb({
        ...real,
        query: async (text: string, params?: unknown[]) =>
          /INSERT INTO expenses/.test(text) ? Promise.reject(new Error('disk on fire')) : real.query(text, params),
      });
      calls.length = 0;
      try {
        await tap(button('Today'));
      } finally {
        setDb(real);
      }
      expect(calls.filter((c) => c.method === 'answerCallbackQuery')).toHaveLength(1);
      expect(lastReply()).toMatch(/something went wrong/);
      expect(lastReply()).toContain('disk on fire');
    });

    it('cancels a guided entry from the button, /cancel or a menu key, and ignores stale taps', async () => {
      await say2bot(DAD_CHAT, '➕ Expense');
      const food = button('Food');
      await tap('x');
      expect(lastReply()).toBe('Cancelled. Nothing was saved.');
      await tap(food);
      expect(calls.filter((c) => c.method === 'answerCallbackQuery').at(-1)?.body.text).toMatch(/expired/);
      await say2bot(DAD_CHAT, '12.50');
      expect(lastReply()).not.toMatch(/What was it for/);

      await say2bot(DAD_CHAT, '➕ Expense');
      await tap(button('Food'));
      await say2bot(DAD_CHAT, '/cancel');
      expect(lastReply()).toBe('Cancelled. Nothing was saved.');
      await say2bot(DAD_CHAT, '/cancel');
      expect(lastReply()).toBe('There is nothing to cancel.');

      // A menu key in the middle starts the other thing instead.
      await say2bot(DAD_CHAT, '➕ Expense');
      await say2bot(DAD_CHAT, '📊 Report');
      expect(lastReply()).toMatch(/Which period/);
      expect((await data()).expenses).toEqual([]);
    });

    it('asks before saving a quick entry or a guided expense that looks already saved', async () => {
      await say2bot(DAD_CHAT, 'coffee 2.50');
      await say2bot(DAD_CHAT, 'coffee 2.50');
      expect(lastReply()).toMatch(/looks like something already saved:\n• Coffee \$2\.50 · Food/);
      expect(sent.at(-1)?.buttons).toEqual([
        [
          { text: '✅ Save anyway', callback_data: expect.stringMatching(/^f:confirm\.\w+:yes$/) },
          { text: '✖ Cancel', callback_data: 'x' },
        ],
      ]);
      expect((await data()).expenses).toHaveLength(1);
      await tap(button('✅ Save anyway'));
      expect(lastReply()).toMatch(/Saved: Coffee \$2\.50/);
      expect((await data()).expenses).toHaveLength(2);

      await say2bot(DAD_CHAT, '➕ Expense');
      await tap(button('Food'));
      await say2bot(DAD_CHAT, '2.5');
      await tap(button('Coffee'));
      await tap(button('Today'));
      expect(lastReply()).toMatch(/already saved/);
      await tap('x');
      expect((await data()).expenses).toHaveLength(2);
    });

    it('records growth step by step, and double-checks odd or same-day measurements', async () => {
      await say2bot(DAD_CHAT, '📏 Growth');
      // Vichea is the only child, so there is no child question.
      expect(lastReply()).toBe('📏 Vichea: height in cm?');
      await say2bot(DAD_CHAT, '88');
      await say2bot(DAD_CHAT, '12,4 kg');
      expect(lastReply()).toMatch(/Head circumference/);
      await tap(button('Skip'));
      expect(lastReply()).toMatch(/Saved for Vichea: 88 cm · 12\.4 kg/);
      expect((await data()).growth).toMatchObject([{ heightCm: 88, weightKg: 12.4, headCircumferenceCm: 0, date: todayPP() }]);

      await say2bot(DAD_CHAT, '📏 Growth');
      await say2bot(DAD_CHAT, '80');
      await say2bot(DAD_CHAT, '12.5');
      await say2bot(DAD_CHAT, '47');
      expect(lastReply()).toMatch(/quite different from the last measurement \(88 cm · 12\.4 kg/);
      await tap(button('✅ Save anyway'));
      expect(lastReply()).toMatch(/already saved:\n• .* 88 cm · 12\.4 kg/);
      await tap(button('✅ Save anyway'));
      expect(lastReply()).toMatch(/Saved for Vichea: 80 cm · 12\.5 kg · head 47 cm/);
      expect((await data()).growth).toHaveLength(2);
    });

    it('records health step by step, with the due vaccines as buttons and the status worked out', async () => {
      await say2bot(DAD_CHAT, '🩺 Health');
      expect((sent.at(-1)?.buttons ?? []).flat().map((b) => b.text)).toEqual([
        '🩺 Visit',
        '💉 Vaccine',
        '💊 Medication',
        '🤒 Illness',
        '✂️ Grooming',
        '✖ Cancel',
      ]);
      await tap(button('💉 Vaccine'));
      // Vaccines are for the child (the only one, so no question); the overdue ones are offered by name, not schedule code.
      expect(lastReply()).toMatch(/Which vaccine/);
      await tap(button('⚠️ BCG (Tuberculosis)'));
      await tap(button('Today'));
      expect(lastReply()).toBe(`🩺 Saved: 💉 Vaccine · BCG (Tuberculosis) · Vichea · ${todayPP()} · done`);
      // The record keeps the code, which is how the app ticks the shot off the schedule.
      expect((await data()).health).toMatchObject([{ type: 'Vaccine', title: 'BCG', status: 'Completed', memberId: 'c3', date: todayPP() }]);

      const visit = async () => {
        await say2bot(DAD_CHAT, '🩺 Health');
        await tap(button('🩺 Visit'));
        expect(lastReply()).toBe('For whom?');
        await tap(button('Vichea'));
        await say2bot(DAD_CHAT, 'Check-up');
        await tap(button('Tomorrow'));
      };
      await visit();
      expect(lastReply()).toMatch(/Saved: 🩺 Visit · Check-up · Vichea · .* · scheduled/);
      expect((await data()).health.find((h: any) => h.type === 'Visit')).toMatchObject({ status: 'Scheduled', date: addDays(todayPP(), 1) });
      await visit();
      expect(lastReply()).toMatch(/already saved:\n• 🩺 Visit · Check-up/);
      await tap('x');
      expect((await data()).health).toHaveLength(2);
    });

    it('sends a spending report with /report, other periods and a CSV', async () => {
      const today = todayPP();
      const d = phnomPenhDate();
      const lastMonth = toISODate(new Date(d.getFullYear(), d.getMonth() - 1, 1));
      await english(dad, 400);
      await expense(dad, 'e1', 'Lunch', 10, today);
      await expense(dad, 'e2', 'lunch', 5, today);
      await expense(dad, 'e3', 'Internet, home', 25, today, 'Bills');
      await expense(dad, 'e4', 'Rent', 20, lastMonth, 'Bills');
      sent.length = 0;

      await say2bot(DAD_CHAT, '/report');
      expect((sent[0].buttons ?? []).flat().map((b) => b.callback_data)).toEqual(['r:week', 'r:month', 'r:lastMonth', 'r:year']);
      await tap('r:month', DAD_CHAT, 42);
      const edit = calls.find((c) => c.method === 'editMessageText');
      expect(edit?.body.message_id).toBe(42);
      const text: string = edit?.body.text;
      expect(text).toContain(`📊 This month · ${today.slice(0, 8)}01 – ${today}`);
      expect(text).toContain('Total: $40.00 · 3 entries');
      expect(text).toMatch(/Daily average: \$\d+\.\d\d/);
      expect(text).toContain('vs the period before: ▲ +100% ($20.00)');
      expect(text).toContain('Budget used: 10% of $400.00');
      expect(text).toContain('Bills ▓▓▓▓▓▓░░░░ 63% · $25.00');
      expect(text).toContain('Food ▓▓▓▓░░░░░░ 38% · $15.00');
      expect(text).toContain('1. Internet, home · $25.00\n2. Lunch · $15.00 (2×)');
      expect(text).toContain(`Biggest: Internet, home $25.00 · Bills · ${today}`);
      expect(edit?.body.reply_markup.inline_keyboard.flat().map((b: any) => b.callback_data)).toEqual(['r:week', 'r:lastMonth', 'r:year', 'r:csv:month']);

      await tap('r:csv:month');
      const doc = calls.find((c) => c.method === 'sendDocument');
      expect(doc?.body.get('chat_id')).toBe(String(DAD_CHAT));
      const file = doc?.body.get('document') as File;
      expect(file.name).toBe(`familyflow-${today.slice(0, 8)}01-${today}.csv`);
      const csv = (await file.text()).replace(/^﻿/, '');
      expect(csv.split('\n').slice(0, 4)).toEqual([
        'date,title,category,amount_usd,currency,source',
        `${today},Lunch,Food,10.00,USD,app`,
        `${today},lunch,Food,5.00,USD,app`,
        `${today},"Internet, home",Bills,25.00,USD,app`,
      ]);
      expect(doc?.body.get('caption')).toMatch(/This month/);
    });

    it('toggles notification settings in place and keeps them', async () => {
      await say2bot(DAD_CHAT, '🔔 Notifications');
      expect((sent[0].buttons ?? []).map((row) => row[0].text)).toEqual([
        '✅ Morning digest (08:00)',
        '✅ Reminders and family activity',
        '✅ Medicine reminders',
        '✅ Budget warnings',
        '✅ Monday spending summary',
        '✅ Monthly report (on the 1st)',
        // Only an admin is offered the data backup (Dad is one).
        '✅ Monthly data backup file (admins)',
      ]);
      await tap('n:digest', DAD_CHAT, 55);
      const edit = calls.find((c) => c.method === 'editMessageReplyMarkup');
      expect(edit?.body.message_id).toBe(55);
      expect(edit?.body.reply_markup.inline_keyboard[0][0].text).toBe('⬜ Morning digest (08:00)');
      await say2bot(DAD_CHAT, '/notify');
      expect(sent.at(-1)?.buttons?.[0][0].text).toBe('⬜ Morning digest (08:00)');
      await tap('n:digest');
      expect(calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)?.body.reply_markup.inline_keyboard[0][0].text).toBe('✅ Morning digest (08:00)');
    });

    it('sends the morning digest once a day, only to chats that keep it on', async () => {
      await connect(mom, MOM_CHAT);
      await tap('n:digest', MOM_CHAT);
      await expense(dad, 'y1', 'Dinner', 12, '2026-10-06');
      sent.length = 0;
      const morning = new Date('2026-10-07T01:00:00Z');
      const first = await runReminders(getDb(), morning);
      await runReminders(getDb(), morning);
      const digests = sent.filter((m) => /Good morning|អរុណសួស្តី/.test(m.text));
      expect(digests.map((m) => m.chatId)).toEqual([DAD_CHAT]);
      expect(first.telegram).toBe(1);
      // Vichea's overdue vaccines are something to say; then the spending numbers.
      expect(digests[0].text).toMatch(/☀️ Good morning! 2026-10-07\n[\s\S]*💉 Vichea: BCG[\s\S]*Spent yesterday: \$12\.00\n📆 This month: \$12\.00/);
    });

    it('/dates lists what is coming up, birthdays and anniversaries together', async () => {
      await connect(dad, DAD_CHAT);
      await english(dad);
      sent.length = 0;
      await say2bot(DAD_CHAT, '/dates');
      expect(lastReply()).toMatch(/Vichea|No birthdays or anniversaries/); // Vichea's own birthday may or may not fall within two months
      const soon = addDays(todayPP(), 3);
      const wedding = { id: 'wed', kind: 'wedding', title: 'Wedding anniversary', date: `2016${soon.slice(4)}`, yearly: true, remindDays: [7, 0] };
      await call({ method: 'PUT', url: '/api/dates/wed', cookie: dad, body: wedding });
      sent.length = 0;
      await say2bot(DAD_CHAT, '/dates');
      const years = Number(soon.slice(0, 4)) - 2016;
      expect(lastReply()).toContain(`💞 Wedding anniversary (${years}) · in 3 days · ${soon}`);
      expect(claude.requests).toEqual([]);
    });

    it('puts today’s anniversary at the top of the morning digest, in each person’s language', async () => {
      await connect(dad, DAD_CHAT);
      await english(dad);
      await call({
        method: 'PUT',
        url: '/api/dates/wed',
        cookie: dad,
        body: { id: 'wed', kind: 'wedding', title: 'Wedding anniversary', date: '2016-10-07', yearly: true, remindDays: [] },
      });
      sent.length = 0;
      await runReminders(getDb(), new Date('2026-10-07T01:00:00Z'));
      const digest = sent.find((m) => /Good morning/.test(m.text));
      expect(digest?.text).toMatch(/☀️ Good morning! 2026-10-07\n💞 Today: Wedding anniversary \(10 years\) 💞/);
    });

    it('/water shows the latest water bill, what a m³ cost against the one before, and whether it is paid', async () => {
      const bill = (id: string, date: string, riel: number, prev: number, curr: number, extra: object = {}) =>
        call({
          method: 'PUT',
          url: `/api/data/expenses/${id}`,
          cookie: dad,
          body: {
            id,
            title: 'PPWSA Water Bill',
            amount: riel / 4000,
            category: 'Water',
            date,
            isSubscription: false,
            currency: 'KHR',
            riel,
            previousReading: prev,
            currentReading: curr,
            ...extra,
          },
        });
      await say2bot(DAD_CHAT, '/water');
      expect(lastReply()).toMatch(/No water bills yet/);

      await bill('w0', '2026-08-08', 30000, 398, 438);
      await bill('w1', '2026-10-08', 35800, 438, 482, {
        bill: { tiers: [{ m3: 44, rate: 800 }], dueDate: '2026-10-23', paid: false },
      });
      await say2bot(DAD_CHAT, '/water');
      const text = lastReply();
      expect(text).toContain('💧 Water · 2026-10-08\n35,800៛ · 44 m³ · 814៛/m³ (▲ 9% vs the bill before)');
      expect(text).toMatch(/Unpaid/);
      expect(text).toContain('Average of the last 2 bills: 32,900៛');

      await bill('w1', '2026-10-08', 35800, 438, 482, { bill: { tiers: [{ m3: 44, rate: 800 }], dueDate: '2026-10-23', paid: true } });
      await say2bot(DAD_CHAT, '/water');
      expect(lastReply()).toContain('✅ Paid');
      expect(lastReply()).not.toMatch(/Unpaid/);
    });

    it('lists an unpaid water bill in /today and the morning digest once it is due within a week', async () => {
      await call({
        method: 'PUT',
        url: '/api/data/expenses/w1',
        cookie: dad,
        body: {
          id: 'w1',
          title: 'PPWSA Water Bill',
          amount: 8.95,
          category: 'Water',
          date: '2026-10-08',
          isSubscription: false,
          currency: 'KHR',
          riel: 35800,
          previousReading: 438,
          currentReading: 482,
          bill: { tiers: [{ m3: 44, rate: 800 }], dueDate: '2026-10-23', paid: false },
        },
      });
      sent.length = 0;
      await runReminders(getDb(), new Date('2026-10-19T01:00:00Z')); // four days before
      const digest = sent.filter((m) => /Good morning|អរុណសួស្តី/.test(m.text));
      expect(digest[0].text).toContain('💧 PPWSA Water Bill: 35,800៛ ($8.95) is due in 4 days');
      sent.length = 0;
      await runReminders(getDb(), new Date('2026-10-10T01:00:00Z')); // thirteen days before: not yet
      expect(sent.filter((m) => /Good morning|អរុណសួស្តី/.test(m.text))[0]?.text ?? '').not.toContain('💧');
    });

    it('sends last month’s report on the 1st to chats that want it', async () => {
      await expense(dad, 'o1', 'Groceries', 30, '2026-10-15');
      sent.length = 0;
      await runReminders(getDb(), new Date('2026-10-31T01:00:00Z'));
      expect(sent.filter((m) => /Last month/.test(m.text))).toEqual([]);
      await runReminders(getDb(), new Date('2026-11-01T01:00:00Z'));
      await runReminders(getDb(), new Date('2026-11-01T01:00:00Z'));
      const reports = sent.filter((m) => /Last month/.test(m.text));
      expect(reports).toHaveLength(1);
      expect(reports[0].text).toMatch(/^📊 Last month · 2026-10-01 – 2026-10-31\nTotal: \$30\.00 · 1 entry/);
      expect(reports[0].buttons?.at(-1)).toEqual([{ text: '📄 CSV', callback_data: 'r:csv:lastMonth' }]);

      await tap('n:monthly');
      sent.length = 0;
      await runReminders(getDb(), new Date('2026-12-01T01:00:00Z'));
      expect(sent.filter((m) => /Last month/.test(m.text))).toEqual([]);
    });

    it('mirrors app alerts to Telegram only for the kinds each chat keeps on', async () => {
      await english(mom);
      await connect(mom, MOM_CHAT);
      await tap('n:budget', DAD_CHAT);
      await tap('n:alerts', MOM_CHAT);
      sent.length = 0;
      const visit = (cookie: string, id: string) =>
        call({ method: 'PUT', url: `/api/data/health/${id}`, cookie, body: { id, type: 'Visit', title: 'Check-up', date: '2026-10-20', status: 'Scheduled' } });
      await visit(mom, 'h1');
      await visit(dad, 'h2');
      expect(repliesTo(DAD_CHAT)).toEqual([expect.stringMatching(/🔔[\s\S]*Mom[\s\S]*Check-up/)]);
      expect(repliesTo(MOM_CHAT)).toEqual([]);

      // The budget warning goes to everyone, except a chat that turned budget warnings off.
      await english(dad, 100);
      await expense(dad, 'big', 'Rent', 90, todayPP(), 'Bills');
      expect(repliesTo(MOM_CHAT)).toEqual([expect.stringMatching(/🔔[\s\S]*90/)]);
      expect(repliesTo(DAD_CHAT)).toHaveLength(1);
    });
  });

  describe('with the free Gemini key instead of Claude', () => {
    beforeEach(() => {
      process.env.GEMINI_API_KEY = 'gemini-test';
    });

    it('records an expense through Gemini function calling', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      gemini.script.push(
        { body: geminiCall('add_expense', { title: 'Fuel', amount: 80000, currency: 'KHR', category: 'Gas', location: 'Tela' }) },
        { body: geminiSays('Saved Fuel $20.00 at Tela') },
      );
      await say2bot(DAD_CHAT, 'ម្សិលមិញ សាំង 80000 រៀល នៅ Tela');

      expect(repliesTo(DAD_CHAT)).toEqual(['Saved Fuel $20.00 at Tela']);
      expect(claude.requests).toEqual([]);
      const boot = await call({ url: '/api/bootstrap', cookie: dad });
      expect(boot.body.data.expenses).toMatchObject([{ title: 'Fuel', amount: 20, currency: 'KHR', category: 'Gas', location: 'Tela', source: 'telegram' }]);

      const [first, second] = gemini.requests;
      expect(first.url).toContain('/models/gemini-flash-latest:generateContent');
      expect(first.key).toBe('gemini-test');
      const declarations = first.body.tools[0].functionDeclarations;
      expect(declarations.map((d: any) => d.name)).toContain('add_expense');
      // Only the schema keywords Gemini accepts are sent.
      expect(JSON.stringify(declarations)).not.toMatch(/"(pattern|minimum|maximum|exclusiveMinimum|additionalProperties|\$schema)"/);
      // The model's turn goes back unchanged, followed by the function result.
      expect(second.body.contents.at(-2)).toMatchObject({ role: 'model', parts: [{ functionCall: { name: 'add_expense' } }] });
      expect(second.body.contents.at(-1)).toMatchObject({
        role: 'user',
        parts: [{ functionResponse: { name: 'add_expense', response: { result: { saved: true } } } }],
      });
    });

    it('records a photographed water bill with its lines, and the same bill sent twice only once', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      const bill = {
        title: 'PPWSA Water Bill',
        amount: 35800,
        currency: 'KHR',
        category: 'Water',
        date: '2026-10-08',
        previous_reading: 438,
        current_reading: 482,
        water_bill: {
          invoice_no: 'PPWSA0000123456',
          due_date: '2026-10-23',
          tiers: [
            { m3: 13.3, rate: 400 },
            { m3: 15.2, rate: 720 },
            { m3: 15.5, rate: 960 },
          ],
          sewage_pct: 10,
          meter_months: 2,
          meter_rate: 750,
        },
      };
      gemini.script.push({ body: geminiCall('add_expense', bill) }, { body: geminiSays('Saved water bill 35,800៛, 44 m³, pay by 23 Oct') });
      files['water-bill.jpg'] = new Uint8Array([1, 2, 3]);
      const photo = () => webhook(message(DAD_CHAT, { photo: [{ file_id: 'water-bill.jpg', file_size: 3 }], caption: 'water bill' }));
      await photo();
      const first = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
      expect(first).toHaveLength(1);
      expect(first[0]).toMatchObject({ category: 'Water', currency: 'KHR', riel: 35800, previousReading: 438, currentReading: 482, source: 'telegram' });
      expect(first[0].bill).toMatchObject({ invoiceNo: 'PPWSA0000123456', dueDate: '2026-10-23', periodEnd: '2026-10-08', sewagePct: 10, meterRate: 750 });
      expect(first[0].bill.tiers).toEqual(bill.water_bill.tiers);

      gemini.script.push({ body: geminiCall('add_expense', bill) }, { body: geminiSays('That bill is already saved') });
      await photo();
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toHaveLength(1);
      // The photo reaches the model, which is told how to read a bill and that it can attach the lines.
      expect(JSON.stringify(gemini.requests[0].body.contents[0].parts)).toContain('"inlineData"');
      const declarations = gemini.requests[0].body.tools[0].functionDeclarations;
      expect(JSON.stringify(declarations.find((d: any) => d.name === 'add_expense'))).toContain('water_bill');
      expect(gemini.requests[0].body.systemInstruction.parts[0].text).toContain('Water bill photos');
    });

    it('puts Undo and Category under an expense the AI recorded, and none when it recorded several or none', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      const coffee = { title: 'Coffee', amount: 2.5, currency: 'USD', category: 'Food' };
      gemini.script.push({ body: geminiCall('add_expense', coffee) }, { body: geminiSays('Saved Coffee $2.50') });
      await say2bot(DAD_CHAT, 'I bought a coffee at the cafe for two fifty');
      const buttons = sent.at(-1)?.buttons?.[0] ?? [];
      expect(buttons.map((b) => b.callback_data)).toEqual([expect.stringMatching(/^u:tg-/), expect.stringMatching(/^c:tg-/)]);
      // Undo works on it like on a quick entry.
      await tap(buttons[0].callback_data);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toEqual([]);

      // Two expenses in one message: Undo could only mean one of them, so no buttons.
      gemini.script.push(
        {
          body: {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    { functionCall: { name: 'add_expense', args: coffee } },
                    { functionCall: { name: 'add_expense', args: { ...coffee, title: 'Tea' } } },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
          },
        },
        { body: geminiSays('Saved both') },
      );
      await say2bot(DAD_CHAT, 'I bought a coffee and a tea today, two fifty each');
      expect(sent.at(-1)?.text).toBe('Saved both');
      expect(sent.at(-1)?.buttons).toBeUndefined();

      // Nothing recorded (a question): no buttons.
      gemini.script.push({ body: geminiSays('How much was it?') });
      await say2bot(DAD_CHAT, 'I bought something');
      expect(sent.at(-1)?.buttons).toBeUndefined();
    });

    it('updates a record from a JSON list of changes', async () => {
      await connect(dad, DAD_CHAT);
      await call({
        method: 'PUT',
        url: '/api/data/expenses/e1',
        cookie: dad,
        body: { id: 'e1', title: 'Lunch', amount: 4, category: 'Food', date: '2026-10-01', isSubscription: false },
      });
      gemini.script.push({ body: geminiCall('update_record', { kind: 'expense', id: 'e1', changes_json: '{"amount": 15}' }) }, { body: geminiSays('Done') });
      await say2bot(DAD_CHAT, 'change lunch to 15');
      const boot = await call({ url: '/api/bootstrap', cookie: dad });
      expect(boot.body.data.expenses).toMatchObject([{ id: 'e1', amount: 15, title: 'Lunch' }]);
    });

    it('says the AI is busy when every free model is out of quota', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      const quota = { status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } };
      gemini.script.push(quota, quota, quota, quota);
      await say2bot(DAD_CHAT, 'coffee 2.50 yesterday');
      expect(gemini.requests.map((r) => r.url.split('/models/')[1].split(':')[0])).toEqual([
        'gemini-flash-latest',
        'gemini-flash-lite-latest',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
      ]);
      // Out of quota is not "not found": Google is not asked for its model list.
      expect(gemini.lists).toBe(0);
      expect(repliesTo(DAD_CHAT)[0]).toMatch(/busy right now|កំពុងរវល់/);
      // Which models said what, so it is clear the problem is on Google's side.
      expect(repliesTo(DAD_CHAT)[0]).toMatch(/gemini-2\.5-flash-lite 429/);
    });

    it('retries an overloaded model once, then moves to the next free model', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      const overloaded = { status: 503, body: { error: { code: 503, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' } } };
      gemini.script.push(
        overloaded,
        overloaded,
        { body: geminiCall('add_expense', { title: 'Coffee', amount: 2.5, currency: 'USD', category: 'Food' }) },
        { body: geminiSays('Saved') },
      );
      await say2bot(DAD_CHAT, 'coffee 2.50 yesterday');
      expect(repliesTo(DAD_CHAT)).toEqual(['Saved']);
      // Once moved, the rest of the message stays on the model that answered.
      expect(gemini.requests.map((r) => r.url.split('/models/')[1].split(':')[0])).toEqual([
        'gemini-flash-latest',
        'gemini-flash-latest',
        'gemini-flash-lite-latest',
        'gemini-flash-lite-latest',
      ]);
    });

    it('shows Google’s reason when Gemini rejects the request', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      gemini.script.push({
        status: 400,
        body: { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } },
      });
      await say2bot(DAD_CHAT, 'coffee 2.50 yesterday');
      expect(repliesTo(DAD_CHAT)[0]).toMatch(/API key not valid/);
    });

    it('falls back to a fixed model name when Google does not know the default one', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      gemini.script.push(
        { status: 404, body: { error: { code: 404, message: 'models/gemini-flash-latest is not found', status: 'NOT_FOUND' } } },
        { body: geminiSays('Hi!') },
      );
      await say2bot(DAD_CHAT, 'hello');
      expect(repliesTo(DAD_CHAT)).toEqual(['Hi!']);
      expect(gemini.requests.map((r) => r.url.split('/models/')[1])).toEqual([
        'gemini-flash-latest:generateContent',
        'gemini-flash-lite-latest:generateContent',
      ]);
    });

    it('says the model is gone, not busy, when Google has retired every model it asks for', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      process.env.GEMINI_MODEL = 'gemini-2.5-flash';
      const gone = (name: string) => ({
        status: 404,
        body: { error: { code: 404, message: `models/${name} is not found for API version v1beta`, status: 'NOT_FOUND' } },
      });
      gemini.script.push(gone('gemini-2.5-flash'), gone('gemini-flash-latest'), gone('gemini-flash-lite-latest'), gone('gemini-2.5-flash-lite'));
      await say2bot(DAD_CHAT, 'hello');
      delete process.env.GEMINI_MODEL;
      const reply = repliesTo(DAD_CHAT)[0];
      expect(reply).not.toMatch(/busy right now|កំពុងរវល់/);
      expect(reply).toMatch(/not available|មិនអាចប្រើបាន/);
      expect(reply).toMatch(/GEMINI_MODEL/);
      expect(reply).toMatch(/gemini-2\.5-flash 404/);
      expect(gemini.lists).toBe(1);
    });

    it('asks Google which models exist after a "not found" and uses the newest Flash it lists', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      gemini.models = [
        { name: 'models/gemini-3-pro', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3-flash-image', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
      ];
      gemini.script.push({ status: 404, body: { error: { message: 'gone' } } }, { body: geminiSays('Hi from the new one') });
      await say2bot(DAD_CHAT, 'hello');
      expect(repliesTo(DAD_CHAT)).toEqual(['Hi from the new one']);
      expect(gemini.requests.map((r) => r.url.split('/models/')[1].split(':')[0])).toEqual(['gemini-flash-latest', 'gemini-3-flash']);
    });

    it('does not ask a retired model again on the next message', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      gemini.script.push({ status: 404, body: { error: { message: 'gone' } } }, { body: geminiSays('one') }, { body: geminiSays('two') });
      await say2bot(DAD_CHAT, 'hello');
      await say2bot(DAD_CHAT, 'hello again');
      expect(repliesTo(DAD_CHAT)).toEqual(['one', 'two']);
      expect(gemini.requests.map((r) => r.url.split('/models/')[1].split(':')[0])).toEqual([
        'gemini-flash-latest',
        'gemini-flash-lite-latest',
        'gemini-flash-lite-latest',
      ]);
    });

    it('listens to a voice message: the audio goes to Gemini, which records what was said', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      files['voice.ogg'] = new Uint8Array([79, 103, 103, 83]);
      gemini.script.push(
        { body: geminiCall('add_expense', { title: 'Lunch', amount: 4.5, currency: 'USD', category: 'Food' }) },
        { body: geminiSays('Saved Lunch $4.50') },
      );
      await webhook(message(DAD_CHAT, { voice: { file_id: 'voice.ogg', file_size: 4, duration: 5, mime_type: 'audio/ogg' } }));
      expect(repliesTo(DAD_CHAT)).toEqual(['Saved Lunch $4.50']);
      const parts = gemini.requests[0].body.contents[0].parts;
      expect(parts.find((p: any) => p.inlineData)).toMatchObject({
        inlineData: { mimeType: 'audio/ogg', data: Buffer.from([79, 103, 103, 83]).toString('base64') },
      });
      expect(parts.at(-1).text).toMatch(/voice message/);
      expect(gemini.requests[0].body.systemInstruction.parts[0].text).toContain('Voice messages');
      // The reply starts with what was heard, so a misheard Khmer word can be spotted.
      expect(gemini.requests[0].body.systemInstruction.parts[0].text).toMatch(/Start your reply with one line showing exactly what you heard.*🎙️/);
      expect((await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses).toMatchObject([{ title: 'Lunch', amount: 4.5, source: 'telegram' }]);
      // Like any AI-recorded expense, it can be undone from the reply.
      expect(sent.at(-1)?.buttons?.[0][0].callback_data).toMatch(/^u:tg-/);
    });

    it('says why a voice message cannot be used: too long, or the AI is Claude (which cannot listen)', async () => {
      await connect(dad, DAD_CHAT);
      sent.length = 0;
      files['long.ogg'] = new Uint8Array([1]);
      await webhook(message(DAD_CHAT, { voice: { file_id: 'long.ogg', file_size: 1, duration: 600, mime_type: 'audio/ogg' } }));
      expect(lastReply()).toMatch(/too long|វែងពេក/);
      expect(gemini.requests).toEqual([]);

      process.env.ANTHROPIC_API_KEY = 'test';
      try {
        await webhook(message(DAD_CHAT, { voice: { file_id: 'long.ogg', file_size: 1, duration: 5, mime_type: 'audio/ogg' } }));
      } finally {
        delete process.env.ANTHROPIC_API_KEY;
      }
      expect(lastReply()).toMatch(/Gemini/);
      expect(claude.requests).toEqual([]);
    });

    it('tests the AI from Settings: names the model that answered, or the reason none did', async () => {
      gemini.script.push({ status: 404, body: { error: { message: 'gone' } } }, { body: geminiSays('ok') });
      const ok = await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad });
      expect(ok.body).toMatchObject({ ok: true, provider: 'gemini', model: 'gemini-flash-lite-latest' });
      expect(typeof ok.body.ms).toBe('number');

      forgetMissingModels();
      for (let i = 0; i < 4; i++) gemini.script.push({ status: 404, body: { error: { message: 'gone' } } });
      const gone = await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad });
      expect(gone.body).toMatchObject({ ok: false, problem: 'unavailable' });
      expect(gone.body.detail).toMatch(/gemini-flash-latest 404/);

      forgetMissingModels();
      gemini.script.push({ status: 400, body: { error: { message: 'API key not valid. Please pass a valid API key.' } } });
      const bad = await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad });
      expect(bad.body).toMatchObject({ ok: false, problem: 'error' });
      expect(bad.body.detail).toMatch(/API key not valid/);

      delete process.env.GEMINI_API_KEY;
      expect((await call({ method: 'POST', url: '/api/telegram/test-ai', cookie: dad })).body).toMatchObject({ ok: false, provider: null, problem: 'no_ai' });
      expect((await call({ method: 'POST', url: '/api/telegram/test-ai' })).status).toBe(401);
    });

    it('shows Gemini as the AI in Settings', async () => {
      expect((await call({ url: '/api/telegram/status', cookie: dad })).body.ai).toBe('gemini');
      process.env.ANTHROPIC_API_KEY = 'test';
      expect((await call({ url: '/api/telegram/status', cookie: dad })).body.ai).toBe('claude');
    });
  });
});
