import {
  DEFAULT_ELECTRIC_RATE,
  DEFAULT_WATER_RATE,
  formatAmount,
  KHR_PER_USD,
  kwhCost,
  nextChargeDate,
  onTrial,
  rielOf,
  rielToUsd,
  usdToRiel,
} from '@shared/constants';
import { addDays, parseISODate, todayISO } from '@shared/dates';
import { similarExpenses } from '@shared/duplicates';
import { cycleDays, frequencyLabel, monthlyShare } from '@shared/frequency';
import type { Place } from '@shared/places';
import { priceChanges } from '@shared/priceChanges';
import { expenseSchema } from '@shared/schemas';
import { type AppSettings, type BankStatement, Category, type Expense, type ExpenseCategory, type TranslateFn } from '@shared/types';
import { finishBill } from '@shared/water';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  Flame,
  Heart,
  History as HistoryIcon,
  Music,
  Plane,
  Plus,
  Receipt,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  TrendingUp,
  Tv,
  Upload,
  Wifi,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { CATEGORY_META, EXPENSE_CATEGORIES } from '../../expenseCategories';
import { useDeleteExpense, useSaveExpense } from '../../hooks';
import { navigate, PATHS } from '../../router';
import { saveSettings } from '../../services/api';
import { newId } from '../../services/id';
import { lazyView } from '../../services/lazyView';
import { ExpensePlace, fromPlace } from '../ExpensePlace';
import { MerchantIcon } from '../MerchantIcon';
import { confirmNotDuplicate, confirmUnusual, deleteWithUndo, useDiscardGuard } from '../safety';
import { toast } from '../Toast';
import {
  AddButton,
  Badge,
  Button,
  Card,
  Combobox,
  DatePicker,
  DetailHeader,
  EmptyState,
  IconTile,
  InfoList,
  Input,
  List,
  ListRow,
  Modal,
  PageHero,
  RadioGroup,
  Section,
  Segmented,
  Select,
  SheetActions,
  StatTile,
  Switch,
  uiLocale,
  uniqueStrings,
} from '../UI';
import { DuplicateReview } from './DuplicateReview';
import { FinanceHero } from './FinanceHero';
import { FrequencyField } from './FrequencyField';
import { MonthlyReportCard } from './MonthlyReportCard';
import { StatementsTab } from './StatementsTab';
import { UtilitiesTab } from './UtilitiesTab';
import { WaterBillForm, WaterReceipt } from './WaterBillForm';

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });

/**
 * The riel of an electricity bill: worked out from the meter readings, except that a bill whose amount was not changed
 * keeps the riel it had (the bank's, once the payment is linked or merged).
 */
const electricRiel = (f: Partial<Expense>, before?: Expense): number | undefined => {
  if (before?.riel !== undefined && f.amount === before.amount) return before.riel;
  if (f.previousReading == null || f.currentReading == null) return f.amount ? usdToRiel(Number(f.amount)) : undefined;
  return kwhCost(f.currentReading - f.previousReading, f.unitRate ?? DEFAULT_ELECTRIC_RATE);
};

const FinanceCharts = lazyView(() => import('./FinanceCharts'));
const MonthlyBars = lazyView(() => import('./MonthlyBars'));

interface Props {
  expenses: Expense[];
  statements: BankStatement[];
  /** Names and usernames of the family, to recognise transfers between their own accounts in a statement. */
  familyNames: string[];
  isDark: boolean;
  monthlyBudget: number;
  t: TranslateFn;
  onUpdateSettings: (s: AppSettings) => void;
  settings: AppSettings;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
  /** The signed-in person, shown on the account cards. */
  userName?: string;
}

const COLORS = ['#4F46E5', '#10B981', '#F59E0B', '#EC4899', '#6366F1', '#8B5CF6'];

// Service branding rules — extracted as static lookups so they don't rebuild on every render
type IconKey = 'tv' | 'music' | 'wifi' | 'phone' | 'zap' | 'shield' | 'heart' | 'plane' | 'briefcase' | 'repeat';
type Branding = { color: string; bg: string; border: string; progress: string; iconKey: IconKey };

const DEFAULT_BRANDING: Branding = {
  color: 'text-slate-600 dark:text-slate-300',
  bg: 'bg-slate-50 dark:bg-slate-800',
  border: 'border-slate-200 dark:border-slate-700',
  progress: 'bg-slate-500',
  iconKey: 'repeat',
};

const CATEGORY_BRANDING: Record<string, Branding> = {
  Electricity: {
    color: 'text-yellow-600 dark:text-yellow-300',
    bg: 'bg-yellow-50 dark:bg-yellow-900/20',
    border: 'border-yellow-200 dark:border-yellow-900',
    progress: 'bg-yellow-500',
    iconKey: 'zap',
  },
  Water: {
    color: 'text-cyan-600 dark:text-cyan-300',
    bg: 'bg-cyan-50 dark:bg-cyan-900/20',
    border: 'border-cyan-200 dark:border-cyan-900',
    progress: 'bg-cyan-500',
    iconKey: 'repeat',
  },
  Medical: {
    color: 'text-rose-600 dark:text-rose-300',
    bg: 'bg-rose-50 dark:bg-rose-900/20',
    border: 'border-rose-200 dark:border-rose-900',
    progress: 'bg-rose-500',
    iconKey: 'heart',
  },
  Travel: {
    color: 'text-sky-600 dark:text-sky-300',
    bg: 'bg-sky-50 dark:bg-sky-900/20',
    border: 'border-sky-200 dark:border-sky-900',
    progress: 'bg-sky-500',
    iconKey: 'plane',
  },
  Childcare: {
    color: 'text-rust-600 dark:text-rust-300',
    bg: 'bg-rust-50 dark:bg-rust-900/20',
    border: 'border-rust-200 dark:border-rust-900',
    progress: 'bg-rust-500',
    iconKey: 'briefcase',
  },
};

const TITLE_KEYWORD_BRANDING: Array<[string[], Branding]> = [
  [
    ['netflix'],
    {
      color: 'text-red-600 dark:text-red-300',
      bg: 'bg-red-50 dark:bg-red-900/20',
      border: 'border-red-200 dark:border-red-900',
      progress: 'bg-red-500',
      iconKey: 'tv',
    },
  ],
  [
    ['hulu', 'disney', 'prime', 'hbo', 'youtube'],
    {
      color: 'text-blue-600 dark:text-blue-300',
      bg: 'bg-blue-50 dark:bg-blue-900/20',
      border: 'border-blue-200 dark:border-blue-900',
      progress: 'bg-blue-500',
      iconKey: 'tv',
    },
  ],
  [
    ['spotify'],
    {
      color: 'text-green-600 dark:text-green-300',
      bg: 'bg-green-50 dark:bg-green-900/20',
      border: 'border-green-200 dark:border-green-900',
      progress: 'bg-green-500',
      iconKey: 'music',
    },
  ],
  [
    ['apple', 'music'],
    {
      color: 'text-pink-600 dark:text-pink-300',
      bg: 'bg-pink-50 dark:bg-pink-900/20',
      border: 'border-pink-200 dark:border-pink-900',
      progress: 'bg-pink-500',
      iconKey: 'music',
    },
  ],
  [
    ['internet', 'wifi'],
    {
      color: 'text-cyan-600 dark:text-cyan-300',
      bg: 'bg-cyan-50 dark:bg-cyan-900/20',
      border: 'border-cyan-200 dark:border-cyan-900',
      progress: 'bg-cyan-500',
      iconKey: 'wifi',
    },
  ],
  [
    ['phone', 'mobile'],
    {
      color: 'text-indigo-600 dark:text-indigo-300',
      bg: 'bg-indigo-50 dark:bg-indigo-900/20',
      border: 'border-indigo-200 dark:border-indigo-900',
      progress: 'bg-indigo-500',
      iconKey: 'phone',
    },
  ],
  [
    ['electric', 'power'],
    {
      color: 'text-yellow-600 dark:text-yellow-300',
      bg: 'bg-yellow-50 dark:bg-yellow-900/20',
      border: 'border-yellow-200 dark:border-yellow-900',
      progress: 'bg-yellow-500',
      iconKey: 'zap',
    },
  ],
  [
    ['water', 'ppwsa'],
    {
      color: 'text-cyan-600 dark:text-cyan-300',
      bg: 'bg-cyan-50 dark:bg-cyan-900/20',
      border: 'border-cyan-200 dark:border-cyan-900',
      progress: 'bg-cyan-500',
      iconKey: 'repeat',
    },
  ],
  [
    ['insurance'],
    {
      color: 'text-emerald-600 dark:text-emerald-300',
      bg: 'bg-emerald-50 dark:bg-emerald-900/20',
      border: 'border-emerald-200 dark:border-emerald-900',
      progress: 'bg-emerald-500',
      iconKey: 'shield',
    },
  ],
];

const ICON_FOR_KEY: Record<IconKey, React.ReactNode> = {
  tv: <Tv size={20} />,
  music: <Music size={20} />,
  wifi: <Wifi size={20} />,
  phone: <Smartphone size={20} />,
  zap: <Zap size={20} />,
  shield: <ShieldCheck size={20} />,
  heart: <Heart size={20} />,
  plane: <Plane size={20} />,
  briefcase: <Briefcase size={20} />,
  repeat: <Repeat size={20} />,
};

const lookupBranding = (title: string, category: string): Branding => {
  const tLower = title.toLowerCase();
  for (const [keys, branding] of TITLE_KEYWORD_BRANDING) {
    if (keys.some((k) => tLower.includes(k))) return branding;
  }
  return CATEGORY_BRANDING[category] || DEFAULT_BRANDING;
};

export const FinanceView: React.FC<Props> = ({
  expenses,
  statements,
  familyNames,
  isDark,
  monthlyBudget,
  t,
  onUpdateSettings,
  settings,
  deepLink,
  onConsumeDeepLink,
  userName = '',
}) => {
  const saveExpenseMutation = useSaveExpense();
  const deleteExpenseMutation = useDeleteExpense();
  const [activeTab, setActiveTab] = useState<'overview' | 'subscriptions' | 'utilities' | 'statements'>('overview');
  const [utilityTab, setUtilityTab] = useState<'gas' | 'electric' | 'water'>('gas');
  const [utilityInputMode, setUtilityInputMode] = useState<'reading' | 'usage'>('reading');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [newBudget, setNewBudget] = useState(monthlyBudget);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<{ title?: string; amount?: string }>({});
  const [viewingExpense, setViewingExpense] = useState<Expense | null>(null);
  const [formData, setFormData] = useState<Partial<Expense>>({
    category: 'Toys',
    date: todayISO(),
    isSubscription: false,
    frequency: 'Monthly',
    status: 'Active',
  });
  const { guard: formGuard, markSaved } = useDiscardGuard(t, isModalOpen, formData);
  // A fresh form shows no errors from last time.
  useEffect(() => {
    if (isModalOpen) setFormErrors({});
  }, [isModalOpen]);

  // Same handful of expense titles and gas stations tend to repeat — surface past
  // entries in a dropdown so totals/analytics don't get split by casing or typos.
  // This category's names first, then everything else the family has paid for, so a repeat purchase is two taps.
  const titleSuggestions = useMemo(
    () =>
      uniqueStrings([
        ...expenses.filter((e) => e.category === formData.category).map((e) => e.title),
        ...expenses.filter((e) => !e.isSubscription).map((e) => e.title),
      ]),
    [expenses, formData.category],
  );
  // Smart fill: picking the name of something paid before fills in its category, currency and amount (riel exactly).
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const smartFill = (title: string): Partial<Expense> | null => {
    if (editingId || (formData.amount !== undefined && String(formData.amount) !== '')) return null;
    const key = title.trim().toLowerCase();
    const last = key ? expenses.find((e) => !e.isSubscription && e.title.trim().toLowerCase() === key) : undefined;
    if (!last) return null;
    const riel = last.currency === 'KHR' && last.category !== 'Electricity';
    return {
      category: last.category,
      currency: last.currency,
      amount: riel ? rielOf(last) : last.amount,
      ...(last.category === 'Gas'
        ? { liters: last.liters, location: last.location, pricePerLiter: riel && last.liters ? Math.round(rielOf(last) / last.liters) : last.pricePerLiter }
        : {}),
      ...(last.category === 'Electricity' || last.category === 'Water' ? { unitRate: last.unitRate, previousReading: last.currentReading } : {}),
    };
  };
  const gasLocationSuggestions = useMemo(() => uniqueStrings(expenses.filter((e) => e.category === 'Gas').map((e) => e.location)), [expenses]);
  const placeSuggestions = useMemo(() => uniqueStrings(expenses.map((e) => e.location)), [expenses]);
  // The category a new expense opened with: a place found later may choose a better one only while it is still this one.
  const [openedCategory, setOpenedCategory] = useState<string>('Other');
  const usePlace = useCallback((place: Place) => setFormData((f) => fromPlace(f, place, expenses, openedCategory)), [expenses, openedCategory]);

  // Handle Deep Linking
  const handleEdit = (e: Expense) => {
    setEditingId(e.id);
    // Riel entries are edited in the exact riel that was paid (no exchange rate in between), except electricity, whose
    // form works out the amount from the meter readings. A refill's price per litre comes from the riel and litres.
    const riel = rielOf(e);
    setFormData(
      e.currency === 'KHR' && e.category !== 'Electricity'
        ? {
            ...e,
            amount: riel,
            pricePerLiter: e.pricePerLiter === undefined && !e.liters ? undefined : e.liters ? Math.round(riel / e.liters) : usdToRiel(e.pricePerLiter ?? 0),
          }
        : e,
    );
    setIsModalOpen(true);
  };

  const handleView = useCallback((e: Expense) => {
    setViewingExpense(e);
    setIsViewModalOpen(true);
  }, []);

  useEffect(() => {
    if (deepLink && onConsumeDeepLink) {
      if (deepLink.type === 'Expense') {
        const expense = expenses.find((e) => e.id === deepLink.id);
        if (expense) {
          handleView(expense);
          onConsumeDeepLink();
        }
      }
    }
  }, [deepLink, expenses, handleView, onConsumeDeepLink]);

  const handleSave = async () => {
    const errors: typeof formErrors = {};
    const isKhr = formData.currency === 'KHR' && formData.category !== 'Electricity';
    const typed = Number.parseFloat(String(formData.amount ?? ''));
    if (!formData.title?.trim()) errors.title = t('fieldRequired');
    if (!(typed > 0)) errors.amount = t('amountInvalid');
    setFormErrors(errors);
    if (errors.title || errors.amount) return;
    // Riel is saved exactly as typed. The dollars are only for totals: 4,000 riel to the dollar, or, for a payment the
    // bank already recorded, what the bank charged (kept while the riel is unchanged).
    const before = editingId ? expenses.find((e) => e.id === editingId) : undefined;
    const keepBankDollars = isKhr && before?.currency === 'KHR' && before.ref && rielOf(before) === typed;
    const amountUsd = isKhr ? (keepBankDollars && before ? before.amount : rielToUsd(typed)) : typed;

    const isGas = formData.category === 'Gas';
    const metered = formData.category === 'Electricity' || formData.category === 'Water';
    const expense: Expense = {
      id: editingId || newId(),
      title: (formData.title ?? '').trim(),
      amount: amountUsd,
      category: (formData.category ?? 'Other') as ExpenseCategory,
      date: (formData.date as string) || todayISO(),
      isSubscription: formData.isSubscription || false,
      frequency: formData.isSubscription ? formData.frequency || 'Monthly' : undefined,
      renewalDate: formData.renewalDate,
      trialEnds: formData.isSubscription ? formData.trialEnds || undefined : undefined,
      priceSeen: formData.isSubscription ? formData.priceSeen : undefined,
      status: formData.isSubscription ? formData.status || 'Active' : undefined,
      previousReading: metered ? formData.previousReading : undefined,
      currentReading: metered ? formData.currentReading : undefined,
      unitRate: metered ? formData.unitRate : undefined,
      bill: formData.category === 'Water' ? finishBill(formData.bill, (formData.date as string) || todayISO()) : undefined,
      pricePerLiter:
        isGas && formData.pricePerLiter !== undefined
          ? isKhr
            ? rielToUsd(Number.parseFloat(String(formData.pricePerLiter)))
            : formData.pricePerLiter
          : undefined,
      liters: isGas ? formData.liters : undefined,
      location: formData.location?.trim() || undefined,
      currency: formData.currency || 'USD',
      riel: isKhr ? typed : formData.category === 'Electricity' && formData.currency === 'KHR' ? electricRiel(formData, before) : undefined,
      // An edited bank line stays tied to the bank, so the next statement doesn't add it again.
      source: formData.source,
      ref: formData.ref,
      details: formData.details,
    };

    const parsed = expenseSchema.safeParse(expense);
    if (!parsed.success) {
      toast(parsed.error.issues[0]?.message ?? t('networkError'), 'error');
      return;
    }

    // Allowed, but more likely a typo: a date in the future, or far more than this category usually costs.
    const money = isKhr ? `${typed.toLocaleString()}៛` : `$${typed.toFixed(2)}`;
    if (!expense.isSubscription && expense.date > addDays(todayISO(), 1)) {
      const ok = await confirmUnusual(t, t('futureDateTitle'), t('futureDateMessage').replace('{date}', expense.date));
      if (!ok) return;
    }
    const past = expenses.filter((e) => e.category === expense.category && !e.isSubscription && e.id !== expense.id).map((e) => e.amount);
    const usualMax = past.length >= 3 ? Math.max(...past) : 0;
    if ((usualMax > 0 && amountUsd > Math.max(50, usualMax * 3)) || amountUsd > 5000) {
      const ok = await confirmUnusual(
        t,
        t('largeAmountTitle'),
        t('largeAmountMessage')
          .replace('{amount}', money)
          .replace('{category}', t(CATEGORY_META[expense.category]?.label ?? 'other')),
      );
      if (!ok) return;
    }
    const similar = similarExpenses(expense, expenses).map((e) => `${e.title} · ${shortDate(e.date)} · ${formatAmount(e)}`);
    if (!(await confirmNotDuplicate(t, similar))) return;

    markSaved();
    setIsModalOpen(false);
    setEditingId(null);
    saveExpenseMutation.mutate(expense);
    toast(t('saved'));
    setFormData({ category: 'Toys', date: todayISO(), isSubscription: false, frequency: 'Monthly', status: 'Active' });
  };

  const handleDelete = async (id: string) => {
    const expense = expenses.find((e) => e.id === id);
    if (!expense) return;
    await deleteWithUndo(
      t,
      expense.title,
      () => {
        setIsViewModalOpen(false);
        return deleteExpenseMutation.mutateAsync(id);
      },
      () => saveExpenseMutation.mutateAsync(expense),
    );
  };

  const handleSaveBudget = async () => {
    const updatedSettings = { ...settings, monthlyBudget: newBudget };
    onUpdateSettings(updatedSettings);
    await saveSettings(updatedSettings);
    setIsBudgetModalOpen(false);
  };

  // Filter expenses for current month only
  const currentMonthExpenses = useMemo(() => {
    const currentMonthPrefix = todayISO().slice(0, 7); // YYYY-MM
    return expenses.filter((e) => e.date.startsWith(currentMonthPrefix));
  }, [expenses]);

  // Overview Calculations (Current Month Only)
  const categoryData = useMemo(() => {
    return currentMonthExpenses.reduce(
      (acc, curr) => {
        const existing = acc.find((item) => item.name === curr.category);
        if (existing) {
          existing.value += curr.amount;
        } else {
          acc.push({ name: curr.category, value: curr.amount });
        }
        return acc;
      },
      [] as { name: string; value: number }[],
    );
  }, [currentMonthExpenses]);

  const totalSpent = currentMonthExpenses.reduce((acc, curr) => acc + curr.amount, 0);
  // The last six months of spending, oldest first (subscription templates are plans, not payments).
  const monthlyTotals = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return {
        label: d.toLocaleDateString(uiLocale(), { month: 'short' }),
        total: expenses.filter((e) => !e.isSubscription && e.date.startsWith(key)).reduce((sum, e) => sum + e.amount, 0),
        current: i === 5,
      };
    });
  }, [expenses]);
  const recentPayments = useMemo(() => expenses.filter((e) => !e.isSubscription).slice(0, 8), [expenses]);
  const biggestRecentId = recentPayments.length > 1 ? [...recentPayments].sort((a, b) => b.amount - a.amount)[0]?.id : undefined;

  // Subscriptions Calculation
  const subscriptions = useMemo(() => expenses.filter((e) => e.isSubscription), [expenses]);

  const subCategoryData = useMemo(() => {
    return subscriptions
      .filter((s) => s.status === 'Active')
      .reduce(
        (acc, curr) => {
          const catName = t(curr.category.toLowerCase() as any);
          const existing = acc.find((item) => item.name === catName);
          if (existing) {
            existing.value += curr.amount;
          } else {
            acc.push({ name: catName, value: curr.amount });
          }
          return acc;
        },
        [] as { name: string; value: number }[],
      );
  }, [subscriptions, t]);

  const subscriptionMetrics = useMemo(() => {
    const activeSubs = subscriptions.filter((s) => s.status === 'Active');

    // Every subscription's share of a month, whatever its billing period (weekly, 6 months, custom...). One on a free trial costs
    // nothing yet.
    const today = todayISO();
    const projectedMonthly = activeSubs.filter((s) => !onTrial(s, today)).reduce((acc, s) => acc + s.amount * monthlyShare(s.frequency), 0);
    const projectedDaily = projectedMonthly / 30.44;

    return {
      projectedMonthly,
      projectedDaily,
      count: activeSubs.length,
    };
  }, [subscriptions]);

  // Payments that came in higher than the price a subscription is recorded at.
  const priceRises = useMemo(() => priceChanges(expenses, todayISO()), [expenses]);

  const processedSubscriptions = useMemo(() => {
    return subscriptions
      .map((sub) => {
        const brandingSpec = lookupBranding(sub.title, sub.category);
        const branding = { ...brandingSpec, icon: ICON_FOR_KEY[brandingSpec.iconKey] };
        const nextDate = nextChargeDate(sub);
        const trial = onTrial(sub, todayISO());
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diffTime = nextDate.getTime() - today.getTime();
        const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        // On a free trial the bar counts the trial's days, not a billing period.
        const periodDays =
          trial && sub.trialEnds
            ? Math.max(1, Math.round((parseISODate(sub.trialEnds).getTime() - parseISODate(sub.date).getTime()) / 86_400_000))
            : cycleDays(sub.frequency);
        const daysPassed = periodDays - daysRemaining;
        const progress = Math.min(100, Math.max(0, (daysPassed / periodDays) * 100));

        return {
          ...sub,
          branding,
          nextDate,
          trial,
          daysRemaining,
          progress,
          cycleDays: periodDays,
        };
      })
      .sort((a, b) => {
        if (a.status === 'Active' && b.status !== 'Active') return -1;
        if (a.status !== 'Active' && b.status === 'Active') return 1;
        return a.daysRemaining - b.daysRemaining;
      });
  }, [subscriptions]);

  // Helpers to open the expense modal with sensible defaults for each category
  const openAddExpenseModal = useCallback(
    (category: 'Gas' | 'Electricity' | 'Water' | 'Other' = 'Other') => {
      setEditingId(null);
      if (category === 'Gas') {
        // Newest refill that has a price (bank lines have none).
        const lastGasPrice = [...expenses]
          .filter((e) => e.category === 'Gas' && e.pricePerLiter && e.currency !== 'KHR')
          .sort((a, b) => b.date.localeCompare(a.date))[0]?.pricePerLiter;
        setFormData({
          category: 'Gas',
          date: todayISO(),
          isSubscription: false,
          currency: 'USD',
          pricePerLiter: lastGasPrice,
          liters: undefined,
          location: undefined,
        });
      } else if (category === 'Electricity') {
        const lastElectric = [...expenses]
          .filter((e) => e.category === 'Electricity')
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
        setFormData({
          category: 'Electricity',
          date: todayISO(),
          isSubscription: false,
          unitRate: lastElectric?.unitRate ?? DEFAULT_ELECTRIC_RATE,
          previousReading: lastElectric?.currentReading,
          currentReading: undefined,
        });
      } else if (category === 'Water') {
        const lastWater = [...expenses].filter((e) => e.category === 'Water').sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
        setFormData({
          category: 'Water',
          title: 'PPWSA Water Bill',
          date: todayISO(),
          isSubscription: false,
          currency: 'KHR',
          previousReading: lastWater?.currentReading,
          currentReading: undefined,
        });
      } else {
        setFormData({
          category: (category as ExpenseCategory) || 'Other',
          date: todayISO(),
          isSubscription: activeTab === 'subscriptions',
          frequency: 'Monthly',
          status: 'Active',
        });
      }
      setOpenedCategory(category);
      setIsModalOpen(true);
    },
    [expenses, activeTab],
  );

  const categoryTile = (category: string, size: 'sm' | 'md' = 'md') => {
    const meta = CATEGORY_META[category as ExpenseCategory] ?? CATEGORY_META.Other;
    const Icon = meta.icon;
    return <IconTile icon={<Icon />} size={size} style={{ backgroundColor: `${meta.color}1A`, color: meta.color }} />;
  };
  const amountText = (expense: Expense) =>
    expense.currency !== 'KHR' &&
    expense.category === 'Electricity' &&
    expense.previousReading !== undefined &&
    expense.currentReading !== undefined &&
    expense.unitRate !== undefined
      ? `${kwhCost(expense.currentReading - expense.previousReading, expense.unitRate || DEFAULT_ELECTRIC_RATE).toLocaleString()}៛`
      : formatAmount(expense);
  const addForTab = () => {
    if (activeTab === 'utilities') {
      if (utilityTab === 'water') openAddExpenseModal('Water');
      else if (utilityTab === 'electric') openAddExpenseModal('Electricity');
      else openAddExpenseModal('Gas');
    } else {
      openAddExpenseModal('Other');
    }
  };

  return (
    <div className="space-y-5">
      <PageHero title={t('finance')} action={activeTab !== 'statements' ? <AddButton text={t('add')} onClick={addForTab} /> : undefined} />
      <Segmented
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'overview' as const, label: t('overview') },
          { value: 'subscriptions' as const, label: t('subscriptions') },
          { value: 'utilities' as const, label: t('utilities') },
          { value: 'statements' as const, label: t('statements') },
        ]}
      />

      {activeTab === 'statements' ? (
        <StatementsTab statements={statements} expenses={expenses} familyNames={familyNames} t={t} />
      ) : activeTab === 'overview' ? (
        <div className="space-y-5">
          <DuplicateReview expenses={expenses} t={t} />
          <FinanceHero
            expenses={expenses}
            statements={statements}
            monthlyBudget={monthlyBudget}
            userName={userName}
            today={todayISO()}
            t={t}
            onAdd={() => openAddExpenseModal('Other')}
            onImport={() => setActiveTab('statements')}
            onBills={() => setActiveTab('utilities')}
            onBudget={() => setIsBudgetModalOpen(true)}
            onDetails={() => navigate(PATHS[Category.Analytics])}
            onSubscriptions={() => setActiveTab('subscriptions')}
            onView={handleView}
          />

          {/* Before anything is spent or imported there is nothing to chart, list or report: one card that says how to start
              instead of a $0 chart, an empty history, an empty breakdown and an empty monthly report. */}
          {expenses.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Receipt />}
                title={t('emptyPaymentsTitle')}
                message={t('emptyPaymentsMsg')}
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <AddButton text={t('addExpense')} onClick={() => openAddExpenseModal('Other')} />
                    <Button variant="secondary" size="sm" icon={<Upload />} onClick={() => setActiveTab('statements')}>
                      {t('importStatement')}
                    </Button>
                  </div>
                }
              />
            </Card>
          ) : (
            <>
              <MonthlyReportCard t={t} />

              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-title text-slate-900 dark:text-white">{t('expenses')}</h2>
                    <p className="text-footnote text-slate-500 dark:text-slate-400">{t('lastSixMonths')}</p>
                  </div>
                  <p className="text-footnote font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                    {t('average')} ${(monthlyTotals.reduce((s, m) => s + m.total, 0) / Math.max(1, monthlyTotals.length)).toFixed(0)}
                  </p>
                </div>
                <Suspense fallback={<div className="h-56" />}>
                  <MonthlyBars data={monthlyTotals} isDark={isDark} />
                </Suspense>
              </Card>

              <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                <Section
                  title={t('paymentsHistory')}
                  className="lg:col-span-3"
                  action={
                    <span className="text-slate-500 dark:text-slate-400">
                      <HistoryIcon size={18} aria-hidden="true" />
                    </span>
                  }
                >
                  {
                    <ul className="space-y-1.5">
                      {recentPayments.map((expense) => {
                        // The biggest recent payment stands out, as in the reference.
                        const top = expense.id === biggestRecentId;
                        return (
                          <li key={expense.id}>
                            <button
                              type="button"
                              onClick={() => handleView(expense)}
                              className={`w-full flex items-center gap-3.5 px-3.5 py-3 rounded-2xl text-left transition active:scale-[0.99] ${
                                top
                                  ? 'bg-raised shadow-[0_10px_30px_rgba(17,17,19,0.08)] dark:shadow-none ring-1 ring-ink/5 dark:ring-white/10'
                                  : 'hover:bg-white/60 dark:hover:bg-white/5'
                              }`}
                            >
                              <MerchantIcon title={expense.title} category={expense.category} />
                              <span className="min-w-0 flex-1">
                                <span className="block text-body font-semibold text-slate-900 dark:text-white truncate">{expense.title}</span>
                                <span className="block text-footnote text-slate-500 dark:text-slate-400 truncate">
                                  {new Date(`${expense.date}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long' })} ·{' '}
                                  {t(CATEGORY_META[expense.category as ExpenseCategory]?.label ?? expense.category.toLowerCase())}
                                </span>
                              </span>
                              <span
                                className={`shrink-0 tabular-nums font-bold ${
                                  top ? 'px-3 py-1.5 rounded-xl bg-fill text-on-fill text-body' : 'text-body text-slate-900 dark:text-white'
                                }`}
                              >
                                −{amountText(expense)}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  }
                </Section>
                <Section title={t('analytics')} className="lg:col-span-2">
                  <Card>
                    {categoryData.length === 0 ? (
                      <p className="text-footnote text-slate-500 dark:text-slate-400 text-center py-6">{t('emptyCategoriesMsg')}</p>
                    ) : (
                      <ul className="space-y-3.5">
                        {[...categoryData]
                          .sort((a, b) => b.value - a.value)
                          .map((item) => {
                            const meta = CATEGORY_META[item.name as ExpenseCategory] ?? CATEGORY_META.Other;
                            const max = Math.max(...categoryData.map((c) => c.value));
                            const share = totalSpent > 0 ? Math.round((item.value / totalSpent) * 100) : 0;
                            return (
                              <li key={item.name} className="flex items-center gap-3">
                                {categoryTile(item.name, 'sm')}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-body text-slate-900 dark:text-white truncate">{t(meta.label)}</span>
                                    <span className="text-body font-semibold tabular-nums text-slate-900 dark:text-white">${item.value.toFixed(2)}</span>
                                  </div>
                                  <div className="mt-1.5 flex items-center gap-2">
                                    <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                                      <div className="h-full rounded-full" style={{ width: `${(item.value / max) * 100}%`, backgroundColor: meta.color }} />
                                    </div>
                                    <span className="w-9 text-right text-caption text-slate-500 dark:text-slate-400 tabular-nums">{share}%</span>
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                      </ul>
                    )}
                  </Card>
                </Section>
              </div>
            </>
          )}
        </div>
      ) : activeTab === 'utilities' ? (
        <UtilitiesTab expenses={expenses} t={t} utilityTab={utilityTab} setUtilityTab={setUtilityTab} onAddExpense={openAddExpenseModal} onView={handleView} />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <StatTile icon={<Repeat />} tone="purple" label={t('monthlyCost')} value={`$${subscriptionMetrics.projectedMonthly.toFixed(2)}`} />
            <StatTile icon={<CalendarClock />} tone="indigo" label={t('yearlyTotal')} value={`$${(subscriptionMetrics.projectedMonthly * 12).toFixed(0)}`} />
            <StatTile icon={<DollarSign />} tone="pink" label={t('costPerDay')} value={`$${subscriptionMetrics.projectedDaily.toFixed(2)}`} />
            <StatTile icon={<CheckCircle2 />} tone="green" label={t('active')} value={subscriptionMetrics.count} />
          </div>

          {priceRises.length > 0 && (
            <Section title={t('priceRises')}>
              <div className="space-y-2.5">
                {priceRises.map((c) => (
                  <Card key={c.subscription.id}>
                    <div className="flex items-start gap-3">
                      <IconTile icon={<TrendingUp />} tone="orange" size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-semibold text-slate-900 dark:text-white">{c.subscription.title}</p>
                        <p className="text-footnote text-slate-600 dark:text-slate-300">
                          {c.currency === 'KHR'
                            ? `${Math.round(c.was).toLocaleString()} ៛ → ${Math.round(c.now).toLocaleString()} ៛`
                            : `$${c.was.toFixed(2)} → $${c.now.toFixed(2)}`}{' '}
                          · {t('priceRisePaid').replace('{date}', shortDate(c.payment.date))}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          saveExpenseMutation.mutate({ ...c.subscription, amount: c.payment.amount, riel: c.payment.riel, priceSeen: c.payment.id });
                          toast(t('saved'));
                        }}
                      >
                        {t('priceUpdate')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          saveExpenseMutation.mutate({ ...c.subscription, priceSeen: c.payment.id });
                          toast(t('saved'));
                        }}
                      >
                        {t('priceKeep')}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </Section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Section title={t('subscriptions')} className="lg:col-span-2">
              <List>
                {processedSubscriptions.length === 0 && (
                  <EmptyState
                    icon={<Repeat />}
                    title={t('addSubscription')}
                    action={
                      <Button size="sm" icon={<Plus />} onClick={() => openAddExpenseModal('Other')}>
                        {t('add')}
                      </Button>
                    }
                  />
                )}
                {processedSubscriptions.map((sub) => (
                  <ListRow
                    key={sub.id}
                    onClick={() => handleView(sub)}
                    chevron={false}
                    className={sub.status !== 'Active' ? 'opacity-60' : ''}
                    leading={
                      <span className={`size-10 rounded-xl inline-flex items-center justify-center [&_svg]:size-5 ${sub.branding.bg} ${sub.branding.color}`}>
                        {sub.branding.icon}
                      </span>
                    }
                    title={sub.title}
                    subtitle={
                      sub.status === 'Active' && sub.trial ? (
                        <span className="text-amber-700 dark:text-amber-400">
                          {sub.daysRemaining <= 0
                            ? t('trialEndsToday')
                            : sub.daysRemaining === 1
                              ? t('trialEndsTomorrow')
                              : t('trialEndsInDays').replace('{n}', String(sub.daysRemaining))}{' '}
                          · {sub.nextDate.toLocaleDateString(uiLocale(), { month: 'short', day: 'numeric' })}
                        </span>
                      ) : sub.status === 'Active' ? (
                        <span className={sub.daysRemaining <= 5 ? 'text-rose-600 dark:text-rose-400' : ''}>
                          {sub.daysRemaining === 0 ? t('dueToday') : `${t('dueIn')} ${sub.daysRemaining} ${t('days')}`} ·{' '}
                          {sub.nextDate.toLocaleDateString(uiLocale(), { month: 'short', day: 'numeric' })}
                        </span>
                      ) : (
                        t((sub.status ?? 'paused').toLowerCase())
                      )
                    }
                    trailing={
                      <div>
                        <div className="font-semibold">${sub.amount.toFixed(2)}</div>
                        <div className="text-caption text-slate-500 dark:text-slate-400">{frequencyLabel(sub.frequency, t)}</div>
                      </div>
                    }
                  />
                ))}
              </List>
            </Section>

            <div className="space-y-5">
              <Section title={t('recurrenceSplit')}>
                <Card>
                  <Suspense fallback={<div className="h-56 w-full animate-pulse bg-slate-100 dark:bg-slate-800 rounded-2xl" />}>
                    <FinanceCharts
                      chartType="subscriptions"
                      categoryData={[]}
                      subCategoryData={subCategoryData}
                      visibleSchedule={[]}
                      colors={COLORS}
                      isDark={isDark}
                      t={t}
                    />
                  </Suspense>
                  <ul className="mt-3 space-y-2">
                    {subCategoryData.map((item, i) => (
                      <li key={item.name} className="flex justify-between items-center text-footnote">
                        <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                          <span className="size-2 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                          {item.name}
                        </span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">${item.value.toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              </Section>
              <InfoList
                className="glass-panel !bg-transparent"
                items={(() => {
                  const top = [...subscriptions].sort((a, b) => b.amount - a.amount)[0];
                  return [
                    { label: t('highestBill'), value: top ? `${top.title} · $${top.amount.toFixed(2)}` : '—' },
                    { label: t('upcomingWeek'), value: processedSubscriptions.filter((x) => x.status === 'Active' && x.daysRemaining <= 7).length },
                  ];
                })()}
              />
            </div>
          </div>
        </div>
      )}

      {/* Expense details */}
      {viewingExpense && (
        <Modal isOpen={isViewModalOpen} onClose={() => setIsViewModalOpen(false)} title={t('recordDetails')}>
          {(() => {
            const e = viewingExpense;
            const meta = CATEGORY_META[e.category as ExpenseCategory] ?? CATEGORY_META.Other;
            const Icon = meta.icon;
            const metered = (e.category === 'Electricity' || e.category === 'Water') && e.previousReading !== undefined && e.currentReading !== undefined;
            const unit = e.category === 'Water' ? t('m3Unit') : t('kwhUnit');
            return (
              <div>
                <DetailHeader
                  icon={<Icon />}
                  tone="gray"
                  title={e.title}
                  subtitle={new Date(`${e.date}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
                  badges={
                    <>
                      <Badge color="gray">{t(meta.label)}</Badge>
                      {e.isSubscription && <Badge color={e.status === 'Active' ? 'green' : 'yellow'}>{t((e.status ?? 'active').toLowerCase())}</Badge>}
                    </>
                  }
                />
                <p className="text-large-title tabular-nums text-slate-900 dark:text-white mb-4">
                  {metered || e.currency === 'KHR' ? `${rielOf(e).toLocaleString()} ៛` : `$${e.amount.toFixed(2)}`}
                  {(metered || e.currency === 'KHR') && <span className="ml-2 text-body font-normal text-slate-500">${e.amount.toFixed(2)}</span>}
                </p>
                <InfoList
                  items={[
                    ...(e.isSubscription ? [{ label: t('renews'), value: frequencyLabel(e.frequency, t) }] : []),
                    ...(e.isSubscription && e.trialEnds ? [{ label: t('trialEndsOn'), value: shortDate(e.trialEnds) }] : []),
                    ...(metered
                      ? [
                          { label: e.category === 'Water' ? t('previousReadingWater') : t('previousReading'), value: `${e.previousReading} ${unit}` },
                          { label: e.category === 'Water' ? t('currentReadingWater') : t('currentReading'), value: `${e.currentReading} ${unit}` },
                          {
                            label: e.category === 'Water' ? t('waterConsumption') : t('consumption'),
                            value: `${Math.max(0, (e.currentReading ?? 0) - (e.previousReading ?? 0))} ${unit}`,
                          },
                          ...(e.category === 'Water' && e.bill
                            ? []
                            : [
                                {
                                  label: e.category === 'Water' ? t('wbOneRate') : t('unitRate'),
                                  value: `${e.unitRate || (e.category === 'Water' ? DEFAULT_WATER_RATE : DEFAULT_ELECTRIC_RATE)} ${t('rielSymbol')}`,
                                },
                              ]),
                        ]
                      : []),
                    ...(e.category === 'Gas' && e.liters ? [{ label: t('liters'), value: e.liters }] : []),
                    ...(e.location ? [{ label: t('location'), value: e.location }] : []),
                    ...(e.source === 'statement' && e.details
                      ? [{ label: t('fromStatement'), value: <span className="text-footnote break-all">{e.details}</span> }]
                      : []),
                    ...(e.source === 'telegram' ? [{ label: t('addedInTelegram'), value: e.details || '✓' }] : []),
                  ]}
                />
                {e.category === 'Water' && e.bill && (
                  <WaterReceipt
                    expense={e}
                    t={t}
                    today={todayISO()}
                    onMarkPaid={() => {
                      saveExpenseMutation.mutate({ ...e, bill: { ...e.bill, tiers: e.bill?.tiers ?? [], paid: true, paidOn: todayISO() } });
                      toast(t('wbMarkedPaid'));
                      setIsViewModalOpen(false);
                    }}
                  />
                )}
                <SheetActions
                  editLabel={t('edit')}
                  deleteLabel={t('delete')}
                  onEdit={() => {
                    setIsViewModalOpen(false);
                    handleEdit(e);
                  }}
                  onDelete={() => {
                    setIsViewModalOpen(false);
                    handleDelete(e.id);
                  }}
                />
              </div>
            );
          })()}
        </Modal>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        guard={formGuard}
        title={editingId ? t('edit') : t('addExpense')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSave}>
            {editingId ? t('update') : t('save')}
          </Button>
        }
      >
        <div className="space-y-4">
          <Combobox
            label={t('title')}
            icon={<ShoppingBag size={16} />}
            value={formData.title || ''}
            onChange={(v) => {
              const filled = smartFill(v);
              setFormData({ ...formData, ...filled, title: v });
              if (filled) setFilledFrom(v);
              else if (filledFrom && v !== filledFrom) setFilledFrom(null);
              if (formErrors.title) setFormErrors({ ...formErrors, title: undefined });
            }}
            suggestions={titleSuggestions}
            autoFocus
            placeholder="Netflix, Rent, etc."
            error={formErrors.title}
          />
          {!editingId && filledFrom && formData.title === filledFrom && (
            <p className="-mt-2 mb-3 flex items-center gap-1.5 text-footnote text-primary">
              <Sparkles size={14} className="shrink-0" aria-hidden="true" />
              {t('filledFromLast').replace('{title}', filledFrom)}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('amount')}
              icon={
                formData.currency === 'KHR' && formData.category !== 'Electricity' ? <span className="text-sm font-semibold">៛</span> : <DollarSign size={16} />
              }
              type="number"
              value={formData.amount || ''}
              onChange={(e) => {
                setFormData({ ...formData, amount: e.target.value as any });
                if (formErrors.amount) setFormErrors({ ...formErrors, amount: undefined });
              }}
              inputMode="decimal"
              error={formErrors.amount}
              placeholder="0.00"
              disabled={formData.category === 'Electricity'}
              className={
                formData.category === 'Electricity' ? 'bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed font-medium' : ''
              }
            />
            <DatePicker
              label={t('date')}
              icon={<Calendar size={16} />}
              value={formData.date || ''}
              onChange={(e) => setFormData({ ...formData, date: e.target.value })}
            />
          </div>

          {!formData.isSubscription && !['Gas', 'Electricity', 'Water'].includes(formData.category ?? '') && (
            <ExpensePlace
              t={t}
              value={formData.location || ''}
              onChange={(v) => setFormData({ ...formData, location: v })}
              suggestions={placeSuggestions}
              onPlace={usePlace}
              auto={!editingId}
            />
          )}

          <RadioGroup
            label={t('category')}
            options={EXPENSE_CATEGORIES.map((c) => {
              const Icon = CATEGORY_META[c].icon;
              return { value: c, label: t(CATEGORY_META[c].label), icon: <Icon size={12} /> };
            })}
            value={formData.category || 'Toys'}
            onChange={(v) => {
              if (v === 'Electricity') {
                // Auto-populate previous reading from the most recent electric bill
                const lastElectric = expenses
                  .filter((e) => e.category === 'Electricity' && e.id !== editingId)
                  .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
                const unitRate = formData.unitRate || lastElectric?.unitRate || DEFAULT_ELECTRIC_RATE;
                const previousReading = formData.previousReading ?? lastElectric?.currentReading;
                const currentReading = formData.currentReading || 0;
                const kwh = Math.max(0, currentReading - (previousReading || 0));
                setFormData({
                  ...formData,
                  category: v as any,
                  unitRate,
                  previousReading,
                  currentReading,
                  amount: rielToUsd(kwhCost(kwh, unitRate)),
                });
              } else if (v === 'Water') {
                const lastWater = expenses
                  .filter((e) => e.category === 'Water' && e.id !== editingId)
                  .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
                setFormData({
                  ...formData,
                  category: v as any,
                  title: 'PPWSA Water Bill',
                  previousReading: formData.previousReading ?? lastWater?.currentReading,
                  currentReading: formData.currentReading || undefined,
                  currency: 'KHR',
                });
              } else {
                setFormData({ ...formData, category: v as any });
              }
            }}
            gridCols={3}
          />

          {formData.category === 'Electricity' &&
            (() => {
              // Compute live kWh & costs inside the render for instant feedback
              const prev = formData.previousReading ?? 0;
              const curr = formData.currentReading ?? 0;
              const rate = formData.unitRate ?? DEFAULT_ELECTRIC_RATE;
              const kwh = Math.max(0, curr - prev);
              const totalRiel = kwhCost(kwh, rate);
              const totalUsd = rielToUsd(totalRiel);
              const isInvalid = curr < prev;
              return (
                <div className="p-4 mb-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] space-y-3">
                  <div className="flex items-center justify-between col-span-3">
                    <span className="font-bold flex items-center gap-2 text-yellow-700 dark:text-yellow-300 text-sm">
                      <Zap size={16} className="text-yellow-500 dark:text-yellow-400" /> {t('electricityDetails')}
                    </span>
                    <div className="flex items-center gap-1 p-1 bg-white dark:bg-white/[0.08] rounded-full border border-yellow-100 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => setUtilityInputMode('reading')}
                        className={`px-2.5 py-1 rounded-full text-footnote font-medium transition-colors min-h-[36px] ${utilityInputMode === 'reading' ? 'bg-yellow-500 text-white' : 'text-slate-700 dark:text-slate-200'}`}
                      >
                        {t('byReading')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setUtilityInputMode('usage')}
                        className={`px-2.5 py-1 rounded-full text-footnote font-medium transition-colors min-h-[36px] ${utilityInputMode === 'usage' ? 'bg-yellow-500 text-white' : 'text-slate-700 dark:text-slate-200'}`}
                      >
                        {t('byUsage')}
                      </button>
                    </div>
                  </div>

                  {utilityInputMode === 'reading' ? (
                    <div className="grid grid-cols-3 gap-4">
                      <Input
                        label={t('previousReading')}
                        type="number"
                        placeholder="0"
                        value={formData.previousReading === undefined ? '' : formData.previousReading}
                        onChange={(e) => {
                          const valStr = e.target.value;
                          const prevVal = valStr === '' ? undefined : parseFloat(valStr) || 0;
                          const currVal = formData.currentReading || 0;
                          const rateVal = formData.unitRate || DEFAULT_ELECTRIC_RATE;
                          const kwhVal = Math.max(0, currVal - (prevVal || 0));
                          setFormData({
                            ...formData,
                            previousReading: prevVal,
                            amount: rielToUsd(kwhCost(kwhVal, rateVal)),
                          });
                        }}
                      />
                      <Input
                        label={t('currentReading')}
                        type="number"
                        placeholder="0"
                        value={formData.currentReading === undefined ? '' : formData.currentReading}
                        onChange={(e) => {
                          const valStr = e.target.value;
                          const currVal = valStr === '' ? undefined : parseFloat(valStr) || 0;
                          const prevVal = formData.previousReading || 0;
                          const rateVal = formData.unitRate || DEFAULT_ELECTRIC_RATE;
                          const kwhVal = Math.max(0, (currVal || 0) - prevVal);
                          setFormData({
                            ...formData,
                            currentReading: currVal,
                            amount: rielToUsd(kwhCost(kwhVal, rateVal)),
                          });
                        }}
                      />
                      <Input
                        label={t('unitRate')}
                        type="number"
                        placeholder={String(DEFAULT_ELECTRIC_RATE)}
                        value={formData.unitRate === undefined ? '' : formData.unitRate}
                        onChange={(e) => {
                          const valStr = e.target.value;
                          const rateVal = valStr === '' ? undefined : parseFloat(valStr) || 0;
                          const prevVal = formData.previousReading || 0;
                          const currVal = formData.currentReading || 0;
                          const kwhVal = Math.max(0, currVal - prevVal);
                          setFormData({
                            ...formData,
                            unitRate: rateVal,
                            amount: rielToUsd(kwhCost(kwhVal, rateVal || DEFAULT_ELECTRIC_RATE)),
                          });
                        }}
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4">
                      <Input
                        label={`${t('consumption')} (${t('kwhUnit')})`}
                        type="number"
                        placeholder="0"
                        value={curr > 0 ? String(kwh) : ''}
                        onChange={(e) => {
                          const valStr = e.target.value;
                          const usageVal = valStr === '' ? 0 : parseFloat(valStr) || 0;
                          const prevVal = formData.previousReading ?? 0;
                          const rateVal = formData.unitRate ?? DEFAULT_ELECTRIC_RATE;
                          setFormData({
                            ...formData,
                            currentReading: valStr === '' ? undefined : prevVal + usageVal,
                            amount: rielToUsd(kwhCost(usageVal, rateVal)),
                          });
                        }}
                      />
                      <Input
                        label={t('unitRate')}
                        type="number"
                        placeholder={String(DEFAULT_ELECTRIC_RATE)}
                        value={formData.unitRate === undefined ? '' : formData.unitRate}
                        onChange={(e) => {
                          const valStr = e.target.value;
                          const rateVal = valStr === '' ? undefined : parseFloat(valStr) || 0;
                          const prevVal = formData.previousReading || 0;
                          const currVal = formData.currentReading || 0;
                          const kwhVal = Math.max(0, currVal - prevVal);
                          setFormData({
                            ...formData,
                            unitRate: rateVal,
                            amount: rielToUsd(kwhCost(kwhVal, rateVal || DEFAULT_ELECTRIC_RATE)),
                          });
                        }}
                      />
                    </div>
                  )}

                  {utilityInputMode === 'reading' && isInvalid && (
                    <div className="flex items-center gap-2 text-footnote font-medium text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/20 p-2.5 rounded-xl border border-red-100 dark:border-red-900/30">
                      <AlertCircle size={14} /> {t('currentReading')} &lt; {t('previousReading')}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-footnote font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-white/[0.06] p-3 rounded-xl">
                    <div className="space-y-0.5">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold text-xs">{t('consumption')}</p>
                      <p className="text-yellow-700 dark:text-yellow-300 font-bold text-sm">
                        {kwh} {t('kwhUnit')}
                      </p>
                    </div>
                    <div className="space-y-0.5 border-t sm:border-t-0 sm:border-l sm:pl-3 border-slate-100 dark:border-slate-800 pt-2 sm:pt-0">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold text-xs">Total (៛)</p>
                      <p className="text-yellow-700 dark:text-yellow-300 font-bold text-sm">{totalRiel.toLocaleString()} ៛</p>
                    </div>
                    <div className="space-y-0.5 border-t sm:border-t-0 sm:border-l sm:pl-3 border-slate-100 dark:border-slate-800 pt-2 sm:pt-0">
                      <p className="text-slate-500 dark:text-slate-400 font-semibold text-xs">USD</p>
                      <p className="text-slate-800 dark:text-slate-200 font-bold text-sm">${totalUsd.toFixed(2)}</p>
                    </div>
                  </div>
                </div>
              );
            })()}

          {formData.category === 'Gas' &&
            (() => {
              const khr = formData.currency === 'KHR';
              const price = Number(formData.pricePerLiter) || 0;
              const liters = Number(formData.liters) || 0;
              const amount = Number.parseFloat(String(formData.amount ?? '')) || 0;
              const fmt = (n: number) => (khr ? `${Math.round(n).toLocaleString()}៛` : `$${n.toFixed(2)}`);
              const round = (n: number) => Number(n.toFixed(khr ? 0 : 2));
              const computed = round(price * liters);
              // The amount is what is saved; price × litres only fills it in. Say so when the two disagree.
              const mismatch = price > 0 && liters > 0 && Math.abs(computed - amount) > (khr ? 100 : 0.05);
              const fill = (p: number | undefined, l: number | undefined) => (p && l ? round(p * l) : formData.amount);
              const switchTo = (currency: 'USD' | 'KHR') => {
                if (currency === (khr ? 'KHR' : 'USD')) return;
                const convert = (n: number | undefined) =>
                  n === undefined || Number.isNaN(Number(n)) ? n : currency === 'KHR' ? usdToRiel(Number(n)) : rielToUsd(Number(n));
                setFormData({
                  ...formData,
                  currency,
                  pricePerLiter: convert(formData.pricePerLiter),
                  amount: formData.amount === undefined || (formData.amount as unknown) === '' ? formData.amount : convert(Number(formData.amount)),
                });
              };
              const toggle = (currency: 'USD' | 'KHR', label: string) => (
                <button
                  type="button"
                  aria-pressed={(khr ? 'KHR' : 'USD') === currency}
                  onClick={() => switchTo(currency)}
                  className={`flex-1 min-h-[36px] px-3 rounded-full text-footnote font-semibold transition ${
                    (khr ? 'KHR' : 'USD') === currency ? 'bg-orange-500 text-white shadow-sm' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
              return (
                <div className="p-4 mb-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] ring-1 ring-slate-200/70 dark:ring-white/[0.06] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-bold flex items-center gap-2 text-orange-700 dark:text-orange-300 text-sm">
                      <Flame size={16} className="text-orange-500 dark:text-orange-400" /> {t('gasRefillDetails')}
                    </span>
                    <div className="flex items-center gap-1 p-1 rounded-full bg-slate-200/70 dark:bg-white/[0.08] w-40">
                      {toggle('USD', `$ ${t('usd')}`)}
                      {toggle('KHR', `៛ ${t('riel')}`)}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label={khr ? `${t('pricePerLiter')} (៛)` : `${t('pricePerLiter')} ($)`}
                      type="number"
                      inputMode="decimal"
                      placeholder={khr ? String(KHR_PER_USD) : '0.00'}
                      value={formData.pricePerLiter === undefined ? '' : formData.pricePerLiter}
                      onChange={(e) => {
                        const val = e.target.value === '' ? undefined : Number.parseFloat(e.target.value) || 0;
                        setFormData({ ...formData, pricePerLiter: val, amount: fill(val, formData.liters) });
                      }}
                    />
                    <Input
                      label={t('liters')}
                      type="number"
                      inputMode="decimal"
                      placeholder="0"
                      value={formData.liters === undefined ? '' : formData.liters}
                      onChange={(e) => {
                        const val = e.target.value === '' ? undefined : Number.parseFloat(e.target.value) || 0;
                        setFormData({ ...formData, liters: val, amount: fill(formData.pricePerLiter, val) });
                      }}
                    />
                  </div>
                  <ExpensePlace
                    t={t}
                    label={t('refillLocation')}
                    value={formData.location || ''}
                    onChange={(v) => setFormData({ ...formData, location: v })}
                    suggestions={gasLocationSuggestions}
                    onPlace={usePlace}
                    auto={!editingId}
                  />
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-white dark:bg-white/[0.06]">
                    <div>
                      <p className="text-caption font-semibold text-slate-500 dark:text-slate-400">{t('totalCost')}</p>
                      <p className="text-body font-bold tabular-nums text-orange-700 dark:text-orange-300">{fmt(amount)}</p>
                    </div>
                    <div>
                      <p className="text-caption font-semibold text-slate-500 dark:text-slate-400">{t('pricePerLiterShort')}</p>
                      <p className="text-body font-bold tabular-nums text-slate-900 dark:text-white">{price ? fmt(price) : '—'}</p>
                    </div>
                  </div>
                  {mismatch && (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 text-footnote text-amber-800 dark:text-amber-300">
                      <AlertCircle size={16} className="shrink-0" />
                      <span className="flex-1 min-w-0">
                        {fmt(price)} × {liters} L = <b className="tabular-nums">{fmt(computed)}</b>
                      </span>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, amount: computed })}
                        className="shrink-0 h-8 px-3 rounded-full bg-amber-500 text-white font-semibold active:scale-95 transition"
                      >
                        {t('useThisTotal')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

          {formData.category === 'Water' && (
            <WaterBillForm
              value={formData}
              onChange={setFormData}
              last={[...expenses].filter((e) => e.category === 'Water' && e.id !== editingId).sort((x, y) => y.date.localeCompare(x.date))[0]}
              t={t}
            />
          )}

          <div className="flex items-center justify-between gap-3 p-3 mb-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04]">
            <div className="flex items-center gap-3 min-w-0">
              <IconTile icon={<Repeat />} tone="purple" size="sm" />
              <div className="min-w-0">
                <span className="block text-body text-slate-900 dark:text-white">{t('recurringPayment')}</span>
                <span className="block text-footnote text-slate-500 dark:text-slate-400">{t('isSubscription')}</span>
              </div>
            </div>
            <Switch checked={formData.isSubscription || false} onChange={(c) => setFormData({ ...formData, isSubscription: c })} />
          </div>

          {formData.isSubscription && (
            <div>
              <FrequencyField
                t={t}
                value={formData.frequency}
                onChange={(frequency) => setFormData({ ...formData, frequency })}
                aside={
                  <Select
                    label={t('status')}
                    options={[
                      { value: 'Active', label: t('active') },
                      { value: 'Paused', label: t('paused') },
                      { value: 'Canceled', label: t('canceled') },
                    ]}
                    value={formData.status || 'Active'}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                  />
                }
              />
              <div className="mb-4 rounded-2xl bg-slate-50 p-3 dark:bg-white/[0.04]">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block text-body text-slate-900 dark:text-white">{t('trialLabel')}</span>
                    <span className="block text-footnote text-slate-500 dark:text-slate-400">{t('trialHint')}</span>
                  </div>
                  <Switch
                    checked={!!formData.trialEnds}
                    onChange={(on) => setFormData({ ...formData, trialEnds: on ? addDays(formData.date || todayISO(), 14) : undefined })}
                  />
                </div>
                {formData.trialEnds && (
                  <div className="mt-3">
                    <DatePicker label={t('trialEndsOn')} value={formData.trialEnds} onChange={(e) => setFormData({ ...formData, trialEnds: e.target.value })} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={isBudgetModalOpen}
        onClose={() => setIsBudgetModalOpen(false)}
        title={t('budgetSet')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSaveBudget}>
            {t('save')}
          </Button>
        }
      >
        <p className="text-footnote text-slate-500 dark:text-slate-400 mb-4">{t('setBudgetDesc')}</p>
        <Input
          label={t('budget')}
          type="number"
          inputMode="decimal"
          icon={<DollarSign />}
          value={Number.isFinite(newBudget) ? newBudget : ''}
          onChange={(e) => setNewBudget(parseFloat(e.target.value))}
          className="text-title tabular-nums"
        />
      </Modal>
    </div>
  );
};
