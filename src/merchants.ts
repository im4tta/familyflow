/**
 * Brand marks for well-known merchants, drawn as a letter in the brand's colour on a dark disc (like the payments
 * list in the fintech reference). No logos are bundled: just the initial and colour people recognise. Matching is on
 * whole words of the expense title, so "Grab ride" and "GRAB*TAXI" both find Grab.
 */

interface MerchantMark {
  /** One or two characters shown in the disc. */
  glyph: string;
  /** Glyph colour. */
  color: string;
  /** Disc colour (dark by default, like the reference). */
  bg?: string;
}

// Order matters only where names overlap (more specific first).
const BRANDS: [RegExp, MerchantMark][] = [
  [/\bnetflix\b/i, { glyph: 'N', color: '#E50914' }],
  [/\bspotify\b/i, { glyph: '♫', color: '#1DB954' }],
  [/\byoutube\b/i, { glyph: '▶', color: '#FF0000' }],
  [/\b(apple|icloud|itunes)\b/i, { glyph: '', color: '#FFFFFF' }],
  [/\bgoogle\b/i, { glyph: 'G', color: '#4285F4' }],
  [/\b(chatgpt|openai)\b/i, { glyph: '✺', color: '#FFFFFF' }],
  [/\b(anthropic|claude)\b/i, { glyph: '✳', color: '#D97757' }],
  [/\bmc ?donald'?s?\b/i, { glyph: 'M', color: '#FFC72C', bg: '#DA291C' }],
  [/\bkfc\b/i, { glyph: 'K', color: '#FFFFFF', bg: '#E4002B' }],
  [/\bburger king\b/i, { glyph: 'BK', color: '#FF8732' }],
  [/\bstarbucks\b/i, { glyph: '★', color: '#FFFFFF', bg: '#00704A' }],
  [/\bamazon caf/i, { glyph: 'A', color: '#E9C46A', bg: '#3E2723' }],
  [/\bbrown\b/i, { glyph: 'B', color: '#F4E3C3', bg: '#6B4226' }],
  [/\bkoi\b/i, { glyph: 'K', color: '#F2C14E' }],
  [/\bchatime\b/i, { glyph: 'C', color: '#FFFFFF', bg: '#7B2D8B' }],
  [/\bfoodpanda\b/i, { glyph: 'f', color: '#FFFFFF', bg: '#D70F64' }],
  [/\bnham ?24\b/i, { glyph: '24', color: '#FFFFFF', bg: '#E53935' }],
  [/\bgrab\b/i, { glyph: 'G', color: '#FFFFFF', bg: '#00B14F' }],
  [/\bpass ?app\b/i, { glyph: 'P', color: '#FFFFFF', bg: '#1B75BB' }],
  [/\b(lucky|lucky supermarket)\b/i, { glyph: 'L', color: '#FFFFFF', bg: '#E2231A' }],
  [/\baeon\b/i, { glyph: 'Æ', color: '#FFFFFF', bg: '#B60081' }],
  [/\bchip ?mong\b/i, { glyph: 'CM', color: '#FFFFFF', bg: '#1E4E9C' }],
  [/\bmakro\b/i, { glyph: 'm', color: '#FFFFFF', bg: '#E31E24' }],
  [/\b(7-?eleven|7 eleven)\b/i, { glyph: '7', color: '#F58220', bg: '#00704A' }],
  [/\bcell ?card\b/i, { glyph: 'C', color: '#FFFFFF', bg: '#F7941D' }],
  [/\bsmart\b/i, { glyph: 'S', color: '#FFFFFF', bg: '#2BB24C' }],
  [/\bmetfone\b/i, { glyph: 'M', color: '#FFFFFF', bg: '#EE2D24' }],
  [/\b(total|totalenergies)\b/i, { glyph: 'T', color: '#ED0000' }],
  [/\bcaltex\b/i, { glyph: '★', color: '#E1251B' }],
  [/\b(tela|kampuchea tela)\b/i, { glyph: 'T', color: '#FFFFFF', bg: '#0055A5' }],
  [/\bptt\b/i, { glyph: 'P', color: '#FFFFFF', bg: '#1C4C9C' }],
  [/\bsokimex\b/i, { glyph: 'S', color: '#FFD200', bg: '#0A3D91' }],
  [/\b(edc|electricit[eé] du cambodge)\b/i, { glyph: 'E', color: '#1B1730', bg: '#FFC93C' }],
  [/\bppwsa\b/i, { glyph: 'W', color: '#FFFFFF', bg: '#0A7BC2' }],
  [/\btesla\b/i, { glyph: 'T', color: '#E31937' }],
  [/\b(agoda|booking\.com)\b/i, { glyph: 'B', color: '#FFFFFF', bg: '#003580' }],
  [/\bairbnb\b/i, { glyph: 'A', color: '#FFFFFF', bg: '#FF5A5F' }],
  [/\b(lazada|shopee)\b/i, { glyph: 'S', color: '#FFFFFF', bg: '#F05D23' }],
];

export const merchantMark = (title: string): MerchantMark | null => BRANDS.find(([re]) => re.test(title))?.[1] ?? null;
