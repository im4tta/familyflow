import { describe, expect, it } from 'vitest';
import {
  type Address,
  addressLine,
  addressLineFor,
  BLANK_ADDRESS,
  englishNote,
  formatPhone,
  type HouseholdLocation,
  hasAddress,
  hasPin,
  mapLinks,
  outsideCambodia,
  parseCoordinates,
  riderNote,
  shareExpiresIn,
  shareUrl,
  toShared,
  wifiQrText,
} from '../shared/household';

const km: Address = {
  houseNo: '12E0',
  street: '315',
  village: 'បឹងកក់',
  commune: 'បឹងកេងកង',
  district: 'ចំការមន',
  province: 'ភ្នំពេញ',
  landmark: 'ជិតផ្សារទួលទំពូង',
};
const en: Address = {
  houseNo: '12E0',
  street: '315',
  village: 'Boeng Kak',
  commune: 'Boeng Keng Kang',
  district: 'Chamkar Mon',
  province: 'Phnom Penh',
  landmark: 'Near Toul Tompoung market',
};

const home = (over: Partial<HouseholdLocation> = {}): HouseholdLocation => ({
  id: 'h1',
  label: 'Home',
  primary: true,
  km,
  en,
  lat: 11.5564,
  lng: 104.9282,
  phone: '012 345 678',
  contactName: 'Kosal',
  ...over,
});

describe('address wording', () => {
  it('writes a Phnom Penh address in Khmer with the capital words (sangkat, khan)', () => {
    expect(addressLine(km, 'km')).toBe('ផ្ទះលេខ 12E0, ផ្លូវលេខ 315, ភូមិ បឹងកក់, សង្កាត់ បឹងកេងកង, ខណ្ឌ ចំការមន, រាជធានីភ្នំពេញ');
  });

  it('writes the same address in English the way it is signed in Cambodia', () => {
    expect(addressLine(en, 'en')).toBe('House #12E0, St. 315, Phum Boeng Kak, Sangkat Boeng Keng Kang, Khan Chamkar Mon, Phnom Penh');
  });

  it('uses khum and srok outside the capital, and adds "Province"', () => {
    const rural: Address = { ...BLANK_ADDRESS, houseNo: '5', commune: 'Svay Dangkum', district: 'Siem Reap', province: 'Siem Reap' };
    expect(addressLine(rural, 'en')).toBe('House #5, Khum Svay Dangkum, Srok Siem Reap, Siem Reap Province');
    const khRural: Address = { ...BLANK_ADDRESS, commune: 'ស្វាយដង្គំ', district: 'សៀមរាប', province: 'សៀមរាប' };
    expect(addressLine(khRural, 'km')).toBe('ឃុំ ស្វាយដង្គំ, ស្រុក សៀមរាប, ខេត្តសៀមរាប');
  });

  it('does not repeat a word the person already typed', () => {
    const typed: Address = {
      ...BLANK_ADDRESS,
      houseNo: 'House #7',
      street: 'Street 63',
      village: 'Phum 2',
      commune: 'Sangkat Phsar Thmei',
      district: 'Khan Daun Penh',
      province: 'Phnom Penh',
    };
    expect(addressLine(typed, 'en')).toBe('House #7, Street 63, Phum 2, Sangkat Phsar Thmei, Khan Daun Penh, Phnom Penh');
    const typedKm: Address = {
      ...BLANK_ADDRESS,
      houseNo: 'ផ្ទះលេខ 7',
      street: 'ផ្លូវ ៦៣',
      commune: 'សង្កាត់ ផ្សារថ្មី',
      district: 'ខណ្ឌ ដូនពេញ',
      province: 'រាជធានីភ្នំពេញ',
    };
    expect(addressLine(typedKm, 'km')).toBe('ផ្ទះលេខ 7, ផ្លូវ ៦៣, សង្កាត់ ផ្សារថ្មី, ខណ្ឌ ដូនពេញ, រាជធានីភ្នំពេញ');
  });

  it('keeps a named street as typed, and turns Khmer numerals into "street number"', () => {
    expect(addressLine({ ...BLANK_ADDRESS, street: 'Norodom Blvd' }, 'en')).toBe('Norodom Blvd');
    expect(addressLine({ ...BLANK_ADDRESS, street: '៣១៥' }, 'km')).toBe('ផ្លូវលេខ ៣១៥');
  });

  it('skips empty parts and falls back to the other language when one is not written', () => {
    expect(addressLine(BLANK_ADDRESS, 'km')).toBe('');
    expect(hasAddress(BLANK_ADDRESS)).toBe(false);
    expect(hasAddress({ ...BLANK_ADDRESS, landmark: 'near the market' })).toBe(false);
    expect(addressLineFor({ km: BLANK_ADDRESS, en }, 'km')).toBe(addressLine(en, 'en'));
    expect(addressLineFor({ km, en: BLANK_ADDRESS }, 'en')).toBe(addressLine(km, 'km'));
  });
});

describe('rider note', () => {
  it('has the address, landmark, map link and phone, in the order riders look for them', () => {
    expect(riderNote(home())).toBe(
      [
        '📍 អាសយដ្ឋានផ្ទះ / House Address',
        'ផ្ទះលេខ 12E0, ផ្លូវលេខ 315, ភូមិ បឹងកក់, សង្កាត់ បឹងកេងកង, ខណ្ឌ ចំការមន, រាជធានីភ្នំពេញ',
        'សម្គាល់: ជិតផ្សារទួលទំពូង',
        '🗺 ផែនទី: https://www.google.com/maps/search/?api=1&query=11.5564,104.9282',
        '📞 លេខទាក់ទង: +855 12 345 678 (Kosal)',
      ].join('\n'),
    );
  });

  it('names a place that is not the family home by its label, and adds directions when there are some', () => {
    const note = riderNote(home({ primary: false, label: "Grandma's house", noteKm: 'ទ្វារពណ៌ខៀវ' }));
    expect(note.split('\n')[0]).toBe("📍 Grandma's house");
    expect(note).toContain('📝 ទ្វារពណ៌ខៀវ');
  });

  it('still works with only the English address written, and without a phone or a pin', () => {
    const note = riderNote(home({ km: BLANK_ADDRESS, phone: undefined, lat: undefined, lng: undefined }));
    expect(note).toContain('House #12E0, St. 315');
    expect(note).toContain('សម្គាល់: Near Toul Tompoung market');
    expect(note).not.toContain('📞');
    expect(note).toContain('https://www.google.com/maps/search/?api=1&query=House%20%2312E0');
  });

  it('has an English version for visitors', () => {
    expect(englishNote(home())).toBe(
      [
        '📍 House Address',
        'House #12E0, St. 315, Phum Boeng Kak, Sangkat Boeng Keng Kang, Khan Chamkar Mon, Phnom Penh',
        'Landmark: Near Toul Tompoung market',
        '🗺 Map: https://www.google.com/maps/search/?api=1&query=11.5564,104.9282',
        '📞 Contact: +855 12 345 678 (Kosal)',
      ].join('\n'),
    );
  });
});

describe('map links', () => {
  it('points at the exact spot when there is a pin', () => {
    const links = mapLinks(home());
    expect(links.google).toBe('https://www.google.com/maps/search/?api=1&query=11.5564,104.9282');
    expect(links.apple).toBe('https://maps.apple.com/?ll=11.5564,104.9282&q=Home');
    expect(links.directions).toBe('https://www.google.com/maps/dir/?api=1&destination=11.5564,104.9282');
  });

  it('searches for the written address when there is no pin', () => {
    const links = mapLinks(home({ lat: undefined, lng: undefined }));
    expect(links.google).toContain('query=House%20%2312E0%2C%20St.%20315');
    expect(links.apple.startsWith('https://maps.apple.com/?q=')).toBe(true);
  });

  it('knows what a pin is', () => {
    expect(hasPin({ lat: 0, lng: 0 })).toBe(true);
    expect(hasPin({ lat: 11.5 })).toBe(false);
    expect(hasPin({ lat: Number.NaN, lng: 104 })).toBe(false);
  });

  it('flags a point outside Cambodia (usually latitude and longitude the wrong way round)', () => {
    expect(outsideCambodia(11.5564, 104.9282)).toBe(false);
    expect(outsideCambodia(104.9282, 11.5564)).toBe(true);
    expect(outsideCambodia(48.85, 2.35)).toBe(true);
  });
});

describe('pasted coordinates', () => {
  it.each([
    ['11.5564, 104.9282', { lat: 11.5564, lng: 104.9282 }],
    ['11.5564 104.9282', { lat: 11.5564, lng: 104.9282 }],
    ['https://www.google.com/maps/place/Home/@11.556400,104.928200,17z/data=!3m1', { lat: 11.5564, lng: 104.9282 }],
    ['https://www.google.com/maps/place/X/data=!4m6!3d11.5564!4d104.9282', { lat: 11.5564, lng: 104.9282 }],
    ['https://www.google.com/maps?q=11.5564,104.9282', { lat: 11.5564, lng: 104.9282 }],
    ['https://maps.apple.com/?ll=11.5564%2C104.9282&q=Home', { lat: 11.5564, lng: 104.9282 }],
    ['geo:11.5564,104.9282', { lat: 11.5564, lng: 104.9282 }],
    ['-33.8688, 151.2093', { lat: -33.8688, lng: 151.2093 }],
  ])('reads %s', (input, expected) => {
    expect(parseCoordinates(input)).toEqual(expected);
  });

  it.each(['', 'near the market', 'https://maps.app.goo.gl/abc123', '95.0, 104.9', '11.5, 200.1', '%E0%A4%A'])('finds no point in %j', (input) => {
    expect(parseCoordinates(input)).toBeNull();
  });
});

describe('phone numbers', () => {
  it.each([
    ['012 345 678', '+855 12 345 678'],
    ['012345678', '+855 12 345 678'],
    ['+855 12 345 678', '+855 12 345 678'],
    ['855-12-345-678', '+855 12 345 678'],
    ['096 123 4567', '+855 96 123 4567'],
    ['023 723 840', '+855 23 723 840'],
  ])('writes %s as %s', (input, expected) => {
    expect(formatPhone(input)).toBe(expected);
  });

  it('leaves service numbers and foreign numbers as typed', () => {
    expect(formatPhone('119')).toBe('119');
    expect(formatPhone('+1 415 555 0100')).toBe('+1 415 555 0100');
    expect(formatPhone('')).toBe('');
    expect(formatPhone(undefined)).toBe('');
  });
});

describe('share links', () => {
  it('keeps the Wi-Fi password and (unless allowed) the phone off a link', () => {
    const l = home({ wifiName: 'Home5G', wifiPassword: 'secret-pass' });
    const withoutPhone = toShared(l, false);
    expect(withoutPhone).not.toHaveProperty('wifiPassword');
    expect(withoutPhone).not.toHaveProperty('phone');
    expect(JSON.stringify(withoutPhone)).not.toContain('secret-pass');
    expect(riderNote(withoutPhone)).not.toContain('📞');
    expect(toShared(l, true).phone).toBe('012 345 678');
    expect(riderNote(toShared(l, true))).toContain('📞');
  });

  it('builds a short address from the app origin', () => {
    expect(shareUrl('https://family.example.com/', 'aB3dE5gH7k')).toBe('https://family.example.com/s/aB3dE5gH7k');
  });

  it('counts the hours left, and nothing for a link that never ends or has ended', () => {
    const now = Date.parse('2026-10-16T00:00:00Z');
    expect(shareExpiresIn('2026-10-16T05:30:00Z', now)).toEqual({ hours: 6 });
    expect(shareExpiresIn('2026-10-15T23:00:00Z', now)).toBeNull();
    expect(shareExpiresIn(null, now)).toBeNull();
  });

  it('writes the text a Wi-Fi QR code carries, escaping what the format reserves', () => {
    expect(wifiQrText('Home5G', 'secret')).toBe('WIFI:T:WPA;S:Home5G;P:secret;;');
    expect(wifiQrText('My;Net', 'a,b:c"d\\e')).toBe('WIFI:T:WPA;S:My\\;Net;P:a\\,b\\:c\\"d\\\\e;;');
    expect(wifiQrText('Open', '')).toBe('WIFI:T:nopass;S:Open;;');
  });
});
