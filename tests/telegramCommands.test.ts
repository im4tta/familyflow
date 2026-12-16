import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { forgetCommandMenuCheck } from '../api/_lib/telegram';
import { commandMenu, connectChat, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;

describe('the slash commands of the Telegram bot', () => {
  let uninstall = () => {};
  let dad = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD_CHAT);
    await setLanguage(dad, 'en');
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('vichea', 'Sok Vichea (Baby)', 'Child', '', '', 'Full', '')`,
    );
    out.length = 0;
  });

  /** What the bot says to a message, as text. */
  const reply = async (text: string) => {
    out.length = 0;
    await say(DAD_CHAT, text);
    return last()?.text ?? '';
  };

  it('answers a command in capitals, as a phone keyboard types it, the same as in lower case', async () => {
    for (const command of ['today', 'medicine', 'spent', 'water', 'report', 'notify', 'list', 'help', 'menu']) {
      const lower = await reply(`/${command}`);
      expect(lower, command).not.toBe('');
      for (const typed of [
        `/${command[0].toUpperCase()}${command.slice(1)}`,
        `/${command.toUpperCase()}`,
        `/${command[0].toUpperCase()}${command.slice(1)}@family_test_bot`,
      ]) {
        expect(await reply(typed), typed).toBe(lower);
      }
    }
  });

  it('keeps the rest of a command as typed: /Buy milk puts milk on the list', async () => {
    expect(await reply('/Buy Milk, Eggs')).toBe('🛒 Added: Milk, Eggs');
  });

  it('says it does not know a command it does not know, instead of asking the AI', async () => {
    const text = await reply('/frobnicate');
    expect(text).toBe('I do not know /frobnicate. Send /help to see what I can do, or tap a button below.');
    expect(out.at(-1)?.menu).toBeDefined();
    expect(text).not.toContain('GEMINI_API_KEY');
    await setLanguage(dad, 'km');
    expect(await reply('/Frobnicate')).toBe('ខ្ញុំមិនស្គាល់ /frobnicate ទេ។ សូមផ្ញើ /help ដើម្បីមើលអ្វីដែលខ្ញុំអាចធ្វើបាន ឬចុចប៊ូតុងខាងក្រោម។');
  });

  it('still takes a plain sentence to the AI path, which is not a command', async () => {
    expect(await reply('what did we spend on milk')).toContain('GEMINI_API_KEY');
  });

  it('answers every command in its own menu, and every command it answers is in the menu', async () => {
    await say(DAD_CHAT, '/help');
    const menu = commandMenu.default.map((c) => c.command);
    for (const command of menu) {
      const text = await reply(`/${command}`);
      expect(text, command).not.toBe('');
      expect(text, command).not.toMatch(/^I do not know/);
    }
    // the ones the bot answers that used to be missing from the menu
    expect(menu).toEqual(expect.arrayContaining(['medicine', 'wifi', 'expense', 'growth', 'health', 'today', 'notify']));
    expect(commandMenu.km.map((c) => c.command)).toEqual(menu);
  });

  describe('the command menu Telegram shows', () => {
    const wrote = () => out.filter((o) => o.method === 'setMyCommands').length;

    it('is written when the first message arrives, in English and Khmer, and not again within the hour', async () => {
      resetFakeTelegram();
      await say(DAD_CHAT, '/menu');
      expect(wrote()).toBe(2);
      expect(commandMenu.default.find((c) => c.command === 'medicine')?.description).toBe('The medicine plan');
      expect(commandMenu.km.find((c) => c.command === 'medicine')?.description).toBe('ផែនការថ្នាំ');
      await say(DAD_CHAT, '/menu');
      expect(wrote()).toBe(2);
    });

    it('is written again when Telegram holds an older list (a command was added in a later release), and left alone when it is current', async () => {
      await say(DAD_CHAT, '/menu');
      const current = commandMenu.default;
      // an older deployment registered a shorter list
      commandMenu.default = current.filter((c) => c.command !== 'medicine');
      out.length = 0;
      forgetCommandMenuCheck();
      await say(DAD_CHAT, '/menu');
      expect(wrote()).toBe(1);
      expect(commandMenu.default.map((c) => c.command)).toContain('medicine');
      // current now: nothing to write
      out.length = 0;
      forgetCommandMenuCheck();
      await say(DAD_CHAT, '/menu');
      expect(wrote()).toBe(0);
    });
  });

  it('is for parents: a child account is still told to use its buttons, in any case', async () => {
    const m = await (await import('./fakeTelegram')).call({
      method: 'POST',
      url: '/api/members',
      cookie: dad,
      body: { name: 'Kid', role: 'Child', language: 'en' },
    });
    await say(222, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
    out.length = 0;
    await say(222, '/Medicine');
    expect(out.find((o) => o.chatId === 222)?.text).toMatch(/can use the buttons below/);
  });
});
