import { GlassButton, GlassSegmented, GlassSwitch, useRefraction } from '@zakisheriff/liquid-glass';
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import type React from 'react';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { prefersReducedMotion, useGrow } from '../hooks/useMotion';
import { useScrollLock } from '../hooks/useScrollLock';
import { useLiquid } from '../liquid';
import { BellButton, useShell } from './shell/ShellContext';

/**
 * Dedupe a list of free-text values case-insensitively, keeping the most recently
 * seen casing and ranking by how often each value occurs (ties broken by recency).
 * Used to build suggestion lists for `Combobox` from existing records, so repeat
 * entries (doctor names, gas stations, expense titles, etc.) can be picked instead
 * of retyped — avoiding the casing/typo drift that splits them apart in reports.
 */
export const uniqueStrings = (values: (string | undefined | null)[]): string[] => {
  const seen = new Map<string, { display: string; count: number; lastIndex: number }>();
  values.forEach((raw, index) => {
    const display = raw?.trim();
    if (!display) return;
    const key = display.toLowerCase();
    const existing = seen.get(key);
    if (existing) {
      existing.count += 1;
      existing.display = display;
      existing.lastIndex = index;
    } else {
      seen.set(key, { display, count: 1, lastIndex: index });
    }
  });
  return Array.from(seen.values())
    .sort((a, b) => b.count - a.count || b.lastIndex - a.lastIndex)
    .map((v) => v.display);
};

/** The app's chosen language as a date/number locale, so dates follow the in-app language rather than the phone's. */
export const uiLocale = (): string | undefined => (typeof document !== 'undefined' && document.documentElement.lang) || undefined;

// ---------- design tokens shared by the primitives ----------

/** Field label: sentence case, secondary colour (no all-caps tracking). */
const LABEL = 'block text-footnote font-medium text-slate-600 dark:text-slate-300';
/** Text field: 44pt tall and 16px text (anything smaller makes iOS zoom the page on focus). */
const FIELD =
  'w-full min-h-[44px] py-2 rounded-xl bg-white dark:bg-white/[0.07] border border-edge dark:border-edge-dark text-base text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none dark:focus:bg-white/10 focus:border-primary focus:ring-4 focus:ring-primary/15 transition-colors appearance-none';
const FIELD_ICON = 'absolute inset-y-0 left-0 w-10 flex items-center justify-center pointer-events-none text-slate-500 dark:text-slate-400 [&_svg]:size-[18px]';
/** A field that needs fixing: red outline, and the reason under it. */
const FIELD_ERROR = '!border-rose-500 focus:!ring-rose-500/15';
const FieldError: React.FC<{ id?: string; message?: string }> = ({ id, message }) =>
  message ? (
    <p id={id} role="alert" className="mt-1.5 text-footnote font-medium text-rose-700 dark:text-rose-400">
      {message}
    </p>
  ) : null;

/** Tinted colour pairs used by icon tiles, badges and stat tiles. */
export type Tone = 'primary' | 'gray' | 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'indigo' | 'purple' | 'pink';
const TONES: Record<Tone, string> = {
  primary: 'bg-primary/10 text-primary dark:bg-primary/20',
  gray: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300',
  red: 'bg-rose-500/10 text-rose-700 dark:text-rose-400',
  orange: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  amber: 'bg-amber-500/15 text-amber-800 dark:text-amber-400',
  green: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  teal: 'bg-teal-500/10 text-teal-700 dark:text-teal-400',
  blue: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  indigo: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400',
  purple: 'bg-violet-500/10 text-violet-700 dark:text-violet-400',
  pink: 'bg-pink-500/10 text-pink-700 dark:text-pink-400',
};

export type CardTone = 'lavender' | 'sky' | 'rose' | 'mint';
/**
 * The one meaning a pastel card has: which part of family life it belongs to. Family is lavender, health rose, money mint,
 * home and plans sky, on Home, Explore and everywhere else; a white card is just information, red or amber a warning.
 */
export const AREA_TONE = { family: 'lavender', health: 'rose', money: 'mint', home: 'sky' } as const satisfies Record<string, CardTone>;
const CARD_TONES: Record<CardTone, string> = {
  lavender: 'bg-tint-lavender dark:bg-tint-lavender-dark',
  sky: 'bg-tint-sky dark:bg-tint-sky-dark',
  rose: 'bg-tint-rose dark:bg-tint-rose-dark',
  mint: 'bg-tint-mint dark:bg-tint-mint-dark',
};
/** The same pastels as a tint inside a refracting card, a little see-through so the glass still shows. */
const CARD_GLASS_TINTS: Record<CardTone, string> = {
  lavender: 'rgb(var(--tint-1) / 0.8)',
  sky: 'rgb(var(--tint-2) / 0.8)',
  rose: 'rgb(var(--tint-3) / 0.8)',
  mint: 'rgb(var(--tint-4) / 0.8)',
};
/** A card's glass: a rim that bends the light behind it. */
const CARD_REFRACTION = { kind: 'surface', bezel: 16, thickness: 22 } as const;

// ---------- buttons ----------

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: filled · secondary: tinted · outline: gray fill · ghost: text only · glass: on photos/gradients · danger: tinted red */
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'glass' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  icon?: React.ReactNode;
  rounded?: string;
}

const BUTTON_VARIANTS = {
  // Soft accent fill, ink text and outline, pressed-in shadow: the reference designs' main button.
  primary: 'pop bg-fill text-on-fill hover:brightness-[1.03]',
  // White pill with the same outline ("Start now →").
  secondary: 'pop bg-raised text-ink dark:text-white',
  outline: 'bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-white hover:bg-slate-200/80 dark:hover:bg-white/15',
  ghost: 'text-primary hover:bg-primary/5 dark:hover:bg-white/5',
  glass: 'glass-chip text-slate-900 dark:text-white',
  danger: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-500/15',
};

/** An invisible extension of a control's tap area (WCAG 2.5.8 asks for 24px, comfortable thumbs for 44px), without changing how it looks. */
const HIT_SLOP_Y = "after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']";
const HIT_SLOP = "after:absolute after:-inset-1 after:content-['']";

// Icons inside buttons are sized by the button, whatever size the caller passed.
const BUTTON_SIZES = {
  // 36px tall to look, 44px to tap: the invisible ::after adds 4px above and below.
  sm: `relative h-9 px-3.5 gap-1.5 text-footnote font-semibold [&_svg]:size-4 ${HIT_SLOP_Y}`,
  md: 'h-11 px-5 gap-2 text-body font-semibold [&_svg]:size-[18px]',
  lg: 'h-12 px-6 gap-2 text-base font-semibold [&_svg]:size-5',
  icon: 'size-10 [&_svg]:size-5',
};

/** The accent fill and the readable text on it, as the app's own theme defines them (the package would otherwise use its blue and white). */
const LIQUID_FILLED = { '--lg-tint': 'rgb(var(--fill))', color: 'rgb(var(--on-fill))' } as React.CSSProperties;

/** Liquid Glass buttons keep a Button's variants: the accent one is a tinted fill, the others are glass; a text-only (ghost) button stays plain. */
const GLASS_VARIANT = { primary: 'filled', secondary: 'glass', outline: 'glass', glass: 'clear', danger: 'tinted', ghost: 'clear' } as const;

export const Button: React.FC<ButtonProps> = memo(
  ({ children, variant = 'primary', size = 'md', icon, className = '', rounded = 'rounded-full', style, ...props }) => {
    const liquid = useLiquid();
    if (liquid.on && variant !== 'ghost' && size !== 'icon')
      return (
        <GlassButton
          variant={GLASS_VARIANT[variant]}
          destructive={variant === 'danger'}
          size={size}
          icon={icon}
          intensity={liquid.intensity}
          shimmer={false}
          className={`shrink-0 ${className}`}
          style={variant === 'primary' ? { ...LIQUID_FILLED, ...style } : style}
          {...props}
        >
          {children}
        </GlassButton>
      );
    return (
      <button
        type="button"
        style={style}
        className={`inline-flex items-center justify-center shrink-0 whitespace-nowrap select-none transition active:scale-[0.97] active:opacity-90 disabled:opacity-40 disabled:pointer-events-none ${rounded} ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
        {...props}
      >
        {icon}
        {children}
      </button>
    );
  },
);

/**
 * The screen's one "Add" button, in the page hero. It looks the same on every screen (a small pill reading "Add"); `label`
 * says what is added ("Add a goal") to screen readers and as the tooltip, so the short visible word never loses meaning.
 */
export const AddButton: React.FC<{ text: string; label?: string; onClick: () => void; className?: string }> = ({ text, label, onClick, className }) => (
  <Button size="sm" icon={<Plus />} aria-label={label} title={label} onClick={onClick} className={className}>
    {text}
  </Button>
);

/** A round icon-only button (nav bar actions, row actions). Always has an accessible label. */
export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: React.ReactNode; variant?: 'plain' | 'filled' | 'tinted'; size?: 'sm' | 'md' }
> = memo(({ label, icon, variant = 'plain', size = 'md', className = '', ...props }) => {
  const liquid = useLiquid();
  // Buttons that sit on a surface of their own (the bell, search, add) are glass; row actions with no background stay plain.
  if (liquid.on && variant !== 'plain')
    return (
      <GlassButton
        variant="glass"
        size={size}
        icon={icon}
        aria-label={label}
        title={label}
        intensity={liquid.intensity}
        shimmer={false}
        className={`shrink-0 ${className}`}
        {...props}
      />
    );
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center shrink-0 rounded-full transition active:scale-95 disabled:opacity-40 ${size === 'sm' ? `relative size-9 [&_svg]:size-[18px] ${HIT_SLOP}` : 'size-11 [&_svg]:size-[22px]'} ${
        variant === 'filled'
          ? 'pop bg-raised text-ink dark:text-white'
          : variant === 'tinted'
            ? 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200'
            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10'
      } ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
});

// ---------- page structure ----------

/**
 * The screen's large title (one per screen). `eyebrow` and `subtitle` render as one quiet line under it; `action`
 * sits on the right (usually the screen's primary "Add" button).
 */
export const PageHero: React.FC<{
  title: string;
  subtitle?: string;
  eyebrow?: string;
  action?: React.ReactNode;
}> = memo(({ title, subtitle, eyebrow, action }) => {
  const line = [eyebrow, subtitle].filter(Boolean).join(' · ');
  const shell = useShell();
  const bell = shell && !shell.isModule;
  return (
    <div className="page-hero flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 data-large-title className="page-hero__title text-slate-900 dark:text-white truncate">
          {title}
        </h1>
        {line && <p className="page-hero__subtitle">{line}</p>}
      </div>
      {(action || bell) && (
        <div className="shrink-0 pb-0.5 flex items-center gap-2.5">
          {action}
          {bell && <BellButton />}
        </div>
      )}
    </div>
  );
});

/** A titled group of content, like a section in a native settings or list screen. */
export const Section: React.FC<{ title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  title,
  action,
  children,
  className = '',
}) => (
  <section className={className}>
    {(title || action) && (
      <div className="flex items-center justify-between gap-3 px-1 mb-2 min-h-[28px]">
        {title && <h2 className="text-headline text-slate-900 dark:text-white truncate">{title}</h2>}
        {action}
      </div>
    )}
    {children}
  </section>
);

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  noPadding?: boolean;
  onClick?: () => void;
  style?: React.CSSProperties;
  /** A pastel card (lavender, sky, rose, mint) instead of white, for highlighted groups. */
  tone?: CardTone;
}> = memo(({ children, className = '', title, subtitle, icon, action, noPadding = false, onClick, style, tone }) => {
  const id = useId();
  const liquid = useLiquid();
  const root = useRef<HTMLDivElement>(null);
  useRefraction(root, { ...CARD_REFRACTION, strength: liquid.intensity / 5 }, liquid.cards);
  const surface = liquid.cards ? 'lg-glass lg-glass--host lg-card lg-card--regular liquid-card' : tone ? CARD_TONES[tone] : 'glass-panel';
  const glassStyle = liquid.cards && tone ? ({ '--lg-host-tint': CARD_GLASS_TINTS[tone], ...style } as React.CSSProperties) : style;
  return (
    <div
      id={id}
      ref={root}
      style={glassStyle}
      // A clickable card is a transparent button laid over the whole card (below) with its own buttons on top of that, so a
      // button is never inside another button. Its name is the card's text; buttons and links inside stay on top and clickable.
      className={`${surface} surface-contained rounded-3xl transition ${onClick ? CLICKABLE_CARD : ''} ${className}`}
    >
      {onClick && (
        <button
          type="button"
          onClick={onClick}
          data-cover=""
          aria-labelledby={id}
          className="absolute inset-0 z-0 h-full w-full cursor-pointer rounded-[inherit]"
        />
      )}
      {(title || action || icon) && (
        <div className="px-4 pt-4 pb-1 flex justify-between items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {icon && <div className="text-slate-500 dark:text-slate-400 shrink-0 [&_svg]:size-[18px]">{icon}</div>}
            <div className="min-w-0">
              {title && <h3 className="text-headline text-slate-900 dark:text-white truncate">{title}</h3>}
              {subtitle && <p className="text-footnote text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-4'}>{children}</div>
    </div>
  );
});

/**
 * What a clickable card needs so its own buttons and links stay above the transparent button laid over it: static ones become
 * positioned (z-index only applies to positioned elements), ones that were already positioned (absolute, fixed) keep that.
 */
const CLICKABLE_CARD =
  "relative active:scale-[0.99] [&_button:not([data-cover]):not([class*='absolute']):not([class*='fixed'])]:relative [&_button:not([data-cover])]:z-10 [&_a:not([class*='absolute'])]:relative [&_a]:z-10";

// ---------- small building blocks ----------

/** A rounded square holding an icon, tinted by tone. The one way icons get a background. */
export const IconTile: React.FC<{ icon: React.ReactNode; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string; style?: React.CSSProperties }> = memo(
  ({ icon, tone = 'primary', size = 'md', className = '', style }) => (
    <span
      style={style}
      className={`inline-flex items-center justify-center shrink-0 ${
        size === 'sm' ? 'size-8 rounded-[10px] [&_svg]:size-4' : size === 'lg' ? 'size-12 rounded-[14px] [&_svg]:size-6' : 'size-10 rounded-xl [&_svg]:size-5'
      } ${style ? '' : TONES[tone]} ${className}`}
    >
      {icon}
    </span>
  ),
);

export const Badge: React.FC<{ children: React.ReactNode; color?: 'green' | 'blue' | 'red' | 'yellow' | 'gray' | 'purple' | 'orange'; className?: string }> =
  memo(({ children, color = 'blue', className = '' }) => {
    const tone: Record<string, Tone> = { green: 'green', blue: 'blue', red: 'red', yellow: 'amber', gray: 'gray', purple: 'purple', orange: 'orange' };
    return (
      <span
        className={`inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-caption font-semibold whitespace-nowrap [&_svg]:size-3 ${TONES[tone[color]]} ${className}`}
      >
        {children}
      </span>
    );
  });

/** A thin rounded bar; `striped` gives it the hatched fill of the reference dashboard. Value 0–100. */
export const ProgressBar: React.FC<{
  value: number;
  tone?: 'primary' | 'green' | 'amber' | 'red' | 'sky';
  striped?: boolean;
  className?: string;
  label?: string;
  /** Fill in from empty when the bar first shows, instead of appearing already filled. */
  grow?: boolean;
}> = memo(({ value, tone = 'primary', striped = true, className = '', label, grow = false }) => {
  const fill = { primary: 'bg-primary', green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-rose-500', sky: 'bg-sky-500' }[tone];
  const target = Math.max(0, Math.min(100, value));
  const grown = useGrow(target);
  const pct = grow ? grown : target;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(target)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`h-2.5 rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden ${className}`}
    >
      <div className={`h-full rounded-full ${fill} ${striped ? 'bar-stripes' : ''} transition-[width] duration-500`} style={{ width: `${pct}%` }} />
    </div>
  );
});

/**
 * A change against the previous period ("+15%"). `goodWhenUp` decides the colour: spending going up is not good news,
 * goals completed going up is.
 */
export const DeltaPill: React.FC<{ percent: number; goodWhenUp?: boolean; className?: string }> = memo(({ percent, goodWhenUp = true, className = '' }) => {
  if (!Number.isFinite(percent)) return null;
  const rounded = Math.round(percent);
  const good = rounded === 0 ? null : rounded > 0 === goodWhenUp;
  return (
    <span
      className={`inline-flex items-center h-6 px-2 rounded-full text-caption font-bold tabular-nums ${
        good === null
          ? 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
          : good
            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
            : 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      } ${className}`}
    >
      {rounded > 0 ? '+' : rounded < 0 ? '−' : '±'}
      {Math.abs(rounded)}%
    </span>
  );
});

/** A number with a label, for summary rows at the top of a screen. */
export const StatTile: React.FC<{
  icon?: React.ReactNode;
  tone?: Tone;
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}> = memo(({ icon, tone = 'primary', label, value, hint, onClick, className = '' }) => {
  const content = (
    <>
      {icon && <IconTile icon={icon} tone={tone} size="sm" />}
      <div className={`${icon ? 'mt-3' : ''} text-title tabular-nums text-slate-900 dark:text-white truncate`}>{value}</div>
      <div className="text-footnote text-slate-500 dark:text-slate-400 line-clamp-2">{label}</div>
      {hint && <div className="mt-0.5 text-caption text-slate-500 dark:text-slate-400 truncate">{hint}</div>}
    </>
  );
  const base = `glass-panel rounded-2xl p-3.5 text-left min-w-0 ${className}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${base} w-full transition active:scale-[0.98]`}>
      {content}
    </button>
  ) : (
    <div className={base}>{content}</div>
  );
});

/**
 * One row of a list: leading visual, title and subtitle, trailing value. Tapping it opens the item (its edit and
 * delete live there, not as tiny icons on every row).
 */
export const ListRow: React.FC<{
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  /** Let a long title run onto a second line instead of being cut off with an ellipsis. */
  wrap?: boolean;
  className?: string;
}> = memo(({ leading, title, subtitle, trailing, onClick, chevron = !!onClick, wrap, className = '' }) => {
  const id = useId();
  return (
    <div
      className={`relative w-full flex items-center gap-3 px-4 py-2.5 min-h-[60px] text-left ${
        onClick ? 'transition-colors active:bg-slate-100 dark:active:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/[0.03]' : ''
      } ${className}`}
    >
      {/* The row is opened by a transparent button laid over it, so the trailing controls (a "mark done" button, a switch) are
          real buttons of their own instead of buttons inside a button. */}
      {onClick && (
        <button
          type="button"
          onClick={onClick}
          data-cover=""
          aria-labelledby={`${id}-title`}
          className="absolute inset-0 z-0 h-full w-full cursor-pointer focus-visible:[outline-offset:-3px]"
        />
      )}
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div id={`${id}-title`} className={`text-body font-medium text-slate-900 dark:text-white ${wrap ? 'line-clamp-2' : 'truncate'}`}>
          {title}
        </div>
        {subtitle && <div className="text-footnote text-slate-600 dark:text-slate-400 truncate">{subtitle}</div>}
      </div>
      {trailing && (
        <div
          className={`shrink-0 text-right text-body text-slate-900 dark:text-white tabular-nums ${
            onClick
              ? 'relative z-10 pointer-events-none [&_button]:pointer-events-auto [&_a]:pointer-events-auto [&_input]:pointer-events-auto [&_[role=switch]]:pointer-events-auto'
              : ''
          }`}
        >
          {trailing}
        </div>
      )}
      {chevron && <ChevronRight size={18} className="shrink-0 -mr-1 text-slate-500 dark:text-slate-600" aria-hidden="true" />}
    </div>
  );
});

/** Rows separated by inset hairlines, inside one card. */
export const List: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`glass-panel rounded-3xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06] [&>*]:relative ${className}`}>{children}</div>
);

/** iOS-style segmented control for switching between views of the same screen. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: { value: T; label: React.ReactNode; icon?: React.ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const liquid = useLiquid();
  const list = useRef<HTMLDivElement>(null);
  // When there are more tabs than fit, the edge that has more fades out, so a cut-off tab reads as "scroll for more".
  const [more, setMore] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    setMore({ start: el.scrollLeft > 4, end: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    const el = list.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  // Keep the chosen tab in view (it may be one of the cut-off ones).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the chosen tab changes
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !list.current) return;
    const box = list.current;
    const left = el.offsetLeft - 24;
    const right = el.offsetLeft + el.offsetWidth + 24;
    if (left < box.scrollLeft) box.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    else if (right > box.scrollLeft + box.clientWidth) box.scrollTo({ left: right - box.clientWidth, behavior: 'smooth' });
  }, [value]);

  // Arrow keys move between tabs (the tab pattern): only the chosen tab is a tab stop.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const target = options[(next + options.length) % options.length];
    onChange(target.value);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  // Liquid Glass: a few short labels fit in a glass segmented control (the selection is a lens you can drag). A long row of tabs, or labels
  // that are more than text, keep the scrolling tab list below.
  if (liquid.on && options.length <= 4 && options.every((o) => typeof o.label === 'string') && options.reduce((n, o) => n + String(o.label).length, 0) <= 36)
    return (
      <GlassSegmented
        options={options.map((o) => ({ label: o.label as string, icon: o.icon }))}
        value={Math.max(
          0,
          options.findIndex((o) => o.value === value),
        )}
        onChange={(i) => onChange(options[i].value)}
        intensity={liquid.intensity}
        className={className}
      />
    );

  const fade = `linear-gradient(to right, ${more.start ? 'transparent 0, #000 28px' : '#000 0'}, ${more.end ? '#000 calc(100% - 28px), transparent 100%' : '#000 100%'})`;
  return (
    <div
      ref={list}
      role="tablist"
      onScroll={measure}
      onKeyDown={onKeyDown}
      style={more.start || more.end ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
      className={`flex gap-1 p-1 rounded-full bg-white dark:bg-white/[0.06] ring-1 ring-ink/5 dark:ring-white/5 overflow-x-auto [scrollbar-width:none] ${className}`}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={`relative flex-1 shrink-0 inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full text-footnote font-semibold whitespace-nowrap transition [&_svg]:size-4 ${HIT_SLOP_Y} ${
              active ? 'pop-sm bg-fill text-on-fill' : 'border-[1.5px] border-transparent text-slate-600 dark:text-slate-300'
            }`}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A selectable pill (filters, member pickers). */
export const Chip: React.FC<{ selected?: boolean; onClick?: () => void; leading?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  selected,
  onClick,
  leading,
  children,
  className = '',
}) => (
  <button
    type="button"
    aria-pressed={selected}
    onClick={onClick}
    className={`inline-flex items-center gap-2 h-9 shrink-0 rounded-full text-footnote font-semibold whitespace-nowrap transition active:scale-[0.97] [&_svg]:size-4 ${leading ? 'pl-1 pr-3.5' : 'px-3.5'} ${
      selected ? 'bg-primary text-on-primary' : 'bg-white text-slate-700 border border-slate-200 dark:bg-white/[0.06] dark:text-slate-200 dark:border-white/10'
    } ${className}`}
  >
    {leading}
    {children}
  </button>
);

export const EmptyState: React.FC<{ icon?: React.ReactNode; title: string; message?: string; action?: React.ReactNode; className?: string }> = ({
  icon,
  title,
  message,
  action,
  className = '',
}) => (
  <div className={`flex flex-col items-center text-center px-6 py-10 ${className}`}>
    {icon && <IconTile icon={icon} tone="gray" size="lg" className="mb-3" />}
    <p className="text-headline text-slate-900 dark:text-white">{title}</p>
    {message && <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400 max-w-xs">{message}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

// ---------- detail sheets ----------

/** Top of a detail sheet: icon, title, a quiet line under it, and any status badges. */
export const DetailHeader: React.FC<{ icon?: React.ReactNode; tone?: Tone; title: React.ReactNode; subtitle?: React.ReactNode; badges?: React.ReactNode }> = ({
  icon,
  tone = 'primary',
  title,
  subtitle,
  badges,
}) => (
  <div className="flex items-start gap-3 mb-4">
    {icon && <IconTile icon={icon} tone={tone} size="lg" />}
    <div className="min-w-0 flex-1">
      <h2 className="text-title text-slate-900 dark:text-white break-words">{title}</h2>
      {subtitle && <p className="text-footnote text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      {badges && <div className="flex flex-wrap gap-1.5 mt-2">{badges}</div>}
    </div>
  </div>
);

/** Label/value rows, like the details screens of native apps. Empty values are left out. */
export const InfoList: React.FC<{ items: { label: string; value: React.ReactNode }[]; className?: string }> = ({ items, className = '' }) => {
  const shown = items.filter((i) => i.value !== undefined && i.value !== null && i.value !== '');
  if (!shown.length) return null;
  return (
    <div className={`rounded-xl bg-slate-50 dark:bg-white/[0.04] divide-y divide-slate-200/70 dark:divide-white/[0.06] ${className}`}>
      {shown.map((i) => (
        <div key={i.label} className="flex items-start justify-between gap-4 px-4 py-3 min-h-[44px]">
          <span className="text-body text-slate-500 dark:text-slate-400 shrink-0">{i.label}</span>
          <span className="text-body text-slate-900 dark:text-white text-right break-words min-w-0">{i.value}</span>
        </div>
      ))}
    </div>
  );
};

/** The two actions every record's detail sheet has, always in the same place. */
export const SheetActions: React.FC<{ onEdit?: () => void; onDelete?: () => void; editLabel: string; deleteLabel: string; children?: React.ReactNode }> = ({
  onEdit,
  onDelete,
  editLabel,
  deleteLabel,
  children,
}) => (
  <div className="grid grid-cols-2 gap-2 pt-4">
    {children}
    {onEdit && (
      <Button variant="outline" size="lg" icon={<Pencil />} onClick={onEdit}>
        {editLabel}
      </Button>
    )}
    {onDelete && (
      <Button variant="danger" size="lg" icon={<Trash2 />} onClick={onDelete}>
        {deleteLabel}
      </Button>
    )}
  </div>
);

// ---------- form fields ----------

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label?: string; icon?: React.ReactNode; error?: string }> = memo(
  ({ label, icon, error, className = '', ...props }) => {
    const errorId = useId();
    return (
      <div className="mb-4">
        <label className={LABEL}>
          {label}
          <div className={`relative ${label ? 'mt-1.5' : ''}`}>
            {icon && <div className={FIELD_ICON}>{icon}</div>}
            <input
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className={`${FIELD} ${icon ? 'pl-10' : 'pl-3.5'} pr-3.5 ${error ? FIELD_ERROR : ''} ${className}`}
              {...props}
            />
          </div>
        </label>
        <FieldError id={errorId} message={error} />
      </div>
    );
  },
);

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }> = ({ label, className = '', ...props }) => (
  <div className="mb-4">
    <label className={LABEL}>
      {label}
      <textarea className={`${FIELD} ${label ? 'mt-1.5' : ''} px-3.5 py-3 min-h-[96px] resize-y ${className}`} {...props} />
    </label>
  </div>
);

export const Select: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; options: { value: string; label: string }[]; icon?: React.ReactNode }
> = ({ label, options, icon, className = '', ...props }) => {
  const autoId = useId();
  const selectId = props.id ?? autoId;
  const field = (
    <div className={`relative ${label ? 'mt-1.5' : ''}`}>
      {icon && <div className={FIELD_ICON}>{icon}</div>}
      <select className={`${FIELD} ${icon ? 'pl-10' : 'pl-3.5'} pr-10 cursor-pointer ${className}`} {...props} id={selectId}>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <div className="absolute inset-y-0 right-0 w-10 flex items-center justify-center pointer-events-none text-slate-500">
        <ChevronDown size={18} />
      </div>
    </div>
  );
  return (
    <div className="mb-4">
      {label ? (
        <>
          <label htmlFor={selectId} className={LABEL}>
            {label}
          </label>
          {field}
        </>
      ) : (
        field
      )}
    </div>
  );
};

/**
 * A text input that also offers a dropdown of previously-used values for the same
 * field. Prevents the classic "Dr. Sok" vs "dr sok" drift when a record is basically
 * the same as one already entered — pick from the list, or keep typing a new value.
 */
export const Combobox: React.FC<{
  label?: string;
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  icon?: React.ReactNode;
  className?: string;
  autoFocus?: boolean;
  error?: string;
}> = memo(({ label, value, onChange, suggestions, placeholder, icon, className = '', autoFocus, error }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const filtered = useMemo(() => {
    const query = value.trim().toLowerCase();
    return suggestions.filter((s) => s.toLowerCase() !== query && (!query || s.toLowerCase().includes(query))).slice(0, 8);
  }, [suggestions, value]);

  return (
    <div className={`mb-3 group ${className}`} ref={containerRef}>
      <label className={LABEL}>
        {label}
        <div className="relative mt-1.5">
          {icon && <div className={FIELD_ICON}>{icon}</div>}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            placeholder={placeholder}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            className={`${FIELD} ${icon ? 'pl-10' : 'pl-3.5'} ${suggestions.length > 0 ? 'pr-10' : 'pr-3.5'} ${error ? FIELD_ERROR : ''}`}
          />
          {suggestions.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setIsOpen((o) => !o)}
              className="absolute inset-y-0 right-0 w-10 flex items-center justify-center text-slate-500 hover:text-primary transition-colors"
            >
              <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
          {isOpen && filtered.length > 0 && (
            <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded-xl shadow-lg custom-scrollbar py-1">
              {filtered.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    onChange(s);
                    setIsOpen(false);
                  }}
                  className="w-full text-left px-3.5 min-h-[44px] text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 truncate block"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      </label>
      <FieldError message={error} />
    </div>
  );
});

/** The app's mark: the MetaFlow "M" over a heart, the same artwork as the home-screen icon. */
export const AppIcon: React.FC<{ size?: number; className?: string }> = memo(({ size = 40, className = '' }) => {
  const gradient = `app-icon-${useId()}`;
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#E11D48" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="120" fill={`url(#${gradient})`} />
      <path
        d="M256 352C256 352 160 256 160 192C160 156.654 188.654 128 224 128C241.673 128 256 138.673 256 149.346C256 138.673 270.327 128 288 128C323.346 128 352 156.654 352 192C352 256 256 352 256 352Z"
        fill="white"
        opacity="0.2"
      />
      <path d="M130 360L130 160L256 280L382 160L382 360" stroke="white" strokeWidth="40" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
});

export const RadioGroup: React.FC<{
  label?: string;
  options: { value: string; label: string; icon?: React.ReactNode }[];
  value: string;
  onChange: (value: any) => void;
  className?: string;
  gridCols?: number; // 1, 2, 3
}> = ({ label, options, value, onChange, className = '', gridCols }) => {
  const gridClass = gridCols === 2 ? 'grid-cols-2' : gridCols === 3 ? 'grid-cols-3' : gridCols === 4 ? 'grid-cols-4' : 'grid-cols-1';
  return (
    <div className={`mb-4 ${className}`}>
      {label && <span className={`${LABEL} mb-2`}>{label}</span>}
      <div className={`gap-2 ${gridCols ? `grid ${gridClass}` : 'flex flex-wrap'}`}>
        {options.map((option) => {
          const isSelected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChange(option.value)}
              className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full text-footnote font-semibold transition active:scale-[0.97] [&_svg]:size-4 ${
                isSelected
                  ? 'bg-primary text-on-primary'
                  : 'bg-slate-100 text-slate-700 dark:bg-white/[0.07] dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10'
              }`}
            >
              {option.icon && <span className={isSelected ? 'text-white' : 'text-slate-500 dark:text-slate-400'}>{option.icon}</span>}
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const DatePicker: React.FC<{
  label?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  icon?: React.ReactNode;
  error?: string;
}> = ({ label, value, onChange, icon, error }) => (
  <div className="mb-4">
    <label className={LABEL}>
      {label}
      <div className={`relative ${label ? 'mt-1.5' : ''}`}>
        {icon && <div className={FIELD_ICON}>{icon}</div>}
        <input
          type="date"
          value={value}
          onChange={onChange}
          aria-invalid={error ? true : undefined}
          className={`${FIELD} ${icon ? 'pl-10' : 'pl-3.5'} pr-3.5 cursor-pointer ${error ? FIELD_ERROR : ''}`}
        />
      </div>
    </label>
    <FieldError message={error} />
  </div>
);

/** iOS-size switch (51×31); with Liquid Glass on, the knob lifts into a lens that refracts the track. */
export const Switch: React.FC<{ checked: boolean; onChange: (checked: boolean) => void; label?: string; disabled?: boolean }> = ({
  checked,
  onChange,
  label,
  disabled,
}) => {
  const liquid = useLiquid();
  if (liquid.on)
    return <GlassSwitch checked={checked} onChange={onChange} aria-label={label} disabled={disabled} intensity={liquid.intensity} className="shrink-0" />;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-[51px] h-[31px] rounded-full transition-colors duration-200 disabled:opacity-50 ${checked ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-white/20'}`}
    >
      <span
        className={`absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.2)] transition-transform duration-200 ${checked ? 'translate-x-5' : ''}`}
      />
    </button>
  );
};

/** A burst of confetti from the middle of the screen: it flies out, tumbles, and falls away. Nothing for people who asked for less motion. */
export const ConfettiBurst: React.FC<{ show: boolean }> = ({ show }) => {
  // Fixed once per burst, so a re-render of the screen underneath never reshuffles the pieces mid-air.
  const pieces = useMemo(
    () =>
      show && !prefersReducedMotion()
        ? Array.from({ length: 70 }, (_, i) => {
            const angle = Math.random() * Math.PI * 2;
            const reach = 28 + Math.random() * 52;
            return {
              id: `p${i}`,
              shape: i % 3,
              color: ['#FFD54A', '#FF6B6B', '#37D0C8', '#9BE15D', '#FF8AD0', '#9B7BFF'][i % 6],
              tx: `${Math.cos(angle) * reach}vw`,
              ty: `${Math.sin(angle) * reach * 0.8 - 12}vh`,
              rot: `${(Math.random() - 0.5) * 1440}deg`,
              dur: 1.5 + Math.random() * 0.9,
              delay: Math.random() * 0.12,
            };
          })
        : [],
    [show],
  );
  if (!pieces.length) return null;
  return (
    <div className="fixed inset-0 pointer-events-none z-[100] overflow-hidden" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`confetti-piece absolute ${p.shape === 0 ? 'size-2.5 rounded-full' : p.shape === 1 ? 'w-2 h-3.5 rounded-[2px]' : 'size-2.5 rounded-sm'}`}
          style={
            {
              backgroundColor: p.color,
              left: '50%',
              top: '45%',
              '--tx': p.tx,
              '--ty': p.ty,
              '--rot': p.rot,
              animationDuration: `${p.dur}s`,
              animationDelay: `${p.delay}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

const SHEET_REFRACTION = { kind: 'surface', bezel: 22, thickness: 26, strength: 0.9 } as const;

export const Modal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** 'lg' for long lists (wider on desktop, taller on phones). */
  size?: 'md' | 'lg';
  /** Stays visible under the scrolling content, for the sheet's main action. */
  footer?: React.ReactNode;
  /**
   * Asked before the sheet closes by any gesture (backdrop, ✕, Escape, swipe down). Return false to keep it open, for
   * example after "Discard changes?" was answered with "Keep editing".
   */
  guard?: () => boolean | Promise<boolean>;
}> = ({ isOpen, onClose, title, children, size = 'md', footer, guard }) => {
  const [show, setShow] = useState(isOpen);
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startTime: number; dy: number } | null>(null);
  const liquid = useLiquid();
  // The sheet is the one big surface that always refracts when Liquid Glass is on; `show` is when its panel exists.
  useRefraction(sheet, SHEET_REFRACTION, liquid.on && show);
  useScrollLock(isOpen);

  // Keep the sheet mounted for its closing animation. The timer is cancelled if the modal reopens in the meantime;
  // previously it was not, so a modal opened within 300 ms of mounting closed again by itself.
  useEffect(() => {
    if (isOpen) {
      setShow(true);
      return;
    }
    const timer = setTimeout(() => setShow(false), 300);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const guardRef = useRef(guard);
  guardRef.current = guard;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const requestClose = useRef(async () => {
    const allowed = guardRef.current ? await guardRef.current() : true;
    if (allowed) closeRef.current();
    return allowed;
  }).current;

  // Escape closes the modal, as on any native sheet.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, requestClose]);

  // Swipe the sheet down by its top bar to close it (phones). It follows the finger, and springs back when the
  // swipe was short, or when the guard keeps it open.
  const snapBack = () => {
    const el = sheet.current;
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || window.matchMedia('(min-width: 768px)').matches) return;
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { startY: e.clientY, startTime: performance.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = sheet.current;
    if (!d || !el) return;
    d.dy = Math.max(0, e.clientY - d.startY);
    el.style.transition = 'none';
    el.style.transform = `translateY(${d.dy}px)`;
  };
  const onPointerUp = async () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const fast = d.dy > 40 && d.dy / Math.max(1, performance.now() - d.startTime) > 0.6;
    if (d.dy > 120 || fast) {
      snapBack();
      await requestClose();
    } else snapBack();
  };

  if (!show) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[9999] flex items-end md:items-center justify-center md:p-4 transition-[visibility] duration-500 ${isOpen ? 'visible' : 'invisible'}`}
    >
      <button
        type="button"
        className={`absolute inset-0 w-full h-full cursor-default bg-slate-900/40 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={() => requestClose()}
        tabIndex={-1}
        aria-label="Close"
      />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`
        ${liquid.on ? 'lg-glass lg-glass--host lg-card lg-card--regular liquid-sheet overflow-hidden' : 'glass-modal'}
        w-full ${size === 'lg' ? 'md:max-w-3xl max-h-[92dvh]' : 'md:max-w-lg max-h-[85vh]'}
        rounded-t-[1.25rem] md:rounded-[1.25rem]
        transform transition-[transform,opacity] duration-[400ms] ease-[cubic-bezier(0.32,0.72,0,1)]
        ${isOpen ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-full md:translate-y-8 md:scale-95 opacity-0'} 
        flex flex-col
        gpu-transform
      `}
      >
        <div
          className="shrink-0 relative px-4 pt-2 pb-3 md:pt-4 touch-none md:touch-auto"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {/* Grabber, as on a native sheet: drag it down to close. */}
          <div className="md:hidden mx-auto mb-2 h-[5px] w-9 rounded-full bg-slate-300 dark:bg-white/25" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3 min-h-[32px]">
            <h2 className="text-headline text-slate-900 dark:text-white truncate">{title}</h2>
            <button
              type="button"
              onClick={() => requestClose()}
              aria-label="Close"
              className="size-[30px] shrink-0 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300 flex items-center justify-center transition active:scale-90"
            >
              <X size={16} strokeWidth={2.5} />
            </button>
          </div>
        </div>
        <div
          className={`px-4 pt-1 ${footer ? 'pb-4' : 'pb-[calc(env(safe-area-inset-bottom)+24px)] md:pb-6'} overflow-y-auto overscroll-contain overflow-x-visible custom-scrollbar`}
        >
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-slate-100 dark:border-white/[0.06] px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)] md:pb-4">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
