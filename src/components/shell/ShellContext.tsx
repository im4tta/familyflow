import { Bell } from 'lucide-react';
import type React from 'react';
import { createContext, useContext } from 'react';

/** What every screen's header needs from the app shell: the unread count behind the bell, and how to open the inbox. */
interface Shell {
  unread: number;
  openAlerts: () => void;
  /** The inbox itself shows no bell. */
  onAlerts: boolean;
  /** Module screens have the bell in their top bar instead of next to the large title. */
  isModule: boolean;
  bellLabel: string;
}

export const ShellContext = createContext<Shell | null>(null);
export const useShell = () => useContext(ShellContext);

/** The notifications bell, top right: a round pop button with the unread count on it. */
export const BellButton: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const shell = useShell();
  if (!shell || shell.onAlerts) return null;
  const { unread, openAlerts, bellLabel } = shell;
  return (
    <button
      type="button"
      onClick={openAlerts}
      aria-label={unread ? `${bellLabel} (${unread})` : bellLabel}
      className={`pop relative inline-flex items-center justify-center ${compact ? 'size-9 [&_svg]:size-[18px]' : 'size-11 [&_svg]:size-5'} shrink-0 rounded-full bg-raised text-ink dark:text-white transition`}
    >
      <Bell strokeWidth={2.2} fill={unread ? 'currentColor' : 'none'} />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 rounded-full bg-rose-500 text-white text-[11px] leading-[19px] font-bold text-center ring-2 ring-canvas dark:ring-canvas-dark">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
};
