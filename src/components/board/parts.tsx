import { type AgePhase, ageInYears, type BadgeIcon, type BoardReward, type JobCategory, phaseForAge } from '@shared/board';
import type { Caregiver } from '@shared/types';
import {
  Bike,
  BookOpen,
  Coins,
  Crown,
  Flame,
  Gamepad2,
  Gift,
  HandHeart,
  Heart,
  Home,
  IceCreamCone,
  Medal,
  Music,
  Smartphone,
  Sparkles,
  Star,
  Target,
  Tent,
  Ticket,
  Trophy,
  Users,
  Utensils,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useCountUp, useGrow } from '../../hooks/useMotion';
import { Avatar } from '../shell/Avatar';
import type { Tone } from '../UI';

export type Lang = 'en' | 'km';

/** Board content is bilingual data: show the reader's language, falling back to the other when one is empty. */
export const pickText = (lang: Lang, kh?: string | null, en?: string | null): string => (lang === 'km' ? kh || en || '' : en || kh || '');

export interface BoardChild {
  id: string;
  name: string;
  /** First name only ("Vichea" from "Vichea (Son)"). */
  short: string;
  photoUrl?: string;
  dateOfBirth?: string;
  age: number | null;
  phase: AgePhase;
}

/** The board's children are the family members with the Child role, oldest first. */
export const boardChildren = (caregivers: Caregiver[]): BoardChild[] =>
  caregivers
    .filter((c) => c.role === 'Child')
    .map((c) => {
      const age = ageInYears(c.dateOfBirth);
      return {
        id: c.id,
        name: c.name,
        short: c.name.replace(/\(.*?\)/g, '').trim() || c.name,
        photoUrl: c.photoUrl,
        dateOfBirth: c.dateOfBirth,
        age,
        phase: phaseForAge(age),
      };
    })
    .sort((a, b) => (b.age ?? -1) - (a.age ?? -1));

export const CATEGORY_META: Record<JobCategory, { icon: React.ReactNode; tone: Tone; label: string; bar: string }> = {
  role: { icon: <Home />, tone: 'indigo', label: 'boardRole', bar: 'bg-indigo-500' },
  goal: { icon: <Target />, tone: 'green', label: 'boardGoalJobs', bar: 'bg-emerald-500' },
  merit: { icon: <HandHeart />, tone: 'amber', label: 'boardMerit', bar: 'bg-amber-500' },
};

export const PHASE_LABEL: Record<AgePhase | 'all', string> = {
  all: 'boardPhaseAll',
  early: 'boardPhaseEarly',
  junior: 'boardPhaseJunior',
  senior: 'boardPhaseSenior',
  teen: 'boardPhaseTeen',
};

/** The child's title on the board, by age phase (the source app's "role titles"). */
export const ROLE_TITLE: Record<AgePhase, { kh: string; en: string }> = {
  early: { kh: 'ផ្កាយតូច', en: 'Little Star' },
  junior: { kh: 'កុមារសកម្ម', en: 'Junior Achiever' },
  senior: { kh: 'ប្រធានផ្នែកទម្លាប់ល្អ', en: 'Head of Habits & Growth' },
  teen: { kh: 'អ្នកដឹកនាំវ័យក្មេង', en: 'Young Leader' },
};

export const REWARD_ICONS: Record<BoardReward['icon'], React.ReactNode> = {
  smartphone: <Smartphone />,
  utensils: <Utensils />,
  users: <Users />,
  book: <BookOpen />,
  tent: <Tent />,
  gift: <Gift />,
  icecream: <IceCreamCone />,
  gamepad: <Gamepad2 />,
  bike: <Bike />,
  ticket: <Ticket />,
  music: <Music />,
  star: <Star />,
};

export const REWARD_TONE: Record<BoardReward['category'], Tone> = { privilege: 'blue', experience: 'pink', material: 'green' };

export const BADGE_ICONS: Record<BadgeIcon, React.ReactNode> = {
  zap: <Zap />,
  flame: <Flame />,
  star: <Star />,
  medal: <Medal />,
  crown: <Crown />,
  heart: <Heart />,
  home: <Home />,
  gift: <Gift />,
  trophy: <Trophy />,
  sparkles: <Sparkles />,
};
export const BADGE_TONES: Tone[] = ['amber', 'red', 'green', 'orange', 'purple', 'pink', 'blue', 'teal'];

/** "15 pts" with a coin, for prices and balances. */
export const PointsPill: React.FC<{ points: number; unit: string; sign?: boolean; className?: string }> = ({ points, unit, sign, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200 text-footnote font-bold tabular-nums whitespace-nowrap ${className}`}
  >
    <Coins size={14} className="shrink-0 text-amber-500" aria-hidden="true" />
    {sign && points > 0 ? '+' : ''}
    {points} {unit}
  </span>
);

/** Who the screen is about, when the family has more than one child. */
export const ChildPicker: React.FC<{ kids: BoardChild[]; value: string; onChange: (id: string) => void; allLabel?: string }> = ({
  kids,
  value,
  onChange,
  allLabel,
}) => {
  if (kids.length < 2 && !allLabel) return null;
  const option = (id: string, label: string, leading?: React.ReactNode) => {
    const selected = value === id;
    return (
      <button
        key={id}
        type="button"
        aria-pressed={selected}
        onClick={() => onChange(id)}
        className={`inline-flex items-center gap-2 h-11 shrink-0 rounded-full text-footnote font-semibold whitespace-nowrap transition active:scale-[0.97] ${leading ? 'pl-1.5 pr-4' : 'px-4'} ${
          selected ? 'pop-sm bg-fill text-on-fill' : 'bg-raised text-slate-700 dark:text-slate-200 border-[1.5px] border-transparent'
        }`}
      >
        {leading}
        {label}
      </button>
    );
  };
  return (
    <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1">
      {allLabel && option('all', allLabel)}
      {kids.map((k) => option(k.id, k.short, <Avatar name={k.name} src={k.photoUrl} size={32} />))}
    </div>
  );
};

/** New ids for entries and requests, made on the phone so the screen and the server agree on them. */
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** A ring showing how far along something is (the family goal, a child's way to 15), with the percentage inside or your own label. */
export const GoalRing: React.FC<{ pct: number; children?: React.ReactNode }> = ({ pct, children }) => {
  const r = 34;
  const c = 2 * Math.PI * r;
  const drawn = useGrow(pct);
  const counted = useCountUp(pct);
  return (
    <div className="relative size-[88px] shrink-0">
      <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="9" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, drawn / 100))}
          className="transition-[stroke-dashoffset] duration-[1100ms] ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-headline tabular-nums leading-tight">
        {children ?? `${Math.round(counted)}%`}
      </span>
    </div>
  );
};
