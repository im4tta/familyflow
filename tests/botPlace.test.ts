import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { connectChat, fake, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage, webhook } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD = 111;
let n = 9000;
const shareLocation = (latitude: number, longitude: number) =>
  webhook({ update_id: n++, message: { message_id: n, date: 0, chat: { id: DAD, type: 'private', first_name: 'Tester' }, location: { latitude, longitude } } });
const cafe = { features: [{ geometry: { coordinates: [104.92, 11.55] }, properties: { name: 'Brown Coffee', osm_value: 'cafe', city: 'Phnom Penh' } }] };

describe('📍 Place from Telegram', () => {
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
    const dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD);
    await setLanguage(dad, 'en');
    out.length = 0;
  });

  it('the menu has a key that shares the location', async () => {
    await say(DAD, '/menu');
    const keys = (last()?.menu ?? []).flat();
    expect(keys.find((k) => k.text === '📍 Place')).toEqual({ text: '📍 Place', request_location: true });
    expect(keys.map((k) => k.text)).toContain('🤒 Sick');
  });

  it('puts the place on the expense just recorded, with the category the place means', async () => {
    await say(DAD, 'snack 2.50');
    fake.photon = cafe;
    await shareLocation(11.55, 104.92);
    expect(last()?.text).toMatch(/^📍 Place added: Snack \$2\.50 · Food · Brown Coffee/);
    const [row] = await getDb().query(`SELECT location, category FROM expenses ORDER BY date DESC LIMIT 1`);
    expect(row.location).toBe('Brown Coffee');
  });

  it('says to record an expense first when there is none, and keeps the point when the place has no name', async () => {
    await shareLocation(11.55, 104.92);
    expect(last()?.text).toMatch(/Record an expense first/);
    await say(DAD, 'parking 1');
    await shareLocation(11.551234, 104.928765);
    expect(last()?.text).toMatch(/11\.55123, 104\.9287\d/);
  });
});
