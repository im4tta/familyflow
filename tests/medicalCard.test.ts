import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routeAllowed } from '../api/_lib/access';
import { COPY } from '../api/_lib/botCommon';
import { getDb, setDb } from '../api/_lib/db';
import { call, connectChat, initDataFor, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const CHILD_CHAT = 333;
const GUEST_CHAT = 444;
const t = COPY.en;
const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };

describe('medical cards', () => {
  let uninstall = () => {};
  let dad = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD_CHAT);
    await setLanguage(dad, 'en');
    const db = getDb();
    // The family profiles: a child with a blood type, an allergy and a doctor, and a parent with a phone.
    await db.query(`DELETE FROM caregivers`);
    await db.query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth, bloodtype, allergies, doctorname) VALUES
       ('kid-1', 'Vichea', 'Child', '', '', 'ViewOnly', '', '2024-03-02', 'O+', 'Penicillin', 'Dr. Sok'),
       ('mum-1', 'Chanthy (Mom)', 'Parent', '011 222 333', '', 'Full', '', '1990-01-01', '', '', ''),
       ('dad-1', 'Kosal', 'Parent', '012 345 678', '', 'Full', '', '1988-01-01', '', '', '')`,
    );
    await call({
      method: 'PUT',
      url: '/api/household/locations/home',
      cookie: dad,
      body: { id: 'home', label: 'Home', primary: true, km: { ...blank, houseNo: '12' }, en: { ...blank, houseNo: '12' }, lat: 11.5564, lng: 104.9282 },
    });
    await call({
      method: 'PUT',
      url: '/api/household/contacts/doc',
      cookie: dad,
      body: { id: 'doc', name: 'Dr. Sok Pisey', kind: 'doctor', phone: '012 999 888' },
    });
    out.length = 0;
  });

  const save = (memberId: string, body: object = {}, id = `medical-${memberId}`) =>
    call({
      method: 'PUT',
      url: `/api/records/medicalCard/${id}`,
      cookie: dad,
      body: { id, memberId, conditions: 'Asthma', medications: 'Ventolin when wheezing', note: 'Afraid of needles', ...body },
    });

  describe('kept with the person', () => {
    it('saves one card per person, and refuses a card for someone who is not in the family or a made-up id', async () => {
      expect((await save('kid-1')).status).toBe(200);
      expect((await save('kid-1', { conditions: 'Asthma, eczema' })).status).toBe(200);
      const list = await call({ url: '/api/records?c=medicalCard', cookie: dad });
      expect(list.body.medicalCard).toHaveLength(1);
      expect(list.body.medicalCard[0]).toMatchObject({ memberId: 'kid-1', conditions: 'Asthma, eczema' });
      expect((await save('nobody')).status).toBe(400);
      expect((await save('kid-1', {}, 'medical-someone-else')).status).toBe(400);
      expect((await save('kid-1', { conditions: 'x'.repeat(501) })).status).toBe(400);
    });

    it('is closed to children and guests by the route list, so neither can read or change it', () => {
      for (const role of ['Child', 'Guest'] as const) {
        expect(routeAllowed(role, 'GET /records'), `${role} read`).toBe(false);
        expect(routeAllowed(role, 'PUT /records/medicalCard/medical-kid-1'), `${role} write`).toBe(false);
      }
      expect(routeAllowed('User', 'PUT /records/medicalCard/medical-kid-1')).toBe(true);
    });
  });

  describe('in the bot', () => {
    it('offers Medical cards under Emergency to a parent, and lists the family with the children first', async () => {
      await say(DAD_CHAT, '/emergency');
      const emergency = out.filter((o) => o.method === 'sendMessage').at(-1);
      expect(emergency?.buttons?.flat().map((b) => b.text)).toContain(t.medMenu);
      out.length = 0;
      await tap('v:l', DAD_CHAT);
      const picker = out.filter((o) => o.method === 'sendMessage').at(-1);
      expect(picker?.text).toBe(t.medPick);
      expect(picker?.buttons?.flat().map((b) => b.text)).toEqual(['🧒 Vichea', '👤 Chanthy', '👤 Kosal']);
      expect(picker?.buttons?.flat().map((b) => b.callback_data)).toEqual(['v:c:kid-1', 'v:c:mum-1', 'v:c:dad-1']);
    });

    it('sends the card as a block that copies with one tap: blood, allergies, conditions, medicines, the doctor, whom to call, the address', async () => {
      await save('kid-1');
      out.length = 0;
      await say(DAD_CHAT, '/medical');
      await tap('v:c:kid-1', DAD_CHAT);
      const card = out.filter((o) => o.method === 'sendMessage').at(-1);
      expect(card?.parseMode).toBe('HTML');
      const text = card?.text ?? '';
      expect(text.startsWith('<pre>')).toBe(true);
      for (const part of [
        '🩺 Medical card',
        'Name: Vichea',
        'Age: 2 years',
        'Blood type: O+',
        'Allergies: Penicillin',
        'Conditions: Asthma',
        'Medicines: Ventolin when wheezing',
        'Doctor: Dr. Sok · +855 12 999 888',
        'Call: Chanthy +855 11 222 333 · Kosal +855 12 345 678',
        'Afraid of needles',
        'https://www.google.com/maps',
      ])
        expect(text, part).toContain(part);
    });

    it('says what is not recorded rather than leaving it out, for a person with no details', async () => {
      await say(DAD_CHAT, '/medical');
      await tap('v:c:mum-1', DAD_CHAT);
      const text = out.filter((o) => o.method === 'sendMessage').at(-1)?.text ?? '';
      expect(text).toContain('Blood type: not recorded');
      expect(text).toContain('Allergies: not recorded');
    });

    it('is written in Khmer for a Khmer-speaking parent', async () => {
      await setLanguage(dad, 'km');
      await say(DAD_CHAT, '/medical');
      await tap('v:c:kid-1', DAD_CHAT);
      const text = out.filter((o) => o.method === 'sendMessage').at(-1)?.text ?? '';
      expect(text).toContain('កាតសុខភាព');
      expect(text).toContain('ក្រុមឈាម: O+');
    });

    it('is not shown to a child or a guest, and a forged button or command does nothing for them', async () => {
      const connect = async (name: string, role: 'Child' | 'Guest', chat: number) => {
        const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name, role, language: 'en' } });
        const code = new URL(m.body.invite.url).searchParams.get('start');
        await say(chat, `/start ${code}`);
        expect((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(chat) } })).status).toBe(200);
      };
      await connect('Rith', 'Child', CHILD_CHAT);
      await connect('Auntie', 'Guest', GUEST_CHAT);
      for (const chat of [CHILD_CHAT, GUEST_CHAT]) {
        out.length = 0;
        await say(chat, '/emergency');
        const emergency = out.filter((o) => o.chatId === chat && o.method === 'sendMessage').at(-1);
        expect(emergency?.buttons?.flat().map((b) => b.text) ?? []).not.toContain(t.medMenu);
        out.length = 0;
        await say(chat, '/medical');
        expect(out.filter((o) => o.chatId === chat && o.method === 'sendMessage').map((o) => o.text)).toEqual([t.restricted]);
        out.length = 0;
        await tap('v:c:kid-1', chat);
        expect(out.some((o) => o.chatId === chat && o.method === 'sendMessage')).toBe(false);
        expect(out.find((o) => o.method === 'answerCallbackQuery')?.text).toContain(t.restricted);
      }
    });
  });
});
