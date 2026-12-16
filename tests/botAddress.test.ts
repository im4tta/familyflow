import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { riderNote } from '../shared/household';
import {
  button,
  call,
  connectChat,
  fake,
  installFakeTelegram,
  labels,
  last,
  login,
  type Out,
  out,
  resetFakeTelegram,
  say,
  setLanguage,
  tap,
} from './fakeTelegram';
import { decodeQrPng, memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

/** What the copyable block says (the text inside <pre>, unescaped). */
const copied = (o?: Out) =>
  (o?.text ?? '')
    .replace(/^<pre>|<\/pre>$/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const DAD_CHAT = 111;
const STRANGER = 999;
const blank = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };
const place = (over: Record<string, unknown> = {}) => ({
  id: 'home',
  label: 'Home',
  primary: true,
  km: { ...blank, houseNo: '12E0', street: '315', commune: 'បឹងកេងកង', district: 'ចំការមន', province: 'ភ្នំពេញ', landmark: 'ជិតផ្សារ' },
  en: { ...blank, houseNo: '12E0', street: '315', commune: 'Boeng Keng Kang', district: 'Chamkar Mon', province: 'Phnom Penh', landmark: 'Near the market' },
  lat: 11.5564,
  lng: 104.9282,
  phone: '012 345 678',
  contactName: 'Kosal',
  ...over,
});

describe('Telegram: address and emergency', () => {
  let dad = '';
  const save = (p: object, cookie = dad) => call({ method: 'PUT', url: `/api/household/locations/${(p as { id: string }).id}`, cookie, body: p });

  let uninstall = () => {};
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
    await setLanguage(dad, 'en');
    await connectChat(dad, DAD_CHAT);
    out.length = 0;
  });

  it('has 📍 Address and 🆘 Emergency in the menu, in English and Khmer', async () => {
    await say(DAD_CHAT, '/menu');
    expect(out.at(-1)?.menu?.map((row) => row.map((k) => k.text))).toEqual([
      ['📍 Address', '📋 Tasks'],
      ['➕ Expense', '📍 Place'],
      ['🤒 Sick', '💊 Medicine'],
      ['🩺 Health', '📏 Growth'],
      ['📅 Today', '📊 Report'],
      ['🆘 Emergency', '🔔 Notifications'],
    ]);
    await say(DAD_CHAT, '📍 អាសយដ្ឋាន');
    expect(last()?.text).toMatch(/No address saved yet/);
    await say(DAD_CHAT, '📍 Address');
    expect(last()?.text).toMatch(/Home & Address/);
  });

  it('says where to add the address when there is none', async () => {
    await say(DAD_CHAT, '/address');
    expect(last()?.text).toBe('No address saved yet. Open FamilyFlow → Home & Address and add it once; after that it is one tap here.');
  });

  it('offers every way to send one place', async () => {
    await save(place());
    await say(DAD_CHAT, '📍 Address');
    expect(last()?.text).toContain('📍 Home\nHouse #12E0, St. 315, Sangkat Boeng Keng Kang, Khan Chamkar Mon, Phnom Penh');
    expect(labels()).toEqual(['🛵 Khmer delivery note', '🌐 English address', '🗺 Google Maps', '🍎 Apple Maps', '📲 Telegram location', '🔗 Share link + QR']);
    // Every button's data fits Telegram's 64 bytes.
    for (const b of out.at(-1)?.buttons?.flat() ?? []) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });

  it('sends the Khmer delivery note in a block that copies with one tap', async () => {
    await save(place());
    await say(DAD_CHAT, '/address');
    await tap(button('🛵 Khmer delivery note'));
    const note = out.filter((o) => o.method === 'sendMessage').at(-1);
    expect(note?.parseMode).toBe('HTML');
    expect(note?.text?.startsWith('<pre>')).toBe(true);
    expect(copied(note)).toBe(
      [
        '📍 អាសយដ្ឋានផ្ទះ / House Address',
        'ផ្ទះលេខ 12E0, ផ្លូវលេខ 315, សង្កាត់ បឹងកេងកង, ខណ្ឌ ចំការមន, រាជធានីភ្នំពេញ',
        'សម្គាល់: ជិតផ្សារ',
        '🗺 ផែនទី: https://www.google.com/maps/search/?api=1&query=11.5564,104.9282',
        '📞 លេខទាក់ទង: +855 12 345 678 (Kosal)',
      ].join('\n'),
    );
    // The tap was answered at once.
    expect(out.some((o) => o.method === 'answerCallbackQuery')).toBe(true);
  });

  it('sends the English address, the map links and the map pin', async () => {
    await save(place());
    await say(DAD_CHAT, '/address');
    await tap(button('🌐 English address'));
    expect(copied(out.filter((o) => o.method === 'sendMessage').at(-1))).toContain('Landmark: Near the market');

    await tap(button('🗺 Google Maps'));
    expect(last()?.text).toBe('🗺 Home · Google Maps\nhttps://www.google.com/maps/search/?api=1&query=11.5564,104.9282');
    await tap(button('🍎 Apple Maps'));
    expect(last()?.text).toBe('🗺 Home · Apple Maps\nhttps://maps.apple.com/?ll=11.5564,104.9282&q=Home');

    await tap(button('📲 Telegram location'));
    expect(out.find((o) => o.method === 'sendLocation')).toMatchObject({ chatId: DAD_CHAT, lat: 11.5564, lng: 104.9282 });
  });

  it('escapes anything in an address that Telegram could read as formatting', async () => {
    await save(place({ en: { ...blank, street: 'Main <b>St</b> & Co', landmark: '<script>' }, km: blank }));
    await say(DAD_CHAT, '/address');
    await tap(button('🌐 English address'));
    const block = out.filter((o) => o.method === 'sendMessage').at(-1);
    expect(block?.text).toContain('&lt;b&gt;St&lt;/b&gt; &amp; Co');
    expect(block?.text).not.toContain('<script>');
    expect(copied(block)).toContain('Main <b>St</b> & Co');
  });

  it('makes a share link with a QR code that scans, and the link works for a rider', async () => {
    await save(place({ wifiName: 'Home5G', wifiPassword: 'secret-pass' }));
    await say(DAD_CHAT, '/address');
    await tap(button('🔗 Share link + QR'));
    const photo = out.find((o) => o.method === 'sendPhoto');
    expect(photo?.chatId).toBe(DAD_CHAT);
    const url = /(http:\/\/localhost:3000\/s\/[A-Za-z2-9]{10})/.exec(photo?.caption ?? '')?.[1];
    expect(url).toBeTruthy();
    expect(photo?.caption).toMatch(/Works for 24 hours/);
    // The QR code in the photo says the same link.
    expect(decodeQrPng(photo?.png as Uint8Array)).toBe(url);
    // Anyone can open it; it shows the place and phone, never the Wi-Fi.
    const token = (url as string).split('/s/')[1];
    const shown = await call({ url: `/api/share/${token}` });
    expect(shown.status).toBe(200);
    expect(shown.body.location).toMatchObject({ label: 'Home', phone: '012 345 678' });
    expect(JSON.stringify(shown.body)).not.toContain('secret-pass');
    // The family can see it listed, and stop it.
    expect((await call({ url: '/api/household', cookie: dad })).body.shares).toMatchObject([{ token, locationId: 'home', includePhone: true }]);
  });

  it('still sends the link as text if the picture cannot be sent', async () => {
    await save(place());
    fake.failPhoto = true;
    await say(DAD_CHAT, '/address');
    await tap(button('🔗 Share link + QR'));
    expect(last()?.text).toMatch(/^🔗 http:\/\/localhost:3000\/s\//);
  });

  it('has no location button without a map pin, and says so', async () => {
    await save(place({ lat: null, lng: null }));
    await say(DAD_CHAT, '/address');
    expect(labels()).not.toContain('📲 Telegram location');
    expect(last()?.text).toMatch(/No map pin is saved/);
    // A stale button still answers sensibly.
    await tap('a:t:home');
    expect(last()?.text).toMatch(/No map pin is saved/);
    // Maps search by the written address.
    await tap(button('🗺 Google Maps'));
    expect(last()?.text).toContain('query=House%20%2312E0');
  });

  it('asks which place first when there are several, and can go back', async () => {
    await save(place());
    await save(
      place({ id: 'nana', label: "Grandma's house", primary: false, lat: null, lng: null, km: blank, en: { ...blank, street: '63', province: 'Siem Reap' } }),
    );
    await say(DAD_CHAT, '/address');
    expect(last()?.text).toBe('📍 Which place?');
    expect(labels()).toEqual(['📍 Home', "📍 Grandma's house"]);

    await tap(button("📍 Grandma's house"), DAD_CHAT, 55);
    const edit = out.find((o) => o.method === 'editMessageText');
    expect(JSON.parse(edit?.text ?? '{}')).toMatchObject({ message_id: 55 });
    expect(JSON.parse(edit?.text ?? '{}').text).toContain("📍 Grandma's house\nSt. 63, Siem Reap Province");
    const pickedButtons = JSON.parse(edit?.text ?? '{}')
      .reply_markup.inline_keyboard.flat()
      .map((b: { text: string }) => b.text);
    expect(pickedButtons).toContain('← Other places');
    expect(pickedButtons).not.toContain('📲 Telegram location');

    await tap('a:l:', DAD_CHAT, 55);
    const back = out.filter((o) => o.method === 'editMessageText').at(-1);
    expect(JSON.parse(back?.text ?? '{}').text).toBe('📍 Which place?');
  });

  it('finds a place whose id is long, by the start of it', async () => {
    const id = `${'a'.repeat(70)}-home`;
    await save(place({ id }));
    await say(DAD_CHAT, '/address');
    for (const b of out.at(-1)?.buttons?.flat() ?? []) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
    await tap(button('🛵 Khmer delivery note'));
    expect(copied(out.filter((o) => o.method === 'sendMessage').at(-1))).toBe(riderNote({ ...(place() as any), id }));
  });

  it('tells a person if the place was removed since the buttons were sent', async () => {
    await save(place());
    await say(DAD_CHAT, '/address');
    const data = button('🛵 Khmer delivery note');
    await call({ method: 'DELETE', url: '/api/household/locations/home', cookie: dad });
    await tap(data);
    expect(last()?.text).toMatch(/That place was removed/);
  });

  it('shows nothing to a chat that is not connected', async () => {
    await save(place());
    out.length = 0;
    await say(STRANGER, '/address');
    await tap('a:k:home', STRANGER);
    expect(out.filter((o) => o.method === 'sendMessage').map((o) => o.text)).toEqual([expect.stringMatching(/Settings → Telegram/)]);
    expect(out.some((o) => o.method === 'sendLocation' || o.method === 'sendPhoto')).toBe(false);
  });

  describe('🆘 Emergency', () => {
    it('lists the national numbers, the family contacts and phone numbers, and the address to read out', async () => {
      await save(place());
      await call({
        method: 'PUT',
        url: '/api/household/contacts/doc',
        cookie: dad,
        body: { id: 'doc', name: 'Dr. Sok', nameKm: 'វេជ្ជបណ្ឌិត សុខ', kind: 'doctor', phone: '012 999 888', note: 'Paediatrician' },
      });
      const db = getDb();
      await db.query(`INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('t1','Mom','Parent','096 123 4567','','Full','')`);
      // The same number as a saved contact is listed once; a child's number is not listed.
      await db.query(
        `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('t2','Doc again','Doctor','012 999 888','','Full','')`,
      );
      await db.query(`INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('t3','Kid','Child','011 111 111','','Full','')`);

      await say(DAD_CHAT, '🆘 Emergency');
      const text = last()?.text ?? '';
      expect(text).toContain('🆘 Emergency & quick contacts');
      expect(text).toContain('Cambodia: Police 117 · Fire brigade 118 · Ambulance 119');
      expect(text).toContain('🩺 Dr. Sok: +855 12 999 888 · Paediatrician');
      expect(text).toContain('👤 Mom (Parent): +855 96 123 4567');
      expect(text).not.toContain('Doc again');
      expect(text).not.toContain('Kid');
      expect(text).toContain('📍 Our address (to say to the dispatcher):\nHouse #12E0, St. 315');
      // A parent also gets the way to the medical cards.
      expect(labels()).toEqual(['🛵 Khmer delivery note', '🌐 English address', '📲 Telegram location', '🩺 Medical cards']);
    });

    it('speaks Khmer to a Khmer-language account, with the Khmer names', async () => {
      await call({
        method: 'PUT',
        url: '/api/settings',
        cookie: dad,
        body: {
          font: 'sans',
          density: 'comfortable',
          accentColor: 'rust',
          glassIntensity: 'high',
          cornerRadius: 'large',
          appStyle: 'glass',
          language: 'km',
          monthlyBudget: 0,
          liveBackground: 'none',
        },
      });
      await call({
        method: 'PUT',
        url: '/api/household/contacts/doc',
        cookie: dad,
        body: { id: 'doc', name: 'Dr. Sok', nameKm: 'វេជ្ជបណ្ឌិត សុខ', kind: 'doctor', phone: '012 999 888' },
      });
      await say(DAD_CHAT, '/emergency');
      const text = last()?.text ?? '';
      expect(text).toContain('កម្ពុជា: ប៉ូលិស 117 · ពន្លត់អគ្គិភ័យ 118 · រថយន្តសង្គ្រោះបន្ទាន់ 119');
      expect(text).toContain('🩺 វេជ្ជបណ្ឌិត សុខ: +855 12 999 888');
      expect(text).toContain('សូមបញ្ចូលអាសយដ្ឋាន');
    });

    it('still gives the national numbers when nothing else is saved', async () => {
      await say(DAD_CHAT, '/emergency');
      expect(last()?.text).toContain('Police 117');
      expect(last()?.text).toContain('Add your address in FamilyFlow');
      // With no address there is nothing to send, but a parent still has the medical cards.
      expect(labels()).toEqual(['🩺 Medical cards']);
    });
  });
});
