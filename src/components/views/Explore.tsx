import { addDays, todayISO } from '@shared/dates';
import { documentStatus } from '@shared/documents';
import { assignmentCounts } from '@shared/education';
import { addressLineFor } from '@shared/household';
import { loanState, nextDue } from '@shared/loans';
import { allSettled, balances, MONEYS, settleUp } from '@shared/sharedCosts';
import { openItems, supplyState } from '@shared/shopping';
import { monthSpent } from '@shared/spending';
import { type Caregiver, Category, type Expense, type GrowthRecord, type MedicalRecord, type Milestone, type TranslateFn, type Trip } from '@shared/types';
import { getVaccinationStatus } from '@shared/vaccines';
import {
  Activity,
  Baby,
  BarChart3,
  Calendar,
  CalendarHeart,
  ChevronRight,
  ClipboardCheck,
  DollarSign,
  FileText,
  GraduationCap,
  HandCoins,
  Heart,
  Landmark,
  Map as MapIcon,
  MapPin,
  PiggyBank,
  Plane,
  Search,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Target,
  Trophy,
  Users,
} from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useBoardSummary } from '../../hooks/useBoard';
import { useChores } from '../../hooks/useChores';
import { useOccurrences } from '../../hooks/useFamilyDates';
import { useHousehold } from '../../hooks/useHousehold';
import { useLoans } from '../../hooks/useLoans';
import { useMedicineGlance } from '../../hooks/useMedicine';
import { usePocket } from '../../hooks/usePocket';
import { useRecords } from '../../hooks/useRecords';
import { AREA_TONE, Card, IconButton, PageHero, Section, type Tone, uiLocale } from '../UI';

interface Props {
  expenses: Expense[];
  healthRecords: MedicalRecord[];
  growthRecords: GrowthRecord[];
  milestones: Milestone[];
  trips: Trip[];
  caregivers: Caregiver[];
  monthlyBudget: number;
  t: TranslateFn;
  onNavigate: (category: Category, id?: string, type?: string) => void;
  onSearch?: () => void;
  /** Opens Ask FamilyFlow (parents only). */
  onAsk?: () => void;
}

/** The four groups Explore is split into, in this order (Health moves to the top while a medicine course is current). */
type Group = 'family' | 'health' | 'money' | 'home';
const GROUPS: Group[] = ['family', 'health', 'money', 'home'];
const GROUP_TITLE: Record<Group, string> = { family: 'exploreGroupFamily', health: 'exploreGroupHealth', money: 'exploreGroupMoney', home: 'exploreGroupHome' };

interface Tile {
  category: Category;
  group: Group;
  icon: React.ReactNode;
  tone: Tone;
  summary: string;
  /** Optional shortcut straight to a specific record. */
  shortcut?: { label: string; id: string; type?: string };
  /** What to open inside the screen when the tile is tapped (Health opens its medicine tab while a course is current). */
  open?: string;
  progress?: number;
  alert?: boolean;
}

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { month: 'short', day: 'numeric' });

/** The hub for every module. Each tile shows something live from its data and can jump straight to the record behind it. */

export const ExploreView: React.FC<Props> = ({
  expenses,
  healthRecords,
  growthRecords,
  milestones,
  trips,
  caregivers,
  monthlyBudget,
  t,
  onNavigate,
  onSearch,
  onAsk,
}) => {
  const [nextDate] = useOccurrences(caregivers, 366);
  const { data: chores } = useChores();
  const openChores = chores ? chores.runs.filter((r) => r.status === 'open').length : 0;
  const choresLine = chores?.chores.length ? (openChores ? `${openChores} ${t('chOpen').toLowerCase()}` : t('chNothingToday')) : t('choresDesc');
  const { data: school } = useRecords(['assignment', 'document', 'goal', 'shoppingItem', 'supply', 'sharedCost', 'settlement']);
  const shopping = useMemo(() => {
    const day = todayISO();
    const toBuy = openItems(school?.shoppingItem ?? []).length;
    const runningOut = (school?.supply ?? []).filter((sp) => supplyState(sp, day).state !== 'ok').length;
    const parts = [toBuy ? t('exploreToBuy').replace('{n}', String(toBuy)) : '', runningOut ? t('exploreRunningOut').replace('{n}', String(runningOut)) : ''];
    return { line: parts.filter(Boolean).join(' · ') || t('shSubtitle'), alert: runningOut > 0 };
  }, [school?.shoppingItem, school?.supply, t]);
  const sharedLine = useMemo(() => {
    const costs = school?.sharedCost ?? [];
    if (!costs.length) return t('scSubtitle');
    const books = balances(costs, school?.settlement ?? []);
    if (allSettled(books)) return t('exploreAllSettled');
    const transfers = MONEYS.reduce((n, m) => n + settleUp(books[m] ?? [], m).length, 0);
    return t('exploreToSettle').replace('{n}', String(transfers));
  }, [school?.sharedCost, school?.settlement, t]);
  const kidsCount = caregivers.filter((c) => c.role === 'Child').length;
  const { data: board } = useBoardSummary(kidsCount > 0);
  const boardLine = board
    ? board.pending
      ? t('boardPendingBanner').replace('{n}', String(board.pending))
      : t('boardGoalPct').replace('{n}', String(Math.min(100, Math.round((board.goal.currentPoints / Math.max(1, board.goal.targetPoints)) * 100))))
    : t('boardTagline');
  const { data: pocket } = usePocket(kidsCount > 0);
  const pocketWaiting = (pocket?.children ?? []).reduce((n, c) => n + c.requests.filter((r) => r.status === 'pending').length, 0);
  const pocketLine = pocketWaiting ? t('explorePocketWaiting').replace('{n}', String(pocketWaiting)) : t('pmSubtitle');
  const medicalMissing = caregivers.filter((c) => !c.bloodType?.trim() || !c.allergies?.trim()).length;
  const medicalLine = medicalMissing ? t('exploreMedicalMissing').replace('{n}', String(medicalMissing)) : t('medSubtitle');
  const docAlerts = (school?.document ?? []).filter((d) => ['expired', 'soon'].includes(documentStatus(d, todayISO()))).length;
  const activeGoals = (school?.goal ?? []).filter((g) => g.status === 'active');
  const homework = assignmentCounts(school?.assignment ?? [], todayISO());
  const schoolLine = homework.overdue
    ? `${homework.overdue} ${t('eduOverdue').toLowerCase()}`
    : homework.open
      ? `${homework.open} ${t('eduOpenHomework').toLowerCase()}`
      : t('eduSubtitle');
  const medicine = useMedicineGlance(caregivers, t);
  const { data: loanDoc } = useLoans();
  const loanTile = useMemo(() => {
    const day = todayISO();
    const loans = loanDoc?.loans ?? [];
    const late = loans.reduce((n, l) => n + loanState(l, loanDoc?.payments ?? [], day).overdue.length, 0);
    const next = nextDue(loans, loanDoc?.payments ?? [], day);
    return {
      late,
      line: late ? `${late} ${t('eduOverdue').toLowerCase()}` : next ? `${shortDate(next.due.date)} · ${next.loan.name}` : t('loansSubtitle'),
    };
  }, [loanDoc, t]);
  const { data: household } = useHousehold();
  const home = household?.locations[0];
  const homeLine = home ? addressLineFor(home, uiLocale() === 'en' ? 'en' : 'km') || home.label : '';
  const tiles = useMemo<Tile[]>(() => {
    const today = todayISO();
    const weekEnd = addDays(today, 7);
    const children = caregivers.filter((c) => c.role === 'Child');

    const nextVisit = healthRecords.filter((r) => r.status === 'Scheduled' && r.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    const overdueVaccines = children.reduce((n, c) => n + (getVaccinationStatus(c, healthRecords, children.length, new Date())?.overdue.length ?? 0), 0);

    const spentSoFar = monthSpent(expenses, today);
    const latestGrowth = [...growthRecords].sort((a, b) => b.date.localeCompare(a.date))[0];
    const nextTrip = trips
      .filter((tr) => (tr.status === 'Upcoming' || tr.status === 'Planning') && tr.startDate >= today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
    const weekEvents =
      healthRecords.filter((r) => r.status === 'Scheduled' && r.date >= today && r.date <= weekEnd).length +
      trips.filter((tr) => tr.startDate >= today && tr.startDate <= weekEnd).length;
    const doneMilestones = milestones.filter((m) => m.completed).length;

    const list: Tile[] = [
      {
        category: Category.Board,
        group: 'family',
        icon: <Trophy size={22} />,
        tone: 'amber',
        summary: boardLine,
        alert: (board?.pending ?? 0) > 0,
      },
      {
        category: Category.Children,
        group: 'family',
        icon: <Baby size={22} />,
        tone: 'pink',
        summary: children.length ? `${children.length} ${t(children.length === 1 ? 'childCount' : 'childrenCount')}` : t('childrenSubtitle'),
      },
      {
        category: Category.Education,
        group: 'family',
        icon: <GraduationCap size={22} />,
        tone: 'purple',
        summary: schoolLine,
        alert: homework.overdue > 0,
      },
      {
        category: Category.Health,
        group: 'health',
        icon: <Heart size={22} />,
        tone: 'red',
        // While a medicine course is current, Health leads with the next dose and opens on the medicine tab.
        summary: medicine
          ? medicine.line
          : overdueVaccines > 0
            ? `${overdueVaccines} ${t(overdueVaccines === 1 ? 'vaccineDueCount' : 'vaccinesDueCount')}`
            : nextVisit
              ? `${shortDate(nextVisit.date)} · ${nextVisit.title}`
              : t('noUpcoming'),
        alert: medicine ? medicine.glance.due || overdueVaccines > 0 : overdueVaccines > 0,
        shortcut: nextVisit ? { label: nextVisit.title, id: nextVisit.id } : undefined,
        open: medicine ? 'medicine' : undefined,
      },
      {
        category: Category.Development,
        group: 'family',
        icon: <Activity size={22} />,
        tone: 'teal',
        summary: latestGrowth ? `${latestGrowth.heightCm} cm · ${latestGrowth.weightKg} kg` : `${doneMilestones}/${milestones.length} ${t('milestones')}`,
        shortcut: latestGrowth ? { label: shortDate(latestGrowth.date), id: latestGrowth.id, type: 'Growth' } : undefined,
      },
      {
        category: Category.Finance,
        group: 'money',
        icon: <DollarSign size={22} />,
        tone: 'amber',
        summary: `$${spentSoFar.toFixed(0)} ${t('spentThisMonth')}`,
        progress: monthlyBudget > 0 ? Math.min(100, (spentSoFar / monthlyBudget) * 100) : undefined,
        alert: monthlyBudget > 0 && spentSoFar > monthlyBudget,
      },
      {
        category: Category.Loans,
        group: 'money',
        icon: <Landmark size={22} />,
        tone: 'amber',
        summary: loanTile.line,
        alert: loanTile.late > 0,
      },
      {
        category: Category.SharedCosts,
        group: 'money',
        icon: <HandCoins size={22} />,
        tone: 'amber',
        summary: sharedLine,
      },
      {
        category: Category.Shopping,
        group: 'home',
        icon: <ShoppingCart size={22} />,
        tone: 'teal',
        summary: shopping.line,
        alert: shopping.alert,
      },
      {
        category: Category.Pocket,
        group: 'family',
        icon: <PiggyBank size={22} />,
        tone: 'pink',
        summary: pocketLine,
        alert: pocketWaiting > 0,
      },
      {
        category: Category.Goals,
        group: 'money',
        icon: <Target size={22} />,
        tone: 'green',
        summary: activeGoals.length ? `${activeGoals.length} ${t('goalActiveCount')}` : t('goalsSubtitle'),
      },
      {
        category: Category.Documents,
        group: 'home',
        icon: <FileText size={22} />,
        tone: 'gray',
        summary: docAlerts ? `${docAlerts} ${t('docNeedAttention')}` : t('docSubtitle'),
        alert: docAlerts > 0,
      },
      {
        category: Category.Planning,
        group: 'home',
        icon: <MapIcon size={22} />,
        tone: 'blue',
        summary: nextTrip ? `${shortDate(nextTrip.startDate)} · ${nextTrip.title}` : t('noUpcoming'),
      },
      {
        category: Category.Calendar,
        group: 'home',
        icon: <Calendar size={22} />,
        tone: 'purple',
        summary: `${weekEvents} ${t(weekEvents === 1 ? 'eventThisWeek' : 'eventsThisWeek')}`,
      },
      {
        category: Category.Dates,
        group: 'family',
        icon: <CalendarHeart size={22} />,
        tone: 'pink',
        summary: nextDate
          ? `${nextDate.title} · ${nextDate.days === 0 ? t('datesToday') : nextDate.days === 1 ? t('datesTomorrow') : t('datesInDays').replace('{n}', String(nextDate.days))}`
          : t('familyDatesDesc'),
      },
      {
        category: Category.Chores,
        group: 'home',
        icon: <ClipboardCheck size={22} />,
        tone: 'purple',
        summary: choresLine,
      },
      {
        category: Category.Household,
        group: 'home',
        icon: <MapPin size={22} />,
        tone: 'green',
        summary: homeLine || t('householdDesc'),
      },
      {
        category: Category.MedicalCard,
        group: 'health',
        icon: <Stethoscope size={22} />,
        tone: 'red',
        summary: medicalLine,
      },
      {
        category: Category.TripPlan,
        group: 'home',
        icon: <Plane size={22} />,
        tone: 'indigo',
        summary: t('italyTripDesc'),
      },
      {
        category: Category.Caregivers,
        group: 'family',
        icon: <Users size={22} />,
        tone: 'orange',
        summary: `${caregivers.length} ${t(caregivers.length === 1 ? 'memberCount' : 'membersCount')}`,
      },
      {
        category: Category.Analytics,
        group: 'money',
        icon: <BarChart3 size={22} />,
        tone: 'gray',
        summary: t('analyticsDesc'),
      },
    ];
    // While a medicine course is current Health comes first.
    if (medicine) return [...list.filter((tile) => tile.category === Category.Health), ...list.filter((tile) => tile.category !== Category.Health)];
    return list;
  }, [
    boardLine,
    board?.pending,
    sharedLine,
    shopping,
    pocketLine,
    pocketWaiting,
    medicalLine,
    expenses,
    healthRecords,
    growthRecords,
    milestones,
    trips,
    caregivers,
    monthlyBudget,
    nextDate,
    homeLine,
    choresLine,
    schoolLine,
    homework.overdue,
    loanTile.late,
    loanTile.line,
    docAlerts,
    activeGoals.length,
    medicine,
    t,
  ]);

  const sections = useMemo(() => {
    const order = medicine ? (['health', 'family', 'money', 'home'] as Group[]) : GROUPS;
    return order.map((group) => ({ group, list: tiles.filter((tile) => tile.group === group) })).filter((sec) => sec.list.length > 0);
  }, [tiles, medicine]);

  return (
    <div className="space-y-6">
      <PageHero
        title={t('explore')}
        subtitle={t('exploreDesc')}
        action={
          onSearch || onAsk ? (
            <div className="flex items-center gap-2">
              {onAsk && <IconButton label={t('askTitle')} icon={<Sparkles />} variant="filled" onClick={onAsk} />}
              {onSearch && <IconButton label={t('searchTitle')} icon={<Search />} variant="filled" onClick={onSearch} />}
            </div>
          ) : undefined
        }
      />
      {sections.map(({ group, list }) => (
        <Section key={group} title={t(GROUP_TITLE[group] as any)}>
          <ul className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
            {list.map((tile, i) => (
              <li key={tile.category} className={i === list.length - 1 && list.length % 2 === 1 ? 'col-span-2 md:col-span-1' : ''}>
                <Card noPadding tone={AREA_TONE[group]} className="overflow-hidden h-full">
                  <button
                    type="button"
                    onClick={() => onNavigate(tile.category, tile.open)}
                    className="w-full text-left p-4 flex flex-col gap-3 min-h-[132px] active:bg-white/40 dark:active:bg-white/5"
                  >
                    <span className="flex items-center justify-between">
                      <span className="pop-sm inline-flex size-11 items-center justify-center rounded-full bg-raised text-ink dark:text-white">
                        {tile.icon}
                      </span>
                      <ChevronRight size={18} className="text-ink/60 dark:text-slate-500" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-headline text-ink dark:text-white">{t(tile.category.toLowerCase() as any)}</span>
                      <span
                        className={`block text-footnote mt-0.5 ${tile.alert ? 'text-amber-800 dark:text-amber-300 font-semibold' : 'text-ink/70 dark:text-slate-300'}`}
                      >
                        {tile.summary}
                      </span>
                    </span>
                    {tile.progress !== undefined && (
                      <span
                        className="block h-2.5 rounded-full bg-white/70 dark:bg-white/10 overflow-hidden"
                        role="progressbar"
                        aria-valuenow={Math.round(tile.progress)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={t('ofBudget')}
                      >
                        <span
                          className={`block h-full rounded-full bar-stripes ${tile.alert ? 'bg-red-500' : 'bg-primary'}`}
                          style={{ width: `${tile.progress}%` }}
                        />
                      </span>
                    )}
                  </button>
                  {tile.shortcut && (
                    <button
                      type="button"
                      onClick={() => onNavigate(tile.category, tile.shortcut!.id, tile.shortcut!.type ?? '')}
                      className="w-full px-4 min-h-[44px] border-t border-ink/10 dark:border-white/[0.06] text-footnote font-semibold text-ink dark:text-white text-left truncate"
                    >
                      {tile.shortcut.label} →
                    </button>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  );
};
