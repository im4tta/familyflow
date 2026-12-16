/**
 * Khmer dates in browsers that have no Khmer locale data.
 *
 * Chrome (desktop and Android) ships without Khmer date data: asked for 'km', it falls back to English ("Dec 27, 2026") or, on a phone
 * set to Khmer, to the bare ICU root ("2026 M12 27"). Safari and Node have it ("27 ធ្នូ 2026"). Where it is missing, this puts in what
 * Khmer ICU would give for the options the app uses: day, month name, year (or 27/12/2026 for numeric months), a weekday in front, and
 * the time as "3:05 PM". Every other locale, and browsers that do have Khmer, are left alone.
 */

const MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const MONTHS_NARROW = ['ម', 'ក', 'ម', 'ម', 'ឧ', 'ម', 'ក', 'ស', 'ក', 'ត', 'វ', 'ធ'];
// Monday has two spellings in Khmer ICU: ចន្ទ on its own, ច័ន្ទ in front of a date.
const WEEKDAYS = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const WEEKDAYS_IN_DATE = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const WEEKDAYS_SHORT = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហ', 'សុក្រ', 'សៅរ៍'];
const WEEKDAYS_NARROW = ['អ', 'ច', 'អ', 'ព', 'ព', 'ស', 'ស'];
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Opts = Intl.DateTimeFormatOptions;
type Part = Intl.DateTimeFormatPart;
/**
 * Which fields are filled in when they are not asked for, as in the spec: Intl.DateTimeFormat ('any': a date when nothing is asked),
 * toLocaleDateString ('date': a date unless one is asked), toLocaleTimeString ('time') and toLocaleString ('all': both when nothing is).
 */
type Defaults = 'any' | 'date' | 'time' | 'all';

const DATE_FIELDS = ['weekday', 'era', 'year', 'month', 'day'] as const;
const TIME_FIELDS = ['dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'] as const;

const STYLE_DATE: Record<string, Opts> = {
  full: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  short: { day: 'numeric', month: 'numeric', year: '2-digit' },
};
const STYLE_TIME: Record<string, Opts> = {
  full: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  long: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  medium: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  short: { hour: 'numeric', minute: '2-digit' },
};

/** The options with the styles spelled out and the defaults filled in. */
const resolve = (o: Opts, defaults: Defaults): Opts => {
  const { dateStyle, timeStyle, ...rest } = o;
  const out: Opts = { ...rest, ...(dateStyle ? STYLE_DATE[dateStyle] : {}), ...(timeStyle ? STYLE_TIME[timeStyle] : {}) };
  const hasDate = DATE_FIELDS.some((f) => out[f] !== undefined);
  const hasTime = TIME_FIELDS.some((f) => out[f] !== undefined);
  const needDate = !hasDate && (defaults === 'date' || ((defaults === 'any' || defaults === 'all') && !hasTime));
  const needTime = !hasTime && (defaults === 'time' || (defaults === 'all' && !hasDate));
  if (needDate) Object.assign(out, { year: 'numeric', month: 'numeric', day: 'numeric' });
  if (needTime) Object.assign(out, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return out;
};

const lit = (value: string): Part => ({ type: 'literal', value });

/** The parts of a date in Khmer, as Khmer ICU would give them. */
export const khmerDateParts = (date: Date, options: Opts = {}, defaults: Defaults = 'any'): Part[] => {
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid time value');
  const o = resolve(options, defaults);
  const timeZone = o.timeZone;
  const pick = (opts: Opts) => new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).formatToParts(date);
  const value = (parts: Part[], type: Part['type']) => parts.find((p) => p.type === type)?.value ?? '';

  const out: Part[] = [];
  const add = (p: Part) => {
    if (out.length) out.push(lit(' '));
    out.push(p);
  };
  const ref = pick({ weekday: 'short', month: 'numeric' });
  const monthIndex = Number(value(ref, 'month')) - 1;
  const weekdayIndex = EN_WEEKDAYS.indexOf(value(ref, 'weekday'));

  if (o.weekday) {
    const alone = !Object.entries(o).some(([k, v]) => k !== 'weekday' && v !== undefined && (DATE_FIELDS as readonly string[]).includes(k));
    const names = o.weekday === 'narrow' ? WEEKDAYS_NARROW : o.weekday === 'short' ? WEEKDAYS_SHORT : alone ? WEEKDAYS : WEEKDAYS_IN_DATE;
    add({ type: 'weekday', value: names[weekdayIndex] });
  }
  const numbers = pick({ day: o.day, month: o.month === 'numeric' || o.month === '2-digit' ? o.month : undefined, year: o.year });
  if (o.month === 'numeric' || o.month === '2-digit') {
    // Numbers only: 27/12/2026.
    const fields = (['day', 'month', 'year'] as const).filter((f) => o[f]);
    if (fields.length) {
      if (out.length) out.push(lit(' '));
      fields.forEach((f, i) => {
        if (i) out.push(lit('/'));
        out.push({ type: f, value: value(numbers, f) });
      });
    }
  } else {
    if (o.day) add({ type: 'day', value: value(numbers, 'day') });
    if (o.month) add({ type: 'month', value: (o.month === 'narrow' ? MONTHS_NARROW : MONTHS)[monthIndex] });
    if (o.year) add({ type: 'year', value: value(numbers, 'year') });
  }

  if (TIME_FIELDS.some((f) => o[f] !== undefined)) {
    // The time as English gives it, AM and PM included: that is what Khmer ICU does too.
    const time = pick({
      hour: o.hour,
      minute: o.minute,
      second: o.second,
      fractionalSecondDigits: o.fractionalSecondDigits,
      dayPeriod: o.dayPeriod,
      hour12: o.hour12 ?? (o.hourCycle ? undefined : true),
      hourCycle: o.hourCycle,
    });
    if (out.length) out.push(lit(', '));
    // English puts a narrow no-break space before AM/PM; Khmer has an ordinary one.
    out.push(...time.map((p) => (p.type === 'literal' ? { ...p, value: p.value.replace(/\u202f/g, ' ') } : p)));
  }
  return out;
};

export const formatKhmerDate = (date: Date, options: Opts = {}, defaults: Defaults = 'any'): string =>
  khmerDateParts(date, options, defaults)
    .map((p) => p.value)
    .join('');

/** Is this request for Khmer? No locale means the browser's own, which is Khmer on a phone set to Khmer. */
const wantsKhmer = (locales: unknown): boolean => {
  const first = Array.isArray(locales) ? locales[0] : locales;
  const tag = first == null ? (typeof navigator !== 'undefined' ? navigator.language : '') : String(first);
  return /^km(-|$)/i.test(tag);
};

const toDate = (v: Date | number | string | undefined): Date => (v === undefined ? new Date() : v instanceof Date ? v : new Date(v));

let installed = false;

/**
 * Puts Khmer dates into Date#toLocale…String and Intl.DateTimeFormat when the browser has none. `force` installs it anyway (tests).
 */
export const installKhmerDates = (force = false) => {
  if (installed) return;
  if (!force && Intl.DateTimeFormat.supportedLocalesOf(['km']).length) return;
  installed = true;

  const Native = Intl.DateTimeFormat;
  const KhmerDateTimeFormat = function (this: unknown, locales?: string | string[], options?: Opts) {
    if (!wantsKhmer(locales)) return new Native(locales, options);
    const opts = { ...options };
    const native = new Native('en-US', opts).resolvedOptions();
    return {
      format: (d?: Date | number) => formatKhmerDate(toDate(d), opts),
      formatToParts: (d?: Date | number) => khmerDateParts(toDate(d), opts),
      resolvedOptions: () => ({ ...native, locale: 'km' }),
      formatRange: (a: Date | number, b: Date | number) => `${formatKhmerDate(toDate(a), opts)} – ${formatKhmerDate(toDate(b), opts)}`,
    };
  } as unknown as typeof Intl.DateTimeFormat;
  Object.assign(KhmerDateTimeFormat, { supportedLocalesOf: Native.supportedLocalesOf.bind(Native) });
  (KhmerDateTimeFormat as { prototype: unknown }).prototype = Native.prototype;
  Intl.DateTimeFormat = KhmerDateTimeFormat;

  const proto = Date.prototype;
  const original = { date: proto.toLocaleDateString, time: proto.toLocaleTimeString, all: proto.toLocaleString };
  const patch = (defaults: 'date' | 'time' | 'all') =>
    function (this: Date, locales?: string | string[], options?: Opts) {
      if (!wantsKhmer(locales)) return original[defaults].call(this, locales, options);
      return Number.isNaN(this.getTime()) ? 'Invalid Date' : formatKhmerDate(this, options, defaults);
    };
  proto.toLocaleDateString = patch('date');
  proto.toLocaleTimeString = patch('time');
  proto.toLocaleString = patch('all');
};
