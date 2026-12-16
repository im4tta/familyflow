import { Category, type TranslateFn } from '@shared/types';
import {
  Activity,
  Baby,
  BarChart3,
  Bell,
  Calendar,
  CalendarHeart,
  ClipboardCheck,
  DollarSign,
  FileText,
  GraduationCap,
  HandCoins,
  Heart,
  Home,
  Landmark,
  LogOut,
  Map as MapIcon,
  MapPin,
  Moon,
  PiggyBank,
  Plane,
  Settings,
  ShoppingCart,
  Stethoscope,
  Sun,
  Target,
  Trophy,
  Users,
} from 'lucide-react';
import type React from 'react';
import { AppIcon } from '../UI';
import { Avatar } from './Avatar';

const ITEMS: { id: Category; icon: React.ReactNode }[] = [
  { id: Category.Dashboard, icon: <Home size={20} /> },
  { id: Category.Calendar, icon: <Calendar size={20} /> },
  { id: Category.Board, icon: <Trophy size={20} /> },
  { id: Category.Children, icon: <Baby size={20} /> },
  { id: Category.Education, icon: <GraduationCap size={20} /> },
  { id: Category.Development, icon: <Activity size={20} /> },
  { id: Category.Health, icon: <Heart size={20} /> },
  { id: Category.Finance, icon: <DollarSign size={20} /> },
  { id: Category.Loans, icon: <Landmark size={20} /> },
  { id: Category.SharedCosts, icon: <HandCoins size={20} /> },
  { id: Category.Pocket, icon: <PiggyBank size={20} /> },
  { id: Category.Shopping, icon: <ShoppingCart size={20} /> },
  { id: Category.Goals, icon: <Target size={20} /> },
  { id: Category.Documents, icon: <FileText size={20} /> },
  { id: Category.Planning, icon: <MapIcon size={20} /> },
  { id: Category.Caregivers, icon: <Users size={20} /> },
  { id: Category.Chores, icon: <ClipboardCheck size={20} /> },
  { id: Category.Household, icon: <MapPin size={20} /> },
  { id: Category.MedicalCard, icon: <Stethoscope size={20} /> },
  { id: Category.Dates, icon: <CalendarHeart size={20} /> },
  { id: Category.TripPlan, icon: <Plane size={20} /> },
  { id: Category.Analytics, icon: <BarChart3 size={20} /> },
];

interface Props {
  active: Category;
  unread: number;
  userName: string;
  userRole: string;
  userAvatar?: string | null;
  darkMode: boolean;
  t: TranslateFn;
  onSelect: (c: Category) => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

/** Desktop and tablet navigation: always visible (a hover-only drawer cannot be used on touch screens). */
export const Sidebar: React.FC<Props> = ({ active, unread, userName, userRole, userAvatar, darkMode, t, onSelect, onToggleTheme, onSignOut }) => {
  const link = (id: Category, icon: React.ReactNode, label: string, badge?: number) => (
    <button
      key={id}
      type="button"
      onClick={() => onSelect(id)}
      aria-current={active === id ? 'page' : undefined}
      className={`w-full flex items-center gap-3 px-3 h-10 rounded-xl text-body font-medium transition-colors ${
        active === id ? 'bg-primary/10 text-primary dark:bg-primary/20' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
      }`}
    >
      {icon}
      <span className="truncate flex-1 text-left">{label}</span>
      {!!badge && (
        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-caption font-semibold leading-5 text-center">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  );

  return (
    <aside className="hidden md:flex fixed inset-y-0 left-0 w-64 z-[60] flex-col glass-panel !rounded-none !border-y-0 !border-l-0">
      <div className="p-5 flex items-center gap-3">
        <AppIcon size={36} className="rounded-[9px]" />
        <span className="text-headline text-slate-900 dark:text-white">{t('appName')}</span>
      </div>
      <nav className="flex-1 px-3 py-2 space-y-0.5 overflow-y-auto custom-scrollbar" aria-label="Primary">
        {ITEMS.map((i) => link(i.id, i.icon, t(i.id.toLowerCase() as any)))}
        <div className="my-3 h-px bg-slate-200/70 dark:bg-white/10" />
        {link(Category.Alerts, <Bell size={20} />, t('alerts'), unread)}
        {link(Category.Settings, <Settings size={20} />, t('settings'))}
      </nav>
      <div className="p-3 border-t border-slate-100 dark:border-white/[0.06] space-y-0.5">
        <div className="flex items-center gap-3 px-2 py-1">
          <Avatar name={userName} src={userAvatar} size={36} />
          <div className="min-w-0">
            <p className="text-body font-semibold truncate text-slate-900 dark:text-white">{userName}</p>
            <p className="text-footnote text-slate-500 dark:text-slate-400">{userRole}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center gap-3 px-3 h-10 rounded-xl text-body font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
        >
          {darkMode ? <Sun size={18} className="text-amber-400" /> : <Moon size={18} />}
          <span>{darkMode ? t('lightMode') : t('darkMode')}</span>
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-3 px-3 h-10 rounded-xl text-body font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
        >
          <LogOut size={18} />
          <span>{t('signOut')}</span>
        </button>
      </div>
    </aside>
  );
};
