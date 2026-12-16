import { ageOn, formatAge } from '@shared/age';
import { childName, forChild } from '@shared/children';
import { formatAmount, nextChargeDate } from '@shared/constants';
import { todayISO, toISODate } from '@shared/dates';
import { isCurrentIllness } from '@shared/illness';
import { lastMonthSameDaysSpent, monthSpent, percentChange } from '@shared/spending';
import {
  type Caregiver,
  Category,
  type Expense,
  type GrowthRecord,
  type MedicalRecord,
  type Milestone,
  type TranslateFn,
  type Trip,
  type User,
} from '@shared/types';
import { getVaccinationStatus, readableTitle } from '@shared/vaccines';
import {
  Activity,
  ArrowRight,
  Cake,
  Calendar as CalendarIcon,
  CheckCircle,
  ChevronDown,
  DollarSign,
  Heart,
  Layers,
  Loader2,
  Map as MapIcon,
  Pencil,
  Pill,
  Search,
  SlidersHorizontal,
  Sparkles,
  Syringe,
  Thermometer,
} from 'lucide-react';
import type React from 'react';
import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useMedicineGlance } from '../../hooks/useMedicine';
import { saveCaregiver, saveHealthRecord } from '../../services/api';
import { getKhmerLunarDate } from '../../services/khmerCalendar';
import { lazyView } from '../../services/lazyView';
import { AddressCard } from '../AddressCard';
import { BoardEntryCard } from '../board/BoardEntryCard';
import { PolicyBanner } from '../board/PolicyBanner';
import { ChildSwitcher } from '../ChildSwitcher';
import { ChoresCard } from '../ChoresCard';
import { DatesCard } from '../DatesCard';
import { ask } from '../Dialog';
import { CustomizeHome } from '../home/CustomizeHome';
import { AttentionCard, LoansCard, SchoolCard } from '../home/FamilyCards';
import { GlucoseCard } from '../home/GlucoseCard';
import { type HomeCard, type HomeLayout, loadLayout, saveLayout } from '../home/homeLayout';
import { SetupCard } from '../home/SetupCard';
import { type TodayItem, TodayStrip } from '../home/TodayStrip';
import { MerchantIcon } from '../MerchantIcon';
import { MedicineCard } from '../medicine/MedicineCard';
import { Skeleton } from '../Skeleton';
import { Avatar } from '../shell/Avatar';
import { BellButton } from '../shell/ShellContext';
import {
  AREA_TONE,
  Badge,
  Button,
  Card,
  type CardTone,
  DatePicker,
  DeltaPill,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  List,
  ListRow,
  Modal,
  ProgressBar,
  RadioGroup,
  Section,
  Segmented,
  type Tone,
  uiLocale,
} from '../UI';

const IllnessTab = lazyView(() => import('../illness/IllnessTab').then((m) => ({ default: m.IllnessTab })));

interface Props {
  user: User;
  userAvatar?: string | null;
  expenses: Expense[];
  healthRecords: MedicalRecord[];
  trips: Trip[];
  milestones: Milestone[];
  growthRecords: GrowthRecord[];
  caregivers: Caregiver[];
  onNavigate: (category: Category, id?: string, type?: string, extra?: Record<string, string>) => void;
  onSearch: () => void;
  /** Opens Ask FamilyFlow (parents only). */
  onAsk?: () => void;
  onRefresh: () => void;
  t: TranslateFn;
  monthlyBudget: number;
  /** Give medicine or take a temperature now (the ➕ button); `n` changes each time it is asked. */
  quickRequest?: { mode: 'give' | 'check'; n: number } | null;
}

export const DashboardView: React.FC<Props> = ({
  user,
  userAvatar,
  expenses,
  healthRecords,
  trips,
  milestones,
  growthRecords,
  caregivers,
  onNavigate,
  onSearch,
  onAsk,
  onRefresh,
  t,
  monthlyBudget,
  quickRequest,
}) => {
  const [isChildEditModalOpen, setIsChildEditModalOpen] = useState(false);
  const [isSavingChild, setIsSavingChild] = useState(false);
  const [_isSyncing, _setIsSyncing] = useState(false);
  const [childFormData, setChildFormData] = useState<Partial<Caregiver>>({});
  const [activityFilter, setActivityFilter] = useState<'All' | 'Finance' | 'Health' | 'Development'>('All');
  const [feed, setFeed] = useState<'upcoming' | 'activity'>('upcoming');
  // This person's Home: the order of the cards and which wait under "More".
  const [layout, setLayout] = useState<HomeLayout>(() => loadLayout(user.username));
  const [customizing, setCustomizing] = useState(false);
  const changeLayout = (next: HomeLayout) => {
    setLayout(next);
    saveLayout(user.username, next);
  };
  const glance = useMedicineGlance(caregivers, t);

  // Monthly Spending Calculation
  const totalSpent = useMemo(() => {
    return monthSpent(expenses, todayISO());
  }, [expenses]);

  const _budgetProgress = monthlyBudget > 0 ? Math.min((totalSpent / monthlyBudget) * 100, 100) : 0;

  const _recentExpense = expenses.length > 0 ? expenses[0] : null;
  const _nextMilestone = milestones.filter((m) => !m.completed).sort((a, b) => a.ageMonth - b.ageMonth)[0];

  const illnessIds = useMemo(() => healthRecords.filter(isCurrentIllness).map((r) => r.id), [healthRecords]);
  const sickNow = illnessIds.length > 0;
  // The app icon's shortcuts ("/?quick=give", "/?quick=temp") open the sheet at once; the address is put back to "/".
  // The ➕ button asks for a sheet while Home may already be on screen.
  useEffect(() => {
    if (quickRequest) setQuick(quickRequest.mode);
  }, [quickRequest]);
  const [quick, setQuick] = useState<'give' | 'check' | null>(() => {
    const q = new URLSearchParams(window.location.search).get('quick');
    if (!q) return null;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    return q === 'give' ? 'give' : q === 'temp' ? 'check' : null;
  });

  const activeHealthIssues = useMemo(() => {
    return healthRecords
      .filter((r) => (r.type === 'Illness' || r.type === 'Medication') && (r.status === 'Active' || r.status === 'Recovering'))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [healthRecords]);

  const _nextAppointment = useMemo(() => {
    return healthRecords
      .filter((r) => r.status === 'Scheduled' && new Date(r.date) >= new Date(new Date().setHours(0, 0, 0, 0)))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];
  }, [healthRecords]);

  const todayKhmer = useMemo(() => getKhmerLunarDate(new Date()), []);
  // The child shown here is the one chosen in the switcher (the first one when the family has only one, or has not chosen).
  const { children: kids, child: childProfile, select: selectChild } = useActiveChild(caregivers);
  const latestGrowth = useMemo(
    () => [...forChild(growthRecords, childProfile?.id, kids)].sort((a, b) => a.date.localeCompare(b.date)).at(-1),
    [growthRecords, childProfile?.id, kids],
  );

  const upcomingEvents = useMemo(() => {
    const events: {
      id: string;
      title: string;
      date: string;
      type: 'Trip' | 'Health' | 'Vaccine' | 'Expense';
      icon: React.ReactNode;
      sub: string;
      color: string;
      isOverdue?: boolean;
    }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    trips
      .filter((t) => t.status === 'Upcoming' || t.status === 'Planning')
      .forEach((t) => {
        const d = new Date(t.startDate);
        if (d >= today) {
          events.push({
            id: t.id,
            title: t.title,
            date: t.startDate,
            type: 'Trip',
            icon: <MapIcon size={14} />,
            sub: t.location,
            color: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300',
          });
        }
      });

    // Exclude 'Active' status from upcoming list as requested
    healthRecords
      .filter((h) => h.status === 'Scheduled' || h.status === 'Overdue')
      .forEach((h) => {
        const d = new Date(h.date);
        const isScheduledButPast = h.status === 'Scheduled' && d < today;

        if (d >= today || h.status === 'Overdue' || isScheduledButPast) {
          events.push({
            id: h.id,
            title: readableTitle(h.title, t),
            date: h.date,
            type: 'Health',
            icon: h.type === 'Illness' ? <Thermometer size={14} /> : <Heart size={14} />,
            sub: h.doctorName || t(h.type.toLowerCase() as any),
            color: 'bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300',
            isOverdue: h.status === 'Overdue' || isScheduledButPast,
          });
        }
      });

    const children = caregivers.filter((c) => c.role === 'Child');
    const vaccines = childProfile ? getVaccinationStatus(childProfile, healthRecords, children.length, new Date(), 45) : null;
    for (const v of [...(vaccines?.overdue ?? []), ...(vaccines?.upcoming ?? [])]) {
      events.push({
        id: `vax-due-${v.name}-${v.ageMonths}`,
        title: t(v.name as any),
        date: v.dueDate,
        type: 'Vaccine',
        icon: <Syringe size={14} />,
        sub: `${v.ageMonths}m ${t('vaccine')}`,
        color: v.overdue
          ? 'bg-amber-100 text-amber-600 dark:text-amber-300 dark:bg-amber-900/30'
          : 'bg-blue-100 text-blue-600 dark:text-blue-300 dark:bg-blue-900/30',
        isOverdue: v.overdue,
      });
    }

    // Add Expenses (Subscriptions)
    expenses
      .filter((e) => e.isSubscription && e.status === 'Active')
      .forEach((e) => {
        const nextDate = nextChargeDate(e);
        const dateStr = toISODate(nextDate);

        events.push({
          id: e.id,
          title: e.title,
          date: dateStr,
          type: 'Expense',
          icon: <DollarSign size={14} />,
          sub: formatAmount(e),
          color: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300',
        });
      });

    return events.sort((a, b) => a.date.localeCompare(b.date));
  }, [trips, healthRecords, t, childProfile, caregivers, expenses]);

  const allActivities = useMemo(() => {
    const activity: any[] = [];
    expenses.forEach((e) => {
      activity.push({
        id: `exp-${e.id}`,
        rawId: e.id,
        date: e.date,
        title: e.title,
        type: 'Expense',
        amount: e.amount,
        amountText: formatAmount(e),
        icon: <DollarSign size={14} />,
        category: Category.Finance,
        expenseCategory: e.category,
      });
    });
    healthRecords.forEach((h) => {
      activity.push({
        id: `hlth-${h.id}`,
        rawId: h.id,
        date: h.date,
        title: readableTitle(h.title, t),
        type: h.type,
        icon: h.type === 'Illness' ? <Thermometer size={14} /> : h.type === 'Vaccine' ? <Syringe size={14} /> : <Heart size={14} />,
        category: Category.Health,
      });
    });
    milestones
      .filter((m) => m.completed && m.dateCompleted)
      .forEach((m) => {
        activity.push({
          id: `mil-${m.id}`,
          rawId: m.id,
          date: m.dateCompleted!,
          title: m.title,
          type: 'Milestone',
          icon: <CheckCircle size={14} />,
          category: Category.Development,
        });
      });
    growthRecords.forEach((g) => {
      activity.push({
        id: `growth-${g.id}`,
        rawId: g.id,
        date: g.date,
        title: `${g.heightCm}cm / ${g.weightKg}kg`,
        type: 'Growth',
        icon: <Activity size={14} />,
        category: Category.Development,
      });
    });
    return activity.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, healthRecords, milestones, growthRecords, t]);

  const displayedActivities = useMemo(() => {
    return allActivities
      .filter((item) => {
        if (activityFilter === 'All') return true;
        if (activityFilter === 'Finance') return item.category === Category.Finance;
        if (activityFilter === 'Health') return item.category === Category.Health;
        if (activityFilter === 'Development') return item.category === Category.Development;
        return true;
      })
      .slice(0, 8);
  }, [allActivities, activityFilter]);

  const childAge = ageOn(childProfile?.dateOfBirth, todayISO());
  const ageDisplay = childAge ? formatAge(childAge, t) : latestGrowth ? `${latestGrowth.ageMonths} ${t('months')}` : '';

  const getDuration = (dateStr: string) => {
    const start = new Date(dateStr);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const handleQuickRecover = async (record: MedicalRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await ask({ title: t('markRecoveredConfirm'), message: record.title, confirm: t('markRecovered'), cancel: t('cancel') });
    if (ok) {
      await saveHealthRecord({
        ...record,
        status: 'Recovered',
        endDate: todayISO(),
      });
      onRefresh();
    }
  };

  const handleChildSave = async () => {
    if (!childFormData.name || !childFormData.id) return;
    setIsSavingChild(true);
    try {
      const caregiverToSave: Caregiver = {
        id: childFormData.id,
        name: childFormData.name,
        role: childFormData.role || 'Child',
        phone: childFormData.phone || '',
        email: childFormData.email || '',
        accessLevel: childFormData.accessLevel || 'ViewOnly',
        lastActive: childFormData.lastActive || 'Just now',
        photoUrl: childFormData.photoUrl || '',
        dateOfBirth: childFormData.dateOfBirth || '',
        bloodType: childFormData.bloodType || '',
        allergies: childFormData.allergies || '',
        doctorName: childFormData.doctorName || '',
      };
      await saveCaregiver(caregiverToSave);
      onRefresh();
      setIsChildEditModalOpen(false);
    } catch (error) {
      console.error('Error saving child profile:', error);
    } finally {
      setIsSavingChild(false);
    }
  };

  const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
  const ACTIVITY_TONE: Record<string, Tone> = { Expense: 'green', Milestone: 'amber', Growth: 'teal' };
  const openEvent = (evt: (typeof upcomingEvents)[number]) => {
    let cat = Category.Health;
    if (evt.type === 'Trip') cat = Category.Planning;
    if (evt.type === 'Expense') cat = Category.Finance;
    if (evt.type === 'Vaccine' && childProfile) onNavigate(cat, 'vaccines', undefined, { member: childProfile.id });
    else onNavigate(cat, evt.id, evt.type);
  };
  // Spending so far this month against the same days of last month, and against the budget.
  const today = todayISO();
  const spendDelta = percentChange(totalSpent, lastMonthSameDaysSpent(expenses, today)) ?? Number.NaN;
  const budgetPct = monthlyBudget > 0 ? (totalSpent / monthlyBudget) * 100 : 0;
  const vaccineStatus = childProfile
    ? getVaccinationStatus(childProfile, healthRecords, caregivers.filter((c) => c.role === 'Child').length, new Date())
    : null;
  // Vaccines are on Home only while one is due or coming (overdue ones also show under "Needs attention"); once all are done, no tile.
  const vaccineDue = !!vaccineStatus && (vaccineStatus.overdue.length > 0 || vaccineStatus.upcoming.length > 0);
  const overdue = upcomingEvents.filter((e) => e.date < today).length;
  const nextEvent = upcomingEvents.find((e) => e.date >= today);
  const overdueText = t('overdueCount').replace('{n}', String(overdue));
  // A couple of overdue items first, then what's coming, so a long overdue list can't hide next week.
  const feedItems = [...upcomingEvents.filter((e) => e.date < today).slice(0, 2), ...upcomingEvents.filter((e) => e.date >= today)].slice(0, 6);

  // Today and tomorrow on one glance: the next dose, then appointments, payments and plans (overdue vaccines have their own card).
  const tomorrowIso = toISODate(new Date(Date.now() + 86_400_000));
  const todayItems: TodayItem[] = [
    ...(glance
      ? [
          {
            id: 'dose',
            icon: <Pill />,
            text: glance.line,
            when: glance.glance.due ? t('medDueNow') : '',
            tone: glance.glance.due ? ('red' as const) : ('plain' as const),
            onOpen: () => onNavigate(Category.Health, sickNow ? 'illness' : 'medicine'),
          },
        ]
      : []),
    ...upcomingEvents
      .filter((e) => (e.date === today || e.date === tomorrowIso) && !(e.type === 'Vaccine' && e.isOverdue))
      .slice(0, 4)
      .map((e) => ({
        id: `${e.type}-${e.id}`,
        icon: e.icon,
        text: e.title,
        when: e.date === today ? t('today') : t('tomorrow'),
        tone: e.isOverdue ? ('amber' as const) : ('plain' as const),
        onOpen: () => openEvent(e),
      })),
  ];

  // Home's cards, by name, so each person can order them and fold some away under "More" (components/home/homeLayout.ts).
  const cards: Record<HomeCard, React.ReactNode> = {
    medicine: <MedicineCard members={caregivers} t={t} skipIllnesses={illnessIds} onOpen={() => onNavigate(Category.Health, 'medicine')} />,
    glucose: <GlucoseCard caregivers={caregivers} t={t} onNavigate={onNavigate} />,
    setup: <SetupCard caregivers={caregivers} t={t} onNavigate={onNavigate} />,
    attention: <AttentionCard caregivers={caregivers} t={t} onNavigate={onNavigate} />,
    school: <SchoolCard caregivers={caregivers} t={t} onNavigate={onNavigate} />,
    loans: <LoansCard t={t} onNavigate={onNavigate} />,
    chores: <ChoresCard user={user} t={t} onOpen={() => onNavigate(Category.Chores)} />,
    address: <AddressCard t={t} onOpen={() => onNavigate(Category.Household)} />,
    dates: <DatesCard caregivers={caregivers} t={t} onOpen={() => onNavigate(Category.Dates)} />,
    policy: <PolicyBanner t={t} onOpen={() => onNavigate(Category.Board, undefined, undefined, { tab: 'plan' })} />,
    board: <BoardEntryCard caregivers={caregivers} t={t} onOpen={() => onNavigate(Category.Board)} />,
    health: activeHealthIssues.length > 0 && (
      <Section
        title={t('healthStatus')}
        action={
          <Button variant="ghost" size="sm" onClick={() => onNavigate(Category.Health)}>
            {t('health')}
          </Button>
        }
      >
        <div className="space-y-3">
          {activeHealthIssues.slice(0, 3).map((issue) => (
            <TaskCard
              key={issue.id}
              tone={AREA_TONE.health}
              eyebrow={t(issue.type.toLowerCase() as any)}
              title={readableTitle(issue.title, t)}
              chip={`${getDuration(issue.date)} ${t('days')}`}
              footer={
                issue.status === 'Active' ? (
                  <Button variant="secondary" size="sm" onClick={(e) => handleQuickRecover(issue, e)}>
                    {t('markRecovered')}
                  </Button>
                ) : (
                  <span className="text-footnote text-ink/70 dark:text-slate-300">{t(issue.status.toLowerCase() as any)}</span>
                )
              }
              onOpen={() => onNavigate(Category.Health, issue.id, issue.type)}
              openLabel={t('view')}
            />
          ))}
        </div>
      </Section>
    ),
    feed: (
      <Section
        title={feed === 'upcoming' ? t('upcoming') : t('recentActivity')}
        action={
          <Button variant="ghost" size="sm" onClick={() => onNavigate(feed === 'upcoming' ? Category.Calendar : Category.Analytics)}>
            {t('seeAll')}
          </Button>
        }
      >
        <Segmented
          className="mb-3"
          value={feed}
          onChange={setFeed}
          options={[
            { value: 'upcoming' as const, label: t('upcoming') },
            { value: 'activity' as const, label: t('recentActivity') },
          ]}
        />
        {feed === 'upcoming' ? (
          feedItems.length > 0 ? (
            <div className="space-y-3">
              {feedItems.map((evt) => (
                <TaskCard
                  key={evt.id}
                  tone={feedTone(evt.type)}
                  eyebrow={t(evt.type.toLowerCase() as any)}
                  title={evt.title}
                  chip={evt.date === today ? t('today') : fmt(evt.date)}
                  chipTone={evt.isOverdue ? 'warn' : undefined}
                  footer={<span className="text-footnote text-ink/70 dark:text-slate-300 truncate">{evt.sub}</span>}
                  onOpen={() => openEvent(evt)}
                  openLabel={t('view')}
                />
              ))}
            </div>
          ) : (
            <List>
              <EmptyState icon={<CalendarIcon />} title={t('noEvents')} />
            </List>
          )
        ) : (
          <>
            <Segmented
              className="mb-3"
              value={activityFilter}
              onChange={setActivityFilter}
              options={[
                { value: 'All' as const, label: t('all') },
                { value: 'Finance' as const, label: t('finance') },
                { value: 'Health' as const, label: t('health') },
                { value: 'Development' as const, label: t('development') },
              ]}
            />
            <List>
              {displayedActivities.length > 0 ? (
                displayedActivities.map((item) => (
                  <ListRow
                    key={item.id}
                    onClick={() => onNavigate(item.category, item.rawId, item.type)}
                    chevron={false}
                    leading={
                      item.type === 'Expense' ? (
                        <MerchantIcon title={item.title} category={item.expenseCategory} size="sm" />
                      ) : (
                        <IconTile icon={item.icon} tone={ACTIVITY_TONE[item.type] ?? 'red'} size="sm" />
                      )
                    }
                    title={item.title}
                    subtitle={`${t(item.type.toLowerCase() as any)} · ${fmt(item.date)}`}
                    trailing={item.amount ? <span className="font-semibold">−{item.amountText}</span> : undefined}
                  />
                ))
              ) : (
                <EmptyState icon={<Layers />} title={t('emptyActivityTitle')} message={t('emptyActivityMsg')} />
              )}
            </List>
          </>
        )}
      </Section>
    ),
  };

  return (
    <div className="space-y-6">
      {/* Greeting header: who is signed in, today's date, search and the notifications bell (adding is the ➕ in the tab bar). */}
      <header className="pt-1">
        <div className="flex items-center gap-3">
          <Avatar name={user.name} src={userAvatar} size={48} className="ring-2 ring-white dark:ring-white/10 shadow-sm" />
          {/* Up to two lines, so a long name or the Khmer greeting is never cut off. */}
          <h1 className="min-w-0 flex-1 line-clamp-2 text-headline font-bold leading-snug text-slate-900 dark:text-white">
            {t('hiName').replace('{name}', user.name.replace(/\s*\(.*\)$/, '').split(' ')[0])}
          </h1>
          {onAsk && <IconButton label={t('askTitle')} icon={<Sparkles />} variant="filled" onClick={onAsk} />}
          <IconButton label={t('searchTitle')} icon={<Search />} variant="filled" onClick={onSearch} />
          <BellButton />
        </div>
        {/* The whole lunar date, on its own lines so nothing is cut off, with the matching solar date. */}
        {todayKhmer.fullDate && (
          <p className="mt-3 text-callout font-semibold leading-relaxed text-slate-700 dark:text-slate-200">
            {todayKhmer.fullDate}
            {todayKhmer.gregorianDateKh && (
              <span className="block text-footnote font-normal text-slate-500 dark:text-slate-400">{todayKhmer.gregorianDateKh}</span>
            )}
          </p>
        )}
      </header>

      <TodayStrip
        t={t}
        items={todayItems}
        overdue={overdue ? overdueText : undefined}
        nextUp={nextEvent && nextEvent.date > today ? t('nextUp').replace('{title}', nextEvent.title).replace('{date}', fmt(nextEvent.date)) : undefined}
        onOpenCalendar={() => onNavigate(Category.Calendar)}
      />

      {/* What is worth a number: this month's spending (no "-100%" before anything is spent) and the child. The upcoming list has its
          own place below, and vaccines only show while one is due. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* No "$0 spent" before the family has added a single expense: Finance says how to start. */}
        {expenses.length > 0 && (
          <MetricCard
            label={t('spentThisMonth')}
            value={`$${totalSpent.toFixed(0)}`}
            pill={totalSpent > 0 ? <DeltaPill percent={spendDelta} goodWhenUp={false} /> : undefined}
            note={totalSpent > 0 && Number.isFinite(spendDelta) ? t('vsLastMonth') : undefined}
            progress={monthlyBudget > 0 && totalSpent > 0 ? budgetPct : undefined}
            progressTone={budgetPct >= 100 ? 'red' : budgetPct >= 80 ? 'amber' : 'primary'}
            progressLabel={monthlyBudget > 0 && totalSpent > 0 ? t('budgetUsedPct').replace('{pct}', String(Math.round(budgetPct))) : undefined}
            onClick={() => onNavigate(Category.Finance)}
          />
        )}
        {vaccineDue && vaccineStatus && (
          <MetricCard
            label={t('vaccinesDone')}
            value={`${vaccineStatus.totalDone}/${vaccineStatus.totalScheduled}`}
            pill={vaccineStatus.overdue.length ? <Badge color="yellow">{vaccineStatus.overdue.length} ⚠</Badge> : undefined}
            progress={vaccineStatus.progressPercent}
            progressTone="sky"
            onClick={() => childProfile && onNavigate(Category.Health, 'vaccines', undefined, { member: childProfile.id })}
          />
        )}
        {childProfile && (
          <Card
            tone={AREA_TONE.family}
            onClick={() => onNavigate(Category.Children)}
            // Never alone in half a row: full width on a phone unless exactly one card sits beside it.
            className={(expenses.length > 0 ? 1 : 0) + (vaccineDue && vaccineStatus ? 1 : 0) !== 1 ? 'col-span-2 lg:col-span-1' : ''}
          >
            <div className="flex items-center gap-2.5">
              <Avatar name={childProfile.name} src={childProfile.photoUrl} size={40} />
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold text-ink dark:text-white truncate">{childName(childProfile)}</p>
                <p className="text-caption text-ink/70 dark:text-slate-300 flex items-center gap-1 truncate">
                  <Cake size={12} /> {ageDisplay}
                </p>
              </div>
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <p className="text-footnote font-semibold tabular-nums text-ink dark:text-white">
                {latestGrowth ? (
                  `${latestGrowth.heightCm} cm · ${latestGrowth.weightKg} kg`
                ) : (
                  <span className="font-normal text-ink/70 dark:text-slate-300">{t('addGrowth')}</span>
                )}
              </p>
              <IconButton
                label={t('editProfile')}
                icon={<Pencil />}
                size="sm"
                variant="filled"
                onClick={(e) => {
                  e.stopPropagation();
                  setChildFormData(childProfile);
                  setIsChildEditModalOpen(true);
                }}
              />
            </div>
          </Card>
        )}
      </div>

      <ChildSwitcher kids={kids} active={childProfile} onSelect={selectChild} t={t} />

      {/* While someone is ill: the illness with its medicines, to give a dose or write down a temperature from Home. */}
      {(sickNow || quick) && (
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <IllnessTab
            home
            start={quick}
            startKey={quickRequest?.n}
            onSheetClosed={() => setQuick(null)}
            t={t}
            userName={user.name}
            members={caregivers}
            memberId="all"
            health={healthRecords}
            growth={growthRecords}
            onHealthChanged={onRefresh}
            onOpenIllness={() => onNavigate(Category.Health)}
          />
        </Suspense>
      )}
      {/* The cards in this person's order; the folded ones under "More", with the way to change both. */}
      {layout.order
        .filter((c) => !layout.more.includes(c))
        .map((c) => (
          <Fragment key={c}>{cards[c]}</Fragment>
        ))}
      <details className="group rounded-3xl bg-white/60 px-4 py-2 dark:bg-white/[0.04]">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-headline font-semibold text-ink dark:text-white">
          {t('homeMore')}
          <ChevronDown size={18} className="transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-4 pb-3 pt-2">
          {layout.order
            .filter((c) => layout.more.includes(c))
            .map((c) => (
              <Fragment key={c}>{cards[c]}</Fragment>
            ))}
        </div>
      </details>
      <Button variant="ghost" className="w-full" icon={<SlidersHorizontal />} onClick={() => setCustomizing(true)}>
        {t('homeCustomize')}
      </Button>
      {customizing && <CustomizeHome t={t} layout={layout} onChange={changeLayout} onClose={() => setCustomizing(false)} />}

      <Modal
        isOpen={isChildEditModalOpen}
        onClose={() => setIsChildEditModalOpen(false)}
        title={t('editProfile')}
        footer={
          <Button
            size="lg"
            className="w-full"
            onClick={handleChildSave}
            disabled={isSavingChild}
            icon={isSavingChild ? <Loader2 className="animate-spin" /> : undefined}
          >
            {isSavingChild ? t('saving') : t('save')}
          </Button>
        }
      >
        <div className="flex justify-center mb-4">
          <Avatar name={childFormData.name || t('children')} src={childFormData.photoUrl} size={88} />
        </div>
        <Input label={t('name')} value={childFormData.name || ''} onChange={(e) => setChildFormData({ ...childFormData, name: e.target.value })} />
        <DatePicker
          label={t('birthday')}
          value={childFormData.dateOfBirth || ''}
          onChange={(e) => setChildFormData({ ...childFormData, dateOfBirth: e.target.value })}
        />
        <RadioGroup
          label={t('bloodType')}
          options={['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((b) => ({ value: b, label: b }))}
          value={childFormData.bloodType || ''}
          onChange={(v) => setChildFormData({ ...childFormData, bloodType: v })}
          gridCols={4}
        />
        <Input
          label={t('allergies')}
          value={childFormData.allergies || ''}
          onChange={(e) => setChildFormData({ ...childFormData, allergies: e.target.value })}
        />
      </Modal>
    </div>
  );
};

/** A summary number with an optional change pill and progress bar (the reference dashboard's top cards). */
const MetricCard: React.FC<{
  label: string;
  value: string;
  pill?: React.ReactNode;
  note?: string;
  progress?: number;
  progressTone?: 'primary' | 'green' | 'amber' | 'red' | 'sky';
  progressLabel?: string;
  onClick?: () => void;
}> = ({ label, value, pill, note, progress, progressTone = 'primary', progressLabel, onClick }) => (
  <Card onClick={onClick}>
    <p className="text-footnote font-semibold text-slate-600 dark:text-slate-300 truncate first-letter:uppercase">{label}</p>
    {/* The number is never cut off: the change pill moves under it when both don't fit. */}
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
      <span className="text-[1.75rem] leading-none font-bold tabular-nums text-slate-900 dark:text-white">{value}</span>
      {pill}
    </div>
    {note && <p className="mt-1.5 text-caption text-slate-500 dark:text-slate-400 line-clamp-2">{note}</p>}
    {progress !== undefined && (
      <>
        <ProgressBar className="mt-3" value={progress} tone={progressTone} label={progressLabel ?? label} />
        {progressLabel && <p className="mt-1 text-caption text-slate-500 dark:text-slate-400 truncate">{progressLabel}</p>}
      </>
    )}
  </Card>
);

/** An upcoming item's card colour: the part of family life it belongs to (UI.tsx AREA_TONE). */
const feedTone = (type: string): CardTone =>
  type === 'Health' || type === 'Vaccine' ? AREA_TONE.health : type === 'Expense' ? AREA_TONE.money : type === 'Trip' ? AREA_TONE.home : AREA_TONE.family;

/** A pastel card for one thing to do or remember, with a date chip and a round "open" button. */
const TaskCard: React.FC<{
  tone: CardTone;
  eyebrow: string;
  title: string;
  chip?: string;
  chipTone?: 'warn';
  footer?: React.ReactNode;
  onOpen: () => void;
  openLabel: string;
}> = ({ tone, eyebrow, title, chip, chipTone, footer, onOpen, openLabel }) => (
  <Card tone={tone} onClick={onOpen}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-caption font-semibold text-ink/70 dark:text-slate-300">{eyebrow}</p>
        <p className="mt-0.5 text-headline text-ink dark:text-white line-clamp-2">{title}</p>
      </div>
      {chip && (
        <span
          className={`shrink-0 inline-flex items-center h-8 px-3 rounded-full border-[1.5px] text-footnote font-semibold tabular-nums ${
            chipTone === 'warn'
              ? 'border-amber-600 text-amber-800 bg-amber-100 dark:border-amber-400 dark:text-amber-200 dark:bg-amber-500/15'
              : 'border-ink/70 text-ink dark:border-white/40 dark:text-white'
          }`}
        >
          {chip}
        </span>
      )}
    </div>
    <div className="mt-3 flex items-center justify-between gap-3">
      <div className="min-w-0">{footer}</div>
      <span
        aria-hidden="true"
        title={openLabel}
        className="pop-sm shrink-0 size-10 rounded-full bg-raised text-ink dark:text-white flex items-center justify-center"
      >
        <ArrowRight size={18} />
      </span>
    </div>
  </Card>
);
