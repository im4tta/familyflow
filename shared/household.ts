/**
 * The household's places (home, grandparents' house, the office) written in Khmer and English, and what to say with them:
 * the note a delivery rider can read, the English address, map links, a phone number in one format. Pure functions: the
 * bot, the share page and the app all produce the same words from the same record.
 */

type AddressLang = 'km' | 'en';

/** An address as Cambodians say it: house, street, phum (village), sangkat (commune), khan (district), province, and a landmark. */
export interface Address {
  houseNo: string;
  street: string;
  village: string;
  commune: string;
  district: string;
  province: string;
  landmark: string;
}

export const BLANK_ADDRESS: Address = { houseNo: '', street: '', village: '', commune: '', district: '', province: '', landmark: '' };

export interface HouseholdLocation {
  id: string;
  /** What it is called, in the words of the family: "Home", "Grandma's house". */
  label: string;
  /** The place the bot and the Home card show first. Exactly one location is primary. */
  primary: boolean;
  km: Address;
  en: Address;
  lat?: number;
  lng?: number;
  /** Who a rider should call, and who it is. */
  phone?: string;
  contactName?: string;
  /** Extra directions in each language: "Press the bell twice", "Gate is blue". */
  noteKm?: string;
  noteEn?: string;
  /** For guests (never put on a share link). */
  wifiName?: string;
  wifiPassword?: string;
}

export type ContactKind = 'family' | 'doctor' | 'neighbour' | 'school' | 'other';

export interface HouseholdContact {
  id: string;
  name: string;
  nameKm?: string;
  kind: ContactKind;
  phone: string;
  note?: string;
}

/** What a share link shows: the place without the Wi-Fi, and the phone only when the person who made the link allowed it. */
export type SharedLocation = Omit<HouseholdLocation, 'id' | 'wifiName' | 'wifiPassword'>;

export interface HouseholdShare {
  token: string;
  locationId: string;
  includePhone: boolean;
  /** ISO time, or null for "until I stop it". */
  expiresAt: string | null;
  createdAt: string;
}

/** The national emergency numbers of Cambodia (police, fire, ambulance). Shown first; the family adds their own. */
export const NATIONAL_EMERGENCY = [
  { id: 'police', phone: '117', km: 'ប៉ូលិស', en: 'Police' },
  { id: 'fire', phone: '118', km: 'ពន្លត់អគ្គិភ័យ', en: 'Fire brigade' },
  { id: 'ambulance', phone: '119', km: 'រថយន្តសង្គ្រោះបន្ទាន់', en: 'Ambulance' },
] as const;

// ---------- reading what people type ----------

const clean = (v: string | undefined | null) => (v ?? '').replace(/\s+/g, ' ').trim();

export const hasAddress = (a: Address): boolean => [a.houseNo, a.street, a.village, a.commune, a.district, a.province].some((v) => clean(v));

export const hasPin = (l: Pick<HouseholdLocation, 'lat' | 'lng'>): l is { lat: number; lng: number } =>
  typeof l.lat === 'number' && typeof l.lng === 'number' && Number.isFinite(l.lat) && Number.isFinite(l.lng);

/** True when a point is nowhere near Cambodia: usually a latitude and longitude typed the wrong way round. */
export const outsideCambodia = (lat: number, lng: number): boolean => lat < 9.9 || lat > 14.8 || lng < 102.2 || lng > 107.7;

const inRange = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const point = (a: string, b: string): { lat: number; lng: number } | null => {
  const lat = Number(a);
  const lng = Number(b);
  return Number.isFinite(lat) && Number.isFinite(lng) && inRange(lat, lng) ? { lat, lng } : null;
};

const NUM = String.raw`-?\d{1,3}(?:\.\d+)?`;

/**
 * A point from whatever a person pastes: "11.5564, 104.9282", a Google Maps link (.../@11.5564,104.9282,17z, ...!3d11.5564!4d104.9282,
 * ...?q=11.5564,104.9282) or a geo: link. Null when there is no point in it (a short link such as maps.app.goo.gl has to be opened first).
 */
export const parseCoordinates = (input: string): { lat: number; lng: number } | null => {
  let s = input.trim();
  try {
    s = decodeURIComponent(s.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'));
  } catch {
    // Not valid percent-encoding (a stray byte): the text is read as it is.
  }
  const patterns = [
    new RegExp(`!3d(${NUM})!4d(${NUM})`),
    new RegExp(`@(${NUM}),(${NUM})`),
    new RegExp(`[?&](?:q|query|ll|destination|center)=(${NUM}),\\s*(${NUM})`),
    new RegExp(`^geo:(${NUM}),(${NUM})`),
    new RegExp(`^(${NUM})\\s*[,;\\s]\\s*(${NUM})$`),
  ];
  for (const p of patterns) {
    const m = p.exec(s);
    const found = m && point(m[1], m[2]);
    if (found) return found;
  }
  return null;
};

/** Six decimals is about 10 cm. */
export const formatCoordinates = (lat: number, lng: number): string => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

/**
 * A Cambodian phone number in one readable shape: "012 345 678" and "+855 12 345 678" both become "+855 12 345 678".
 * Short service numbers (117, 119) and anything that does not look like a Cambodian number are left as typed.
 */
export const formatPhone = (input: string | undefined | null): string => {
  const raw = clean(input);
  if (!raw) return '';
  const digits = raw.replace(/[^\d+]/g, '');
  let national = '';
  if (/^\+855\d{8,9}$/.test(digits)) national = digits.slice(4);
  else if (/^855\d{8,9}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{8,9}$/.test(digits)) national = digits.slice(1);
  else return raw;
  return `+855 ${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5)}`.trim();
};

// ---------- writing an address ----------

const isCapital = (a: Address): boolean =>
  /phnom\s*penh|ភ្នំពេញ/i.test(a.province) || /^(khan|ខណ្ឌ)/i.test(clean(a.district)) || /^(sangkat|សង្កាត់)/i.test(clean(a.commune));

const startsWith = (value: string, prefixes: string[]) => prefixes.some((p) => value.toLowerCase().startsWith(p));
const strip = (value: string, pattern: RegExp) => value.replace(pattern, '').trim();
const isNumber = (v: string) => /^[\d០-៩]+[A-Za-z]{0,2}$/.test(v);

/** The parts of an address, each with its Khmer word in front ("សង្កាត់ បឹងកេងកង"), skipping what is empty. */
const khmerParts = (a: Address): string[] => {
  const capital = isCapital(a);
  const house = clean(a.houseNo);
  const street = clean(a.street);
  const village = clean(a.village);
  const commune = clean(a.commune);
  const district = clean(a.district);
  const province = clean(a.province);
  return [
    house && (startsWith(house, ['ផ្ទះ']) ? house : `ផ្ទះលេខ ${house}`),
    street && (startsWith(street, ['ផ្លូវ', 'វិថី', 'មហាវិថី']) ? street : isNumber(street) ? `ផ្លូវលេខ ${street}` : `ផ្លូវ ${street}`),
    village && (startsWith(village, ['ភូមិ']) ? village : `ភូមិ ${village}`),
    commune && (startsWith(commune, ['សង្កាត់', 'ឃុំ']) ? commune : `${capital ? 'សង្កាត់' : 'ឃុំ'} ${commune}`),
    district && (startsWith(district, ['ខណ្ឌ', 'ស្រុក', 'ក្រុង']) ? district : `${capital ? 'ខណ្ឌ' : 'ស្រុក'} ${district}`),
    province && (startsWith(province, ['រាជធានី', 'ខេត្ត']) ? province : `${capital ? 'រាជធានី' : 'ខេត្ត'}${province}`),
  ].filter(Boolean) as string[];
};

const englishParts = (a: Address): string[] => {
  const capital = isCapital(a);
  const house = clean(a.houseNo);
  const street = clean(a.street);
  const village = clean(a.village);
  const commune = clean(a.commune);
  const district = clean(a.district);
  const province = clean(a.province);
  return [
    house && `House #${strip(house, /^(house|no\.?|#)\s*#?/i)}`,
    street && (isNumber(street) ? `St. ${street}` : street),
    village && `Phum ${strip(village, /^(phum|village|vil\.?)\s+/i)}`,
    commune && (/^krong\b/i.test(commune) ? commune : `${capital ? 'Sangkat' : 'Khum'} ${strip(commune, /^(sangkat|sk\.?|khum|commune)\s+/i)}`),
    district && (/^krong\b/i.test(district) ? district : `${capital ? 'Khan' : 'Srok'} ${strip(district, /^(khan|srok|district)\s+/i)}`),
    province && (capital || /\b(province|city)$/i.test(province) ? province : `${province} Province`),
  ].filter(Boolean) as string[];
};

/** One line, the way it is said: "ផ្ទះលេខ 12, ផ្លូវលេខ 315, សង្កាត់ បឹងកេងកង, ខណ្ឌ ចំការមន". */
export const addressLine = (a: Address, lang: AddressLang): string => (lang === 'km' ? khmerParts(a) : englishParts(a)).join(', ');

/** The address in the wanted language, or the other one when that is the only one written. */
export const addressLineFor = (l: Pick<HouseholdLocation, 'km' | 'en'>, lang: AddressLang): string => {
  const other: AddressLang = lang === 'km' ? 'en' : 'km';
  return (hasAddress(l[lang]) ? addressLine(l[lang], lang) : hasAddress(l[other]) ? addressLine(l[other], other) : '') || '';
};

export const landmarkFor = (l: Pick<HouseholdLocation, 'km' | 'en'>, lang: AddressLang): string =>
  clean(l[lang].landmark) || clean(l[lang === 'km' ? 'en' : 'km'].landmark);

// ---------- map links ----------

interface MapLinks {
  google: string;
  apple: string;
  directions: string;
}

/**
 * Links that open the place in a maps app. With a pin they point at the exact spot; without one they search for the
 * address, which is only as good as the map's idea of Cambodian addresses.
 */
export const mapLinks = (l: Pick<HouseholdLocation, 'km' | 'en' | 'lat' | 'lng' | 'label'>): MapLinks => {
  const text = addressLine(l.en, 'en') || addressLine(l.km, 'km') || l.label;
  if (hasPin(l)) {
    const at = `${l.lat},${l.lng}`;
    return {
      google: `https://www.google.com/maps/search/?api=1&query=${at}`,
      apple: `https://maps.apple.com/?ll=${at}&q=${encodeURIComponent(l.label || 'Home')}`,
      directions: `https://www.google.com/maps/dir/?api=1&destination=${at}`,
    };
  }
  const q = encodeURIComponent(text);
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
    apple: `https://maps.apple.com/?q=${q}`,
    directions: `https://www.google.com/maps/dir/?api=1&destination=${q}`,
  };
};

// ---------- the notes ----------

const titleKm = (l: Pick<HouseholdLocation, 'primary' | 'label'>) => (l.primary ? '📍 អាសយដ្ឋានផ្ទះ / House Address' : `📍 ${l.label}`);
const titleEn = (l: Pick<HouseholdLocation, 'primary' | 'label'>) => (l.primary ? '📍 House Address' : `📍 ${l.label}`);

const contactLine = (l: Pick<HouseholdLocation, 'phone' | 'contactName'>) => {
  const phone = formatPhone(l.phone);
  return phone && [phone, clean(l.contactName) && `(${clean(l.contactName)})`].filter(Boolean).join(' ');
};

/**
 * The note for a delivery rider, in Khmer, ready to paste into Grab, Foodpanda, Nham24 or PassApp:
 *
 *   📍 អាសយដ្ឋានផ្ទះ / House Address
 *   ផ្ទះលេខ 12, ផ្លូវលេខ 315, សង្កាត់ បឹងកេងកង, ខណ្ឌ ចំការមន
 *   សម្គាល់: ជិតផ្សារ…
 *   🗺 ផែនទី: https://www.google.com/maps/search/?api=1&query=11.55,104.92
 *   📞 លេខទាក់ទង: +855 12 345 678
 */
export const riderNote = (l: HouseholdLocation | SharedLocation): string => {
  const line = addressLineFor(l, 'km');
  const landmark = landmarkFor(l, 'km');
  const extra = clean(l.noteKm) || clean(l.noteEn);
  const contact = contactLine(l);
  return [titleKm(l), line, landmark && `សម្គាល់: ${landmark}`, extra && `📝 ${extra}`, `🗺 ផែនទី: ${mapLinks(l).google}`, contact && `📞 លេខទាក់ទង: ${contact}`]
    .filter(Boolean)
    .join('\n');
};

/** The same note in English, for visitors, couriers who read English, and forms that want the full address. */
export const englishNote = (l: HouseholdLocation | SharedLocation): string => {
  const line = addressLineFor(l, 'en');
  const landmark = landmarkFor(l, 'en');
  const extra = clean(l.noteEn) || clean(l.noteKm);
  const contact = contactLine(l);
  return [titleEn(l), line, landmark && `Landmark: ${landmark}`, extra && `Note: ${extra}`, `🗺 Map: ${mapLinks(l).google}`, contact && `📞 Contact: ${contact}`]
    .filter(Boolean)
    .join('\n');
};

/** The text a Wi-Fi QR code carries, which phones read as "join this network". */
export const wifiQrText = (name: string, password: string): string => {
  const esc = (v: string) => v.replace(/([\\;,:"])/g, '\\$1');
  return `WIFI:T:${password ? 'WPA' : 'nopass'};S:${esc(name)};${password ? `P:${esc(password)};` : ''};`;
};

export const shareUrl = (origin: string, token: string): string => `${origin.replace(/\/+$/, '')}/s/${token}`;

/** The part of a location that may leave the family on a share link. */
export const toShared = (l: HouseholdLocation, includePhone: boolean): SharedLocation => ({
  label: l.label,
  primary: l.primary,
  km: l.km,
  en: l.en,
  lat: l.lat,
  lng: l.lng,
  noteKm: l.noteKm,
  noteEn: l.noteEn,
  ...(includePhone ? { phone: l.phone, contactName: l.contactName } : {}),
});

/** Hours left on a share ("23 h", "6 d"), or null for a link that never expires or has expired. */
export const shareExpiresIn = (expiresAt: string | null, now = Date.now()): { hours: number } | null => {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  return ms > 0 ? { hours: Math.ceil(ms / 3_600_000) } : null;
};
