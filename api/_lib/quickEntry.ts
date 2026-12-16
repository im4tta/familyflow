import { rielToUsd } from '../../shared/constants.js';
import type { ExpenseCategory } from '../../shared/types.js';

/**
 * "Quick mode": simple spending messages ("coffee 2.50", "សាំង 80000 រៀល", "lunch 4.5 at Lucky") are understood without any
 * AI, so they work for free and even when the AI is busy. Anything less clear-cut (dates, several numbers, words that
 * don't name a kind of spending) is left to the AI.
 */

export interface QuickExpense {
  title: string;
  /** Always in US dollars, like every amount the app stores. */
  amountUsd: number;
  currency: 'USD' | 'KHR';
  /** The amount as typed, in its own currency. */
  amount: number;
  category: ExpenseCategory;
  location?: string;
}

// Checked in order: the first match wins (milk is Childcare before anything else sees "ទឹក").
const KEYWORDS: [ExpenseCategory, RegExp][] = [
  ['Childcare', /\b(diapers?|milk|formula|nanny|babysitter|tuition|school|baby)\b|កន្ទប|ទឹកដោះគោ|សាលា|មើលក្មេង/i],
  ['Medical', /\b(doctor|clinic|hospital|pharmacy|medicine|meds|vaccine|dentist|checkup)\b|ពេទ្យ|ថ្នាំ|ឱសថ|ពិនិត្យសុខភាព/i],
  // Gasoline for the car or motorbike is Fuel; Gas is cooking gas (LPG).
  ['Fuel', /\b(fuel|petrol|gasoline|diesel)\b|សាំង|ប្រេងឥន្ធនៈ|ម៉ាស៊ូត/i],
  ['Gas', /\b(gas|lpg|cooking gas)\b|ហ្គាស/i],
  ['Electricity', /\b(electric|electricity|edc)\b|ថ្លៃភ្លើង|អគ្គិសនី/i],
  ['Water', /\b(water bill|ppwsa)\b|ថ្លៃទឹក/i],
  ['Bills', /\b(phone|internet|wifi|rent|top ?up|cellcard|smart|metfone|netflix|spotify|youtube)\b|ទូរស័ព្ទ|អ៊ីនធឺណិត|ថ្លៃផ្ទះ|កាត/i],
  ['Travel', /\b(grab|taxi|tuk ?tuk|tuk|passapp|bus|flight|hotel|ticket|parking)\b|ឡានក្រុង|សណ្ឋាគារ|សំបុត្រ/i],
  ['Clothes', /\b(clothes|shirt|shoes|dress|pants|jacket)\b|ខោអាវ|ស្បែកជើង|អាវ/i],
  ['Toys', /\b(toys?|lego)\b|ប្រដាប់ក្មេងលេង|តុក្កតា/i],
  [
    'Food',
    /\b(coffee|cafe|café|latte|tea|juice|lunch|dinner|breakfast|brunch|food|meal|snack|rice|noodles?|soup|bread|fruit|pizza|burger|kfc|starbucks|amazon|brown|grocer(y|ies)|supermarket|market|lucky|aeon|chip mong)\b|កាហ្វេ|បាយ|អាហារ|ម្ហូប|គុយទាវ|នំ|ផ្លែឈើ|ផ្សារ/i,
  ],
  ['Shopping', /\b(shopping|mall|amazon\.com|lazada|shopee)\b|ទិញឥវ៉ាន់/i],
];

// Words that mean the message is about a date or something other than a plain purchase: the AI handles those.
const NOT_QUICK =
  /\b(yesterday|tomorrow|today|ago|last|next|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|every|monthly|weekly|delete|remove|change|edit|undo|how|what|when|why|kg|cm|fever|°)\b|ម្សិលមិញ|ថ្ងៃស្អែក|ថ្ងៃនេះ|ខែ|រៀងរាល់|លុប|កែ|ប៉ុន្មាន|គីឡូ|ក្តៅខ្លួន|\?/i;

const USD = /^(\$|usd|dollars?|ដុល្លារ)$/i;
const KHR = /^(៛|r|riel|riels|khr|រៀល)$/i;

/** Khmer digits (០-៩) count as digits too. */
export const westernDigits = (raw: string) => raw.trim().replace(/[០-៩]/g, (d) => String(d.charCodeAt(0) - 0x17e0));

export const parseQuickExpense = (raw: string): QuickExpense | null => {
  const text = westernDigits(raw).replace(/\s+/g, ' ');
  if (!text || text.length > 80 || text.startsWith('/') || NOT_QUICK.test(text)) return null;

  // Split "$2.50", "2.50$", "80000៛", "20k" into number and currency tokens.
  const tokens = text
    .replace(/(\$|៛)(?=\d)/g, '$1 ')
    .replace(/(\d)(\$|៛|រៀល|riel|usd|khr)/gi, '$1 $2')
    .split(' ');
  const numbers = tokens.map((t, i) => ({ t, i })).filter(({ t }) => /^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?k?$/i.test(t));
  if (numbers.length !== 1) return null;
  const { t: token, i: at } = numbers[0];

  let currency: 'USD' | 'KHR' | null = null;
  const words: string[] = [];
  tokens.forEach((t, i) => {
    if (i === at) return;
    if (USD.test(t)) currency = 'USD';
    else if (KHR.test(t)) currency = 'KHR';
    else words.push(t);
  });

  const thousands = /k$/i.test(token);
  let amount = Number(token.replace(/,/g, '').replace(/k$/i, ''));
  if (thousands) amount *= 1000;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  // No currency given: a big round number is riel (nobody pays $15000 for lunch), anything else dollars.
  currency ??= thousands || amount >= 1000 ? 'KHR' : 'USD';

  const phrase = words.join(' ').trim();
  const [titlePart, location] = phrase.split(/\s+(?:at|@|នៅ)\s+/i);
  const title = (titlePart || location || '').trim();
  if (!title || title.split(' ').length > 6) return null;

  const category = KEYWORDS.find(([, re]) => re.test(phrase))?.[0];
  if (!category) return null;

  const amountUsd = currency === 'KHR' ? rielToUsd(amount) : Math.round(amount * 100) / 100;
  if (amountUsd <= 0 || amountUsd > 5000) return null;
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    amount,
    amountUsd,
    currency,
    category,
    location: location?.trim() || undefined,
  };
};

export interface QuickGrowth {
  heightCm: number;
  weightKg: number;
  headCm?: number;
  /** Text left after the measurements, used to find which child it is ("Vichea"). */
  who: string;
}

const NUMBER = String.raw`(\d{1,3}(?:[.,]\d{1,2})?)`;
const HEIGHT = new RegExp(String.raw`${NUMBER}\s*(?:cm|សង់ទីម៉ែត្រ|ស\.?ម\.?)`, 'i');
const WEIGHT = new RegExp(String.raw`${NUMBER}\s*(?:kg|kgs|គីឡូ(?:ក្រាម)?|គ\.?ក\.?)`, 'i');
const HEAD = new RegExp(String.raw`(?:head|ក្បាល)\D{0,12}${NUMBER}\s*(?:cm|សង់ទីម៉ែត្រ)?`, 'i');

/** "Vichea 88cm 12.4kg" (optionally "head 47cm"): a growth measurement. Needs both height and weight; else the AI decides. */
export const parseQuickGrowth = (raw: string): QuickGrowth | null => {
  const text = westernDigits(raw).replace(/\s+/g, ' ');
  if (!text || text.length > 80 || text.startsWith('/') || /\?|\$|៛|riel|រៀល/i.test(text)) return null;
  const head = HEAD.exec(text);
  const rest = head ? text.replace(head[0], ' ') : text;
  const height = HEIGHT.exec(rest);
  const weight = WEIGHT.exec(rest);
  if (!height || !weight) return null;
  const num = (s: string) => Number(s.replace(',', '.'));
  const heightCm = num(height[1]);
  const weightKg = num(weight[1]);
  const headCm = head ? num(head[1]) : undefined;
  if (heightCm < 30 || heightCm > 200 || weightKg < 1 || weightKg > 150 || (headCm !== undefined && (headCm < 25 || headCm > 65))) return null;
  const who = rest
    .replace(height[0], ' ')
    .replace(weight[0], ' ')
    .replace(/\b(is|height|weight|tall|now|and)\b|កម្ពស់|ទម្ងន់|និង/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (who.split(' ').length > 3) return null;
  return { heightCm, weightKg, headCm, who };
};

/**
 * An amount typed on its own, as the answer to "how much?": "12.5", "$12.5", "50000៛", "50k", "៥០០០០". The currency rule
 * is the quick entry's: without a currency, 1000 or more (or a k) is riel.
 */
export const parseAmount = (raw: string): { amount: number; amountUsd: number; currency: 'USD' | 'KHR' } | null => {
  const text = westernDigits(raw).replace(/\s+/g, '');
  const m = /^(\$|usd|៛)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(k)?(\$|usd|dollars?|ដុល្លារ|៛|r|riels?|khr|រៀល)?$/i.exec(text);
  if (!m) return null;
  const [, before, number, k, after] = m;
  const unit = `${before ?? ''}${after ?? ''}`;
  if (before && after) return null;
  let amount = Number(number.replace(/,/g, ''));
  if (k) amount *= 1000;
  const currency = unit ? (KHR.test(unit) ? 'KHR' : 'USD') : k || amount >= 1000 ? 'KHR' : 'USD';
  const amountUsd = currency === 'KHR' ? rielToUsd(amount) : Math.round(amount * 100) / 100;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 100_000) return null;
  return { amount, amountUsd, currency };
};

/** A measurement typed on its own ("88", "12,4 kg", "៣៥ លីត្រ"); the unit, if any, is ignored. */
export const parseNumber = (raw: string): number | null => {
  const m = /^(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:cm|kg|kgs|l|litres?|liters?|លីត្រ|សង់ទីម៉ែត្រ|គីឡូ(?:ក្រាម)?)?$/i.exec(westernDigits(raw));
  return m ? Number(m[1].replace(',', '.')) : null;
};
