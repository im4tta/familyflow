import { GlassNav } from '@zakisheriff/liquid-glass';
import { CalendarDays, LayoutGrid, Plus } from 'lucide-react';
import type React from 'react';
import { useLiquid } from '../../liquid';
import { Avatar } from './Avatar';

/** The four places, and `add`, which is not a place: it opens the Add sheet. */
export type NavTab = 'home' | 'explore' | 'add' | 'calendar' | 'profile';

interface Props {
  active: NavTab | null;
  userName: string;
  userAvatar?: string | null;
  hidden: boolean;
  labels: Record<NavTab, string>;
  onSelect: (tab: NavTab) => void;
  /** docked (default): five tabs on a bar fixed to the edge; floating: a compact pill of round icons. */
  variant?: 'docked' | 'floating';
  /** Whether this person can add things (the ➕ is left out otherwise). */
  canAdd?: boolean;
}

const HOUSE = 'M4 10.4 11.1 4.3a1.4 1.4 0 0 1 1.8 0L20 10.4V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z';
const DOOR = 'M10.9 13h2.2a1 1 0 0 1 1 1v7H9.9v-7a1 1 0 0 1 1-1Z';

// A drop: a circle that rises to a point, so the Home button reads as lifted out of the bar.
export const DROP = 'M36 0C37.5 9 45 13 55.5 20.15A34 34 0 1 1 16.5 20.15C27 13 34.5 9 36 0Z';

/**
 * The tab bar: Home, Explore, ➕ Add, Calendar, Me. The ➕ in the middle is the one way to add anything (it opens the Add sheet);
 * Finance and every other area are reached from Explore. Notifications live behind the bell at the top right, not here.
 */
export const BottomNav: React.FC<Props> = (props) => {
  const liquid = useLiquid();
  if (liquid.on) return <LiquidNav {...props} intensity={liquid.intensity} />;
  return props.variant === 'floating' ? <FloatingNav {...props} /> : <DockedNav {...props} />;
};

const orderFor = (canAdd: boolean): NavTab[] => (canAdd ? ['home', 'explore', 'add', 'calendar', 'profile'] : ['home', 'explore', 'calendar', 'profile']);

/**
 * Liquid Glass tab bar: a floating pill; the selected tab lifts into a lens you can drag along the bar. The same five tabs as the
 * docked bar, in the same order (a lens needs no raised Home button).
 */
const LiquidNav: React.FC<Props & { intensity: number }> = ({ active, userName, userAvatar, hidden, labels, onSelect, intensity, canAdd = true }) => {
  const order = orderFor(canAdd);
  const icons: Record<NavTab, React.ReactNode> = {
    explore: <LayoutGrid strokeWidth={2} aria-hidden="true" />,
    add: <Plus strokeWidth={2.5} aria-hidden="true" />,
    home: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={`${HOUSE} ${DOOR}`} fill="none" fillRule="evenodd" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    ),
    calendar: <CalendarDays strokeWidth={2} aria-hidden="true" />,
    profile: <Avatar name={userName} src={userAvatar} size={24} />,
  };
  return (
    <nav
      aria-label="Primary"
      className={`md:hidden fixed inset-x-0 z-[70] flex justify-center pointer-events-none bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${hidden ? 'translate-y-[150%] opacity-0' : ''}`}
    >
      <div className={`w-full max-w-[420px] px-3 ${hidden ? '' : 'pointer-events-auto'}`}>
        <GlassNav
          aria-label={labels.home}
          items={order.map((tab) => ({ label: labels[tab], icon: icons[tab] }))}
          activeIndex={active ? order.indexOf(active) : -1}
          onChange={(i) => onSelect(order[i])}
          intensity={intensity}
        />
      </div>
    </nav>
  );
};

const DockedNav: React.FC<Props> = ({ active, userName, userAvatar, hidden, labels, onSelect, canAdd = true }) => {
  // Every tab carries a visible name (an icon alone is not enough for people who do not know what it stands for); the current
  // one is also bolder and darker, so it does not rely on colour alone.
  const name = (tab: NavTab) => (
    <span
      className={`max-w-full truncate text-[11px] leading-[14px] ${active === tab ? 'font-bold text-ink dark:text-white' : 'font-medium text-slate-600 dark:text-slate-300'}`}
    >
      {labels[tab]}
    </span>
  );
  const cell = (tab: NavTab, icon: React.ReactNode) => {
    const isActive = active === tab;
    return (
      <li className="flex-1 flex justify-center min-w-0">
        <button
          type="button"
          onClick={() => onSelect(tab)}
          aria-current={isActive ? 'page' : undefined}
          className={`relative h-[60px] w-full max-w-[72px] px-1 flex flex-col items-center justify-center gap-0.5 rounded-2xl transition active:scale-90 ${
            isActive ? 'text-ink dark:text-white' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {icon}
          {name(tab)}
        </button>
      </li>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className={`md:hidden fixed inset-x-0 bottom-0 z-[70] transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${hidden ? 'translate-y-[130%]' : ''}`}
    >
      <ul className="nav-bleed relative flex items-center px-3 pt-1.5 pb-[calc(env(safe-area-inset-bottom,0px)+6px)] bg-raised rounded-t-[28px] shadow-[0_-10px_30px_rgba(17,17,19,0.08)] dark:shadow-[0_-10px_30px_rgba(0,0,0,0.5)] border-t border-ink/5 dark:border-white/[0.06]">
        {cell(
          'home',
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={`${HOUSE} ${DOOR}`}
              fill={active === 'home' ? 'currentColor' : 'none'}
              fillRule="evenodd"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>,
        )}
        {cell('explore', <LayoutGrid size={23} strokeWidth={2} fill={active === 'explore' ? 'currentColor' : 'none'} aria-hidden="true" />)}
        {canAdd && (
          <li className="flex-1 flex justify-center min-w-0">
            <button
              type="button"
              onClick={() => onSelect('add')}
              aria-haspopup="dialog"
              className="h-[60px] w-full max-w-[72px] flex flex-col items-center justify-center gap-0.5 transition active:scale-90"
            >
              <span className="flex h-9 w-12 items-center justify-center rounded-2xl bg-fill text-on-fill shadow-[0_6px_14px_rgba(17,17,19,0.18)]">
                <Plus size={24} strokeWidth={2.5} aria-hidden="true" />
              </span>
              <span className="max-w-full truncate text-[11px] leading-[14px] font-bold text-ink dark:text-white">{labels.add}</span>
            </button>
          </li>
        )}
        {cell('calendar', <CalendarDays size={23} strokeWidth={2} aria-hidden="true" />)}
        {cell(
          'profile',
          <span className={`rounded-full ${active === 'profile' ? 'ring-2 ring-ink dark:ring-white ring-offset-2 ring-offset-raised' : ''}`}>
            <Avatar name={userName} src={userAvatar} size={24} />
          </span>,
        )}
      </ul>
    </nav>
  );
};

/** The floating tab bar: a compact pill of round icon buttons, the current one filled with the soft accent. */
const FloatingNav: React.FC<Props> = ({ active, userName, userAvatar, hidden, labels, onSelect, canAdd = true }) => {
  const current = active;
  const cell = (tab: NavTab, icon: React.ReactNode) => {
    const isActive = current === tab;
    return (
      <li>
        <button
          type="button"
          onClick={() => onSelect(tab)}
          aria-label={labels[tab]}
          title={labels[tab]}
          aria-current={active === tab ? 'page' : undefined}
          className={`size-12 flex items-center justify-center rounded-full transition active:scale-90 ${
            isActive ? 'pop-sm bg-fill text-on-fill' : 'border-[1.5px] border-transparent text-slate-600 dark:text-slate-300'
          }`}
        >
          {icon}
        </button>
      </li>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className={`md:hidden fixed inset-x-0 z-[70] flex justify-center pointer-events-none bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${hidden ? 'translate-y-[150%] opacity-0' : ''}`}
    >
      <ul className={`glass-nav flex items-center gap-2 p-1.5 rounded-full ${hidden ? '' : 'pointer-events-auto'}`}>
        {cell(
          'home',
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={`${HOUSE} ${DOOR}`}
              fill={current === 'home' ? 'currentColor' : 'none'}
              fillRule="evenodd"
              stroke={current === 'home' ? 'none' : 'currentColor'}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>,
        )}
        {cell('explore', <LayoutGrid size={22} strokeWidth={2} fill={current === 'explore' ? 'currentColor' : 'none'} aria-hidden="true" />)}
        {canAdd && (
          <li>
            <button
              type="button"
              onClick={() => onSelect('add')}
              aria-label={labels.add}
              title={labels.add}
              aria-haspopup="dialog"
              className="size-12 flex items-center justify-center rounded-full bg-fill text-on-fill transition active:scale-90"
            >
              <Plus size={24} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </li>
        )}
        {cell('calendar', <CalendarDays size={22} strokeWidth={2} aria-hidden="true" />)}
        {cell(
          'profile',
          <span className="rounded-full">
            <Avatar name={userName} src={userAvatar} size={26} />
          </span>,
        )}
      </ul>
    </nav>
  );
};
