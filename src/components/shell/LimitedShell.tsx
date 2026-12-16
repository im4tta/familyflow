import type { TranslateFn, User } from '@shared/types';
import { ClipboardCheck, Home, PiggyBank } from 'lucide-react';
import type React from 'react';
import { AppIcon, Badge } from '../UI';

export type LimitedTab = 'household' | 'chores' | 'pocket';

interface Props {
  user: User;
  t: TranslateFn;
  /** The tabs this person has: a guest only the address; a child the address and the tasks. */
  tabs: LimitedTab[];
  active: LimitedTab;
  onSelect: (tab: LimitedTab) => void;
  children: React.ReactNode;
}

const ICON: Record<LimitedTab, React.ReactNode> = {
  household: <Home size={22} aria-hidden="true" />,
  chores: <ClipboardCheck size={22} aria-hidden="true" />,
  pocket: <PiggyBank size={22} aria-hidden="true" />,
};
const LABEL: Record<LimitedTab, string> = { household: 'household', chores: 'chores', pocket: 'pocket' };

/**
 * What a child or a guest sees instead of the family's app: their name, the one or two screens they may use, and nothing that
 * leads anywhere else. (The server enforces the same limits; this only keeps the screen honest about them.)
 */
export const LimitedShell: React.FC<Props> = ({ user, t, tabs, active, onSelect, children }) => (
  <div className="min-h-[100dvh] bg-canvas transition-colors duration-300 dark:bg-canvas-dark">
    <header className="sticky top-0 z-20 border-b border-ink/5 bg-raised/90 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-white/[0.06]">
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-2.5">
        <AppIcon size={32} className="rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-semibold text-ink dark:text-white">{user.name}</p>
          <p className="truncate text-footnote text-slate-600 dark:text-slate-300">{t('appName')}</p>
        </div>
        <Badge color={user.role === 'Child' ? 'orange' : 'gray'}>{t(`role${user.role}`)}</Badge>
      </div>
    </header>

    <main
      className={`mx-auto max-w-2xl px-4 py-4 ${tabs.length > 1 ? 'pb-[calc(env(safe-area-inset-bottom,0px)+96px)]' : 'pb-[calc(env(safe-area-inset-bottom,0px)+32px)]'}`}
    >
      {children}
    </main>

    {tabs.length > 1 && (
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-[70]">
        <ul className="mx-auto flex max-w-2xl items-center gap-2 rounded-t-[28px] border-t border-ink/5 bg-raised px-4 pb-[calc(env(safe-area-inset-bottom,0px)+8px)] pt-2 shadow-[0_-10px_30px_rgba(17,17,19,0.08)] dark:border-white/[0.06] dark:shadow-[0_-10px_30px_rgba(0,0,0,0.5)]">
          {tabs.map((tab) => (
            <li key={tab} className="flex min-w-0 flex-1 justify-center">
              <button
                type="button"
                onClick={() => onSelect(tab)}
                aria-current={active === tab ? 'page' : undefined}
                className={`flex h-[56px] w-full flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] leading-[14px] transition active:scale-95 ${
                  active === tab ? 'bg-primary/10 font-bold text-ink dark:text-white' : 'font-medium text-slate-600 dark:text-slate-300'
                }`}
              >
                {ICON[tab]}
                <span className="max-w-full truncate">{t(LABEL[tab])}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    )}
  </div>
);
