import { type Lang, type NotifKind, renderNotification } from '@shared/notifCopy';
import type { TranslateFn } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  BellRing,
  Cake,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  Droplet,
  FileText,
  GraduationCap,
  Heart,
  HeartPulse,
  Hourglass,
  Map as MapIcon,
  PiggyBank,
  Pill,
  Plane,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Siren,
  Syringe,
  Target,
  Thermometer,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { BOOTSTRAP_KEY, NOTIFICATIONS_KEY } from '../../hooks';
import { type AppNotification, markNotificationsRead } from '../../services/api';
import { EmptyState, IconButton, IconTile, List, ListRow, PageHero, Section } from '../UI';

interface Props {
  notifications: AppNotification[];
  loading: boolean;
  lang: Lang;
  t: TranslateFn;
  pushOn: boolean;
  onOpen: (url: string) => void;
  onSetupPush: () => void;
}

const ICONS: Record<NotifKind, React.ReactNode> = {
  visitToday: <CalendarClock />,
  visitTomorrow: <CalendarClock />,
  healthReminder: <Heart />,
  tripToday: <MapIcon />,
  tripTomorrow: <MapIcon />,
  vaccinesDue: <Syringe />,
  renewalTomorrow: <Wallet />,
  trialEnds: <Hourglass />,
  priceUp: <TrendingUp />,
  loanDue: <Wallet />,
  loanOverdue: <Wallet />,
  policyDue: <ShieldCheck />,
  policyOverdue: <ShieldCheck />,
  policyPayout: <ShieldCheck />,
  billDue: <Droplet />,
  billOverdue: <Droplet />,
  usualSoon: <Wallet />,
  usualLate: <Wallet />,
  pocketRequest: <PiggyBank />,
  pocketDecision: <PiggyBank />,
  pocketAllowance: <PiggyBank />,
  supplyLow: <ShoppingCart />,
  eventDue: <CalendarClock />,
  savingsDue: <PiggyBank />,
  savingsLate: <PiggyBank />,
  familyMeeting: <Users />,
  familyAdded: <Users />,
  budgetWarning: <PiggyBank />,
  weeklySummary: <BarChart3 />,
  birthday: <Cake />,
  familyDate: <Heart />,
  tripTask: <Plane />,
  choreDue: <ClipboardCheck />,
  choreSoon: <ClipboardCheck />,
  choreOverdue: <ClipboardCheck />,
  homeworkDue: <GraduationCap />,
  homeworkOverdue: <GraduationCap />,
  schoolEvent: <GraduationCap />,
  documentExpiring: <FileText />,
  documentExpired: <FileText />,
  goalDue: <Target />,
  medDue: <Pill />,
  medLate: <Pill />,
  medEnds: <Pill />,
  illDoseOk: <Pill />,
  illTempCheck: <Thermometer />,
  illBetter: <HeartPulse />,
  illMissingDose: <Pill />,
  illDayReview: <ClipboardCheck />,
  illDoctorNow: <Siren />,
  illDoctorDays: <Siren />,
  weighAgain: <Scale />,
  doseGiven: <Pill />,
  doseUndone: <Pill />,
  tempLogged: <Thermometer />,
  morningBrief: <Bell />,
  test: <Activity />,
};

const ago = (iso: string, lang: Lang) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(lang === 'km' ? 'km' : 'en', { numeric: 'auto' });
  if (mins < 60) return rtf.format(-Math.max(mins, 0), 'minute');
  if (mins < 60 * 24) return rtf.format(-Math.round(mins / 60), 'hour');
  return rtf.format(-Math.round(mins / 1440), 'day');
};

/** The family inbox. Everything that was pushed to a phone is kept here too, so nothing is lost if a banner was swiped away. */
export const AlertsView: React.FC<Props> = ({ notifications, loading, lang, t, pushOn, onOpen, onSetupPush }) => {
  const qc = useQueryClient();
  const unread = notifications.filter((n) => !n.read);
  const earlier = useMemo(() => notifications.filter((n) => n.read), [notifications]);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }), qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY })]);

  const markAll = async () => {
    qc.setQueryData<AppNotification[]>(NOTIFICATIONS_KEY, (old) => old?.map((n) => ({ ...n, read: true })));
    await markNotificationsRead({ all: true }).catch(() => {});
    refresh();
  };

  const open = async (n: AppNotification) => {
    if (!n.read) {
      qc.setQueryData<AppNotification[]>(NOTIFICATIONS_KEY, (old) => old?.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      markNotificationsRead({ ids: [n.id] }).then(refresh, () => {});
    }
    onOpen(n.url);
  };

  const row = (n: AppNotification) => {
    const { title, body } = renderNotification(lang, n.kind, n.params);
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => open(n)}
        className="w-full text-left flex gap-3 px-4 py-3 min-h-[64px] transition-colors active:bg-slate-100 dark:active:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/[0.03]"
      >
        <IconTile icon={ICONS[n.kind]} tone={n.read ? 'gray' : 'primary'} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`text-footnote font-semibold truncate ${n.read ? 'text-slate-500 dark:text-slate-400' : 'text-primary'}`}>{title}</span>
            <span className="text-caption text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">{ago(n.createdAt, lang)}</span>
          </span>
          <span className={`block text-body mt-0.5 ${n.read ? 'text-slate-500 dark:text-slate-400' : 'font-medium text-slate-900 dark:text-white'}`}>
            {body}
          </span>
        </span>
        {!n.read && (
          <span className="size-2.5 mt-1.5 rounded-full bg-primary shrink-0">
            <span className="sr-only">{t('newLabel')}</span>
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <PageHero
        title={t('notifications')}
        subtitle={unread.length ? `${unread.length} ${t('newLabel')}` : undefined}
        action={unread.length > 0 && <IconButton label={t('markAllRead')} icon={<CheckCheck />} variant="tinted" onClick={markAll} />}
      />

      {!pushOn && (
        <List>
          <ListRow onClick={onSetupPush} leading={<IconTile icon={<BellRing />} tone="primary" />} title={t('pushNotifications')} subtitle={t('pushDesc')} />
        </List>
      )}

      {loading && notifications.length === 0 ? (
        <List>
          <p className="p-8 text-center text-footnote text-slate-500 dark:text-slate-400">{t('loading')}</p>
        </List>
      ) : notifications.length === 0 ? (
        <List>
          <EmptyState icon={<Bell />} title={t('noNotifications')} />
        </List>
      ) : (
        <>
          {unread.length > 0 && <List>{unread.map(row)}</List>}
          {earlier.length > 0 && (
            <Section title={t('earlier')}>
              <List>{earlier.map(row)}</List>
            </Section>
          )}
        </>
      )}
    </div>
  );
};
