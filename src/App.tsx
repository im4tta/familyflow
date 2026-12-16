import { boardDay } from '@shared/board';
import { forChild } from '@shared/children';
import type { Lang } from '@shared/notifCopy';
import { isParent } from '@shared/permissions';
import { translate } from '@shared/translate';
import { type AppSettings, Category, type TranslateFn, type User } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import type React from 'react';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardHeaderActions, BoardNav } from './components/board/BoardNav';
import { type BoardTab, boardTabFrom, boardTabUrl } from './components/board/boardTabs';
import { ChildSwitcher } from './components/ChildSwitcher';
import { DialogHost } from './components/Dialog';
import { ScreenBoundary } from './components/ScreenBoundary';
import { Skeleton } from './components/Skeleton';
import { AddSheet } from './components/shell/AddSheet';
import { BottomNav, type NavTab } from './components/shell/BottomNav';
import { type FamilyQuickAddType, isFamilyQuickAdd } from './components/shell/familyQuickAddType';
import { LimitedShell, type LimitedTab } from './components/shell/LimitedShell';
import { PageBar } from './components/shell/PageBar';
import { PasskeyPrompt } from './components/shell/PasskeyPrompt';
import { PullToRefresh } from './components/shell/PullToRefresh';
import { QuickAdd, type QuickAddType } from './components/shell/QuickAdd';
import { SearchSheet } from './components/shell/SearchSheet';
import { BellButton, ShellContext } from './components/shell/ShellContext';
import { Sidebar } from './components/shell/Sidebar';
import { useHideOnScroll } from './components/shell/useHideOnScroll';
import { ToastHost, toast } from './components/Toast';
import { AlertsView } from './components/views/Alerts';
import { ExploreView } from './components/views/Explore';
import { BOOTSTRAP_KEY, NOTIFICATIONS_KEY, refreshAll, useBootstrap, useNotifications, useSaveMilestone } from './hooks';
import { useActiveChild } from './hooks/useActiveChild';
import { useSwipe } from './hooks/useSwipe';
import { useViewportHeal } from './hooks/useViewportHeal';
import { setLiquidSettings, useLiquid } from './liquid';
import { navigate, PATHS, useRoute } from './router';
import { ApiError, logoutRequest, UNAUTHENTICATED_EVENT } from './services/api';
import { backgroundPaused } from './services/backgroundGuard';
import { readableOn } from './services/color';
import { loadOptionalFont } from './services/fonts';
import { lazyView } from './services/lazyView';
import { keptCount, sendKept, setOutboxOwner } from './services/outbox';
import { detachPush, getPushState, syncPushSubscription } from './services/push';
import { deleteRecord, saveRecord } from './services/records';
import { bindBackButton, miniAppRefused, startMiniApp, startRoute } from './services/tma';

const DevelopmentView = lazyView(() => import('./components/views/Development').then((m) => ({ default: m.DevelopmentView })));
const HealthView = lazyView(() => import('./components/views/Health').then((m) => ({ default: m.HealthView })));
// Sheets opened now and then load the first time they are opened, not with the app.
const AskSheet = lazyView(() => import('./components/shell/AskSheet').then((m) => ({ default: m.AskSheet })));
const FamilyQuickAdd = lazyView(() => import('./components/shell/FamilyQuickAdd').then((m) => ({ default: m.FamilyQuickAdd })));
const FinanceView = lazyView(() => import('./components/views/Finance').then((m) => ({ default: m.FinanceView })));
const PlanningView = lazyView(() => import('./components/views/Planning').then((m) => ({ default: m.PlanningView })));
const CaregiversView = lazyView(() => import('./components/views/Caregivers').then((m) => ({ default: m.CaregiversView })));
const FamilyDatesView = lazyView(() => import('./components/views/FamilyDates').then((m) => ({ default: m.FamilyDatesView })));
const ChoresView = lazyView(() => import('./components/views/Chores').then((m) => ({ default: m.ChoresView })));
const HouseholdView = lazyView(() => import('./components/views/Household').then((m) => ({ default: m.HouseholdView })));
const ChildrenView = lazyView(() => import('./components/views/Children').then((m) => ({ default: m.ChildrenView })));
const MedicalCardsView = lazyView(() => import('./components/views/MedicalCards').then((m) => ({ default: m.MedicalCardsView })));
const ShoppingView = lazyView(() => import('./components/views/Shopping').then((m) => ({ default: m.ShoppingView })));
const PocketMoneyView = lazyView(() => import('./components/views/PocketMoney').then((m) => ({ default: m.PocketMoneyView })));
const ChildPocketView = lazyView(() => import('./components/views/ChildPocket').then((m) => ({ default: m.ChildPocketView })));
const SharedCostsView = lazyView(() => import('./components/views/SharedCosts').then((m) => ({ default: m.SharedCostsView })));
const DocumentsView = lazyView(() => import('./components/views/Documents').then((m) => ({ default: m.DocumentsView })));
const GoalsView = lazyView(() => import('./components/views/Goals').then((m) => ({ default: m.GoalsView })));
const LoansView = lazyView(() => import('./components/views/Loans').then((m) => ({ default: m.LoansView })));
const EducationView = lazyView(() => import('./components/views/Education').then((m) => ({ default: m.EducationView })));
const TripPlanView = lazyView(() => import('./components/views/TripPlan').then((m) => ({ default: m.TripPlanView })));
const AnalyticsView = lazyView(() => import('./components/views/Analytics').then((m) => ({ default: m.AnalyticsView })));
const SettingsView = lazyView(() => import('./components/views/Settings').then((m) => ({ default: m.SettingsView })));
const CalendarView = lazyView(() => import('./components/views/Calendar').then((m) => ({ default: m.CalendarView })));
const LoginView = lazyView(() => import('./components/views/Login').then((m) => ({ default: m.LoginView })));
const BoardView = lazyView(() => import('./components/views/Board').then((m) => ({ default: m.BoardView })));
const DashboardView = lazyView(() => import('./components/views/Dashboard').then((m) => ({ default: m.DashboardView })));
const Backgrounds = lazyView(() => import('./components/Backgrounds').then((m) => ({ default: m.LiveBackground })));

const ACCENTS: Record<string, string> = {
  indigo: '#4F46E5',
  rose: '#E11D48',
  blue: '#2563EB',
  emerald: '#059669',
  orange: '#F97316',
  violet: '#7C3AED', // was #8B5CF6, 4.2:1 with either white or ink text; this reaches 5.7:1 with white
  cyan: '#06b6d4',
  fuchsia: '#d946ef',
  lime: '#84cc16',
  christmas: '#D42426',
  lavender: '#7C4DDB',
  periwinkle: '#5753B0',
  rust: '#C1502E',
  gilt: '#C99A4A',
  moss: '#57705A',
};
// Corner radius presets for [controls, cards, sheets]. Kept in the range native apps use; "large" is the default.
const RADII: Record<string, [string, string, string]> = {
  small: ['0.5rem', '0.75rem', '1rem'],
  medium: ['0.625rem', '0.875rem', '1.25rem'],
  large: ['0.875rem', '1.5rem', '1.75rem'],
  full: ['1rem', '1.75rem', '2rem'],
};

const DEFAULT_SETTINGS: AppSettings = {
  font: 'sans',
  density: 'comfortable',
  accentColor: 'lavender',
  glassIntensity: 'high',
  language: 'km',
  monthlyBudget: 0,
  cornerRadius: 'large',
  appStyle: 'liquid',
  theme: 'playful',
  navStyle: 'docked',
  liveBackground: 'none',
};

const MODULES = new Set<Category>([
  Category.Development,
  Category.Health,
  Category.Finance,
  Category.Planning,
  Category.Caregivers,
  Category.Analytics,
  Category.Alerts,
  Category.Board,
  Category.Dates,
  Category.TripPlan,
  Category.Household,
  Category.Chores,
  Category.Children,
  Category.Education,
  Category.Loans,
  Category.Documents,
  Category.MedicalCard,
  Category.SharedCosts,
  Category.Pocket,
  Category.Shopping,
  Category.Goals,
]);

const Spinner = () => (
  <div className="flex min-h-[60dvh] items-center justify-center" role="status" aria-label="Loading">
    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
  </div>
);

/** What a screen looks like while its code or data arrives: a headline, a hero block, a grid of tiles and a few rows. */
const ScreenSkeleton = () => (
  <div role="status" aria-label="Loading" aria-busy="true" className="space-y-5 px-4 pt-6">
    <Skeleton className="h-9 w-2/3" />
    <Skeleton className="h-40 w-full !rounded-3xl" />
    <div className="grid grid-cols-2 gap-3">
      <Skeleton className="h-28 !rounded-3xl" />
      <Skeleton className="h-28 !rounded-3xl" />
      <Skeleton className="h-28 !rounded-3xl" />
      <Skeleton className="h-28 !rounded-3xl" />
    </div>
    <Skeleton className="h-16 w-full" />
    <Skeleton className="h-16 w-full" />
  </div>
);

const tabOf = (c: Category): NavTab | null =>
  c === Category.Dashboard || c === Category.Board
    ? 'home'
    : c === Category.Calendar
      ? 'calendar'
      : c === Category.Settings
        ? 'profile'
        : c === Category.Alerts
          ? null
          : 'explore';

const App: React.FC = () => {
  const qc = useQueryClient();
  const { route, deepLink, go, consume, back } = useRoute();
  const category = route.category;

  const boot = useBootstrap();
  const signedOut = boot.error instanceof ApiError && boot.error.status === 401;
  const user: User | null = boot.data?.user ?? null;

  // ---------- settings, theme, language ----------
  const [settings, setSettings] = useState<AppSettings>(() => ({ ...DEFAULT_SETTINGS, language: (localStorage.getItem('app_language') as Lang) || 'km' }));
  // Light until someone chooses dark (the toggle in Settings remembers it); the phone's own setting is not used any more.
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.theme === 'dark');
  const serverSettings = boot.data?.settings;
  useEffect(() => {
    if (serverSettings) setSettings(serverSettings);
  }, [serverSettings]);

  const liquid = useLiquid();

  const t: TranslateFn = useCallback(
    (key: string) => {
      return translate(settings.language, key);
    },
    [settings.language],
  );

  const changeSettings = useCallback((s: AppSettings) => {
    setSettings(s);
    localStorage.setItem('app_language', s.language);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    // The glass package reads light or dark from data-theme (the page's own data-theme names the look, so it goes on <body>).
    document.body.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    // The browser bar matches the theme's page background.
    const bars: Record<string, [string, string]> = { playful: ['#F4F2F8', '#121019'], calm: ['#E9F0FC', '#090F1F'], mono: ['#FFFFFF', '#09090B'] };
    const [lightBar, darkBar] = bars[settings.theme ?? 'playful'] ?? bars.playful;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? darkBar : lightBar);
  }, [darkMode, settings.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.language || 'km';
    // One UI family: Inter for Latin text with Kantumruy Pro filling in every Khmer character. The English-only
    // font choices keep Kantumruy Pro as the fallback so mixed Khmer/English text always renders in a matching style.
    const UI = '"Inter Variable", "Kantumruy Pro Variable", system-ui, -apple-system, sans-serif';
    const fonts: Record<string, string> = {
      serif: 'Georgia, "Kantumruy Pro Variable", serif',
      mono: 'Menlo, "Kantumruy Pro Variable", monospace',
      quicksand: '"Quicksand Variable", "Kantumruy Pro Variable", sans-serif',
      newsreader: '"Newsreader Variable", Georgia, "Kantumruy Pro Variable", serif',
    };
    loadOptionalFont(settings.font);
    root.style.setProperty('--font-family', settings.language === 'km' ? UI : (fonts[settings.font] ?? UI));
    const hex = ACCENTS[settings.accentColor] ?? ACCENTS.lavender;
    const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    // On dark backgrounds the accent is lifted 30% towards white, so links and icons in deep accents (periwinkle,
    // indigo) stay readable.
    const primary = darkMode ? rgb.map((c) => Math.round(c * 0.7 + 255 * 0.3)) : rgb;
    root.style.setProperty('--color-primary', primary.join(' '));
    // Text on a filled accent: white or ink, whichever reads better on this accent in this theme (lime and cyan need ink).
    root.style.setProperty('--on-primary', readableOn(primary));
    // The soft tint: 45% accent over white. Filled buttons and hero cards use it with ink text, so they stay
    // readable whatever accent is chosen (white text on a mid-tone accent often isn't).
    root.style.setProperty('--color-primary-soft', rgb.map((c) => Math.round(c * 0.45 + 255 * 0.55)).join(' '));
    const [md, lg, xl] = RADII[settings.cornerRadius || 'large'] ?? RADII.large;
    root.style.setProperty('--radius-md', md);
    root.style.setProperty('--radius-lg', lg);
    root.style.setProperty('--radius-xl', xl);
    root.style.setProperty(
      '--shadow-glass',
      settings.appStyle === 'neumorphic'
        ? darkMode
          ? '10px 10px 20px #0d1321, -10px -10px 20px #202f4b'
          : '10px 10px 24px #cdd3dc, -10px -10px 24px #ffffff'
        : '0 8px 32px 0 rgba(31, 38, 135, 0.15)',
    );
    root.setAttribute('data-app-style', settings.appStyle || 'liquid');
    setLiquidSettings(settings.appStyle || 'liquid', settings.glassIntensity || 'high');
    root.setAttribute('data-theme', settings.theme || 'playful');
  }, [settings, darkMode]);

  // Which surfaces use the glass material: the CSS reads this, not the setting, because the device level can turn it off.
  useEffect(() => {
    document.documentElement.setAttribute('data-liquid', liquid.on ? 'on' : 'off');
  }, [liquid.on]);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    localStorage.theme = next ? 'dark' : 'light';
  };

  // ---------- notifications ----------
  // A child or a guest has no alert inbox and no family notifications to subscribe to.
  const parent = !!user && isParent(user.role);
  const limitedHome = !!user && !parent;
  const { data: notifications = [], isLoading: notificationsLoading } = useNotifications(parent);
  const unread = boot.data ? (notifications.length ? notifications.filter((n) => !n.read).length : boot.data.unread) : 0;
  const [pushOn, setPushOn] = useState(true);

  useEffect(() => {
    if (!user || !isParent(user.role)) return;
    getPushState().then(
      (s) => setPushOn(s === 'on' || s === 'unsupported' || s === 'unconfigured'),
      () => {},
    );
    syncPushSubscription();
  }, [user]);

  useEffect(() => {
    if ('setAppBadge' in navigator) (unread > 0 ? (navigator as any).setAppBadge(unread) : (navigator as any).clearAppBadge()).catch?.(() => {});
  }, [unread]);

  // Doses and temperatures kept on the phone while offline: sent when the app opens, comes back online, or comes to the front.
  useEffect(() => {
    setOutboxOwner(user?.username);
    if (!user) return;
    const flush = async () => {
      if (!keptCount() || !navigator.onLine) return;
      const { sent, dropped } = await sendKept(
        (c, r) => saveRecord(c, r as never),
        (c, id) => deleteRecord(c, id),
      );
      if (sent) toast(t('offlineSent'));
      if (dropped) toast(t('offlineDropped'), 'error');
      if (sent || dropped) refreshAll(qc);
    };
    void flush();
    const onVisible = () => document.visibilityState === 'visible' && void flush();
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user, qc, t]);

  // Messages from the service worker: a push arrived while the app is open, or a notification was tapped.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'push') refreshAll(qc);
      if (e.data?.type === 'navigate' && typeof e.data.url === 'string') navigate(e.data.url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [qc]);

  // ---------- inside Telegram ----------
  // A child or a guest has two screens at most; "home" for them is the address.
  const limitedTab: LimitedTab =
    user?.role === 'Child' && category === Category.Chores ? 'chores' : user?.role === 'Child' && category === Category.Pocket ? 'pocket' : 'household';
  const atHome = user && !isParent(user.role) ? limitedTab === 'household' : category === Category.Dashboard;
  const signedInHere = !!user;
  const started = useRef(false);

  useEffect(() => {
    void startMiniApp();
  }, []);

  // A start parameter (a link made to open the tasks, say) takes the person there once, after they are signed in.
  useEffect(() => {
    if (!signedInHere || started.current) return;
    started.current = true;
    const to = startRoute();
    if (to && category === Category.Dashboard) navigate(to, { replace: true });
  }, [signedInHere, category]);

  // Telegram's own back arrow, while the person is not on their first screen.
  useEffect(() => {
    if (!signedInHere) return;
    let off = () => {};
    let live = true;
    void bindBackButton(!atHome, () => (window.history.length > 1 ? back() : navigate(limitedHome ? PATHS[Category.Household] : '/', { replace: true }))).then(
      (stop) => {
        if (live) off = stop;
        else stop();
      },
    );
    return () => {
      live = false;
      off();
    };
  }, [signedInHere, atHome, back, limitedHome]);

  // ---------- session ----------
  const [justSignedInWithPassword, setJustSignedInWithPassword] = useState(false);
  const signOut = useCallback(async () => {
    await detachPush();
    await logoutRequest().catch(() => {});
    await Promise.all(['api-bootstrap', 'photos'].map((c) => caches.delete(c).catch(() => false)));
    qc.clear();
    navigate('/', { replace: true });
    await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
  }, [qc]);

  useEffect(() => {
    const onExpired = () => {
      qc.removeQueries({ queryKey: NOTIFICATIONS_KEY });
      qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
    };
    window.addEventListener(UNAUTHENTICATED_EVENT, onExpired);
    return () => window.removeEventListener(UNAUTHENTICATED_EVENT, onExpired);
  }, [qc]);

  const onLogin = async (_user: User, method: 'password' | 'passkey' | 'telegram') => {
    setJustSignedInWithPassword(method === 'password');
    await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
  };

  // ---------- connectivity + keyboard ----------
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  useViewportHeal();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setKeyboardOpen(vv.height < window.innerHeight * 0.75);
    vv.addEventListener('resize', update);
    return () => vv.removeEventListener('resize', update);
  }, []);

  // The tab bar slides away while reading down a screen and comes back on the first scroll up.
  const scrolledAway = useHideOnScroll(category);

  // ---------- data + actions ----------
  const data = boot.data?.data;
  const saveMilestone = useSaveMilestone();
  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY }), [qc]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState<{ type: QuickAddType | FamilyQuickAddType; initial?: Record<string, string> } | null>(null);
  // The ➕ button: give medicine or take a temperature on Home (the illness card's sheets), or add an expense or a health record.
  const [quickRequest, setQuickRequest] = useState<{ mode: 'give' | 'check'; n: number } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const onQuickAdd = useCallback((type: QuickAddType | FamilyQuickAddType, initial?: Record<string, string>) => setQuickAdd({ type, initial }), []);

  // "/" or Ctrl/Cmd+K opens the search (parents only, and not while typing in a field).
  useEffect(() => {
    if (!parent) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(input|textarea|select)$/i.test((e.target as HTMLElement | null)?.tagName ?? '') || (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [parent]);

  const caregivers = data?.caregivers ?? [];
  const accounts = boot.data?.accounts;
  const familyNames = useMemo(
    () => [...(accounts ?? []).flatMap((a) => [a.username, a.name]), ...caregivers.filter((c) => c.role !== 'Child').map((c) => c.name)],
    [accounts, caregivers],
  );
  // The child the Development screen shows; growth and milestones are filtered to them.
  const { children: kids, child: activeChild, select: selectChild } = useActiveChild(caregivers);
  const childDob = activeChild?.dateOfBirth;
  const childGrowth = useMemo(() => forChild(data?.growth ?? [], activeChild?.id, kids), [data?.growth, activeChild?.id, kids]);
  const childMilestones = useMemo(() => forChild(data?.milestones ?? [], activeChild?.id, kids), [data?.milestones, activeChild?.id, kids]);

  // Family Board's own bar: switching section replaces the address, so Back leaves it.
  const selectBoardTab = (tab: BoardTab) => {
    navigate(boardTabUrl(tab), { replace: true });
    window.scrollTo({ top: 0 });
  };
  const selectTab = (tab: NavTab) =>
    tab === 'add'
      ? setAddOpen(true)
      : go(tab === 'home' ? Category.Dashboard : tab === 'explore' ? Category.Explore : tab === 'calendar' ? Category.Calendar : Category.Settings);
  const openUrl = (url: string) => navigate(url);

  // Home and the Family Board sit side by side: swipe left on Home to open the board, right on the board to come back,
  // and the screens slide in from the side they came from.
  const viewRef = useRef<HTMLDivElement>(null);
  const slide = useRef<{ category: Category; from: Category | null; cls: string }>({ category, from: null, cls: 'view-enter' });
  if (slide.current.category !== category) {
    const from = slide.current.category;
    const cls =
      from === Category.Dashboard && category === Category.Board
        ? 'view-slide-from-right'
        : from === Category.Board && category === Category.Dashboard
          ? 'view-slide-from-left'
          : 'view-enter';
    slide.current = { category, from, cls };
  }
  const signedIn = !!user && !!data;
  const boardTab = boardTabFrom(route.params);
  useSwipe({
    target: viewRef,
    onLeft: signedIn && category === Category.Dashboard ? () => go(Category.Board) : undefined,
    // Only from Today, so a sideways swipe inside the other sections never throws you out of Family Board.
    onRight:
      signedIn && category === Category.Board && boardTab === 'home'
        ? () => (slide.current.from === Category.Dashboard && window.history.length > 1 ? back() : navigate(PATHS[Category.Dashboard], { replace: true }))
        : undefined,
  });

  // Scroll to top on screen change
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll back to the top whenever the screen changes
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [category]);

  // ---------- render ----------
  // A background that crashed this device's page twice in a row stays off until a new one is chosen in Settings.
  const liveBackground = backgroundPaused() ? 'none' : settings.liveBackground;
  const background =
    liveBackground !== 'none' ? (
      <Suspense fallback={null}>
        <Backgrounds kind={liveBackground} />
      </Suspense>
    ) : null;
  const shell = `min-h-[100dvh] ${liveBackground !== 'none' ? 'bg-transparent' : 'bg-canvas dark:bg-canvas-dark'} transition-colors duration-300 overflow-x-hidden`;

  if (boot.isPending && !signedOut) {
    return (
      <div className={shell}>
        <ScreenSkeleton />
      </div>
    );
  }

  if (!user || !data) {
    return (
      <div className={shell}>
        {background}
        <ToastHost />
        <DialogHost />
        {boot.error && !signedOut ? (
          <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t(boot.error instanceof ApiError && boot.error.status > 0 ? 'serverError' : 'networkError')}
            </p>
            {boot.error instanceof ApiError && boot.error.status > 0 && (
              <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400 break-words">
                {boot.error.status}: {boot.error.message}
              </p>
            )}
            <button type="button" onClick={() => boot.refetch()} className="px-5 min-h-[44px] rounded-full bg-primary text-on-primary font-bold text-sm">
              {t('retry')}
            </button>
          </div>
        ) : (
          <Suspense fallback={<Spinner />}>
            <LoginView
              onLogin={onLogin}
              t={t}
              currentLang={settings.language}
              onLanguageChange={(language: Lang) => changeSettings({ ...settings, language })}
              notice={miniAppRefused() ? t('tmaNotLinked') : undefined}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // A child or a guest gets their own small screen, never the family's app (the server refuses the rest in any case).
  if (!isParent(user.role)) {
    const tabs: LimitedTab[] = user.role === 'Child' ? ['household', 'chores', 'pocket'] : ['household'];
    return (
      <div className={shell}>
        <ToastHost />
        <DialogHost />
        <LimitedShell
          user={user}
          t={t}
          tabs={tabs}
          active={limitedTab}
          onSelect={(tab) => go(tab === 'chores' ? Category.Chores : tab === 'pocket' ? Category.Pocket : Category.Household)}
        >
          <Suspense fallback={<ScreenSkeleton />}>
            {limitedTab === 'chores' ? (
              <ChoresView user={user} t={t} />
            ) : limitedTab === 'pocket' ? (
              <ChildPocketView t={t} lang={settings.language} />
            ) : (
              <HouseholdView caregivers={[]} t={t} lang={settings.language} role={user.role} />
            )}
          </Suspense>
        </LimitedShell>
      </div>
    );
  }

  const common = { isDark: darkMode, onRefresh: refresh, t, lang: settings.language };
  const avatar = boot.data?.avatar;
  const isModule = MODULES.has(category);
  // Kid mode takes over the whole screen: no tab bar, no way out into the rest of the app except holding the lock.
  const kidMode = category === Category.Board && boardTab === 'kid';
  const shellValue = {
    unread,
    openAlerts: () => go(Category.Alerts),
    onAlerts: category === Category.Alerts,
    isModule,
    bellLabel: t('alerts'),
  };

  const content = (() => {
    switch (category) {
      case Category.Dashboard:
        return (
          <DashboardView
            user={user}
            userAvatar={avatar}
            expenses={data.expenses}
            healthRecords={data.health}
            trips={data.trips}
            milestones={data.milestones}
            growthRecords={data.growth}
            caregivers={caregivers}
            onNavigate={go}
            quickRequest={quickRequest}
            onSearch={() => setSearchOpen(true)}
            onAsk={parent ? () => setAskOpen(true) : undefined}
            t={t}
            monthlyBudget={settings.monthlyBudget}
            onRefresh={refresh}
          />
        );
      case Category.Explore:
        return (
          <ExploreView
            expenses={data.expenses}
            healthRecords={data.health}
            growthRecords={data.growth}
            milestones={data.milestones}
            trips={data.trips}
            caregivers={caregivers}
            monthlyBudget={settings.monthlyBudget}
            t={t}
            onNavigate={go}
            onSearch={() => setSearchOpen(true)}
            onAsk={parent ? () => setAskOpen(true) : undefined}
          />
        );
      case Category.Alerts:
        return (
          <AlertsView
            notifications={notifications}
            loading={notificationsLoading}
            lang={settings.language}
            t={t}
            pushOn={pushOn}
            onOpen={openUrl}
            onSetupPush={() => go(Category.Settings)}
          />
        );
      case Category.Development:
        return (
          <>
            <div className="mb-3">
              <ChildSwitcher kids={kids} active={activeChild} onSelect={selectChild} t={t} />
            </div>
            <DevelopmentView
              key={activeChild?.id}
              milestones={childMilestones}
              growthRecords={childGrowth}
              childDob={childDob}
              childId={activeChild?.id}
              deepLink={deepLink}
              onConsumeDeepLink={consume}
              onToggleMilestone={(id: string) => {
                const m = data.milestones.find((x) => x.id === id);
                if (m) saveMilestone.mutate({ ...m, completed: !m.completed, dateCompleted: m.completed ? undefined : new Date().toLocaleDateString('sv-SE') });
              }}
              {...common}
            />
          </>
        );
      case Category.Children:
        return (
          <ChildrenView
            caregivers={caregivers}
            growthRecords={data.growth}
            healthRecords={data.health}
            t={t}
            deepLink={deepLink}
            onConsumeDeepLink={consume}
            onNavigate={go}
          />
        );
      case Category.MedicalCard:
        return <MedicalCardsView caregivers={caregivers} health={data.health} growth={data.growth} t={t} lang={settings.language} />;
      case Category.SharedCosts:
        return <SharedCostsView caregivers={caregivers} t={t} />;
      case Category.Pocket:
        return <PocketMoneyView t={t} lang={settings.language} />;
      case Category.Shopping:
        return <ShoppingView t={t} userName={user.name} />;
      case Category.Documents:
        return <DocumentsView caregivers={caregivers} t={t} deepLink={deepLink} onConsumeDeepLink={consume} />;
      case Category.Goals:
        return <GoalsView caregivers={caregivers} t={t} onNavigate={go} />;
      case Category.Loans:
        return <LoansView settings={settings} onUpdateSettings={changeSettings} t={t} deepLink={deepLink} onConsumeDeepLink={consume} />;
      case Category.Education:
        return <EducationView caregivers={caregivers} lang={settings.language} t={t} deepLink={deepLink} onConsumeDeepLink={consume} onNavigate={go} />;
      case Category.Health:
        return (
          <HealthView
            records={data.health}
            growthRecords={data.growth}
            userName={user.name}
            caregivers={caregivers}
            deepLink={deepLink}
            onConsumeDeepLink={consume}
            {...common}
          />
        );
      case Category.Finance:
        return (
          <FinanceView
            expenses={data.expenses}
            statements={data.statements ?? []}
            familyNames={familyNames}
            monthlyBudget={settings.monthlyBudget}
            settings={settings}
            onUpdateSettings={changeSettings}
            deepLink={deepLink}
            onConsumeDeepLink={consume}
            userName={user.name}
            {...common}
          />
        );
      case Category.Planning:
        return <PlanningView trips={data.trips} {...common} />;
      case Category.Caregivers:
        return <CaregiversView caregivers={caregivers} user={user} onNavigate={go} {...common} />;
      case Category.Dates:
        return <FamilyDatesView caregivers={caregivers} onNavigate={go} t={t} />;
      case Category.Chores:
        return <ChoresView user={user} t={t} />;
      case Category.Household:
        return <HouseholdView caregivers={caregivers} t={t} lang={settings.language} role={user.role} onNavigate={go} />;
      case Category.TripPlan:
        return <TripPlanView caregivers={caregivers} onNavigate={go} t={t} />;
      case Category.Analytics:
        return (
          <AnalyticsView
            expenses={data.expenses}
            healthRecords={data.health}
            growthRecords={data.growth}
            milestones={data.milestones}
            trips={data.trips}
            caregivers={caregivers}
            {...common}
          />
        );
      case Category.Settings:
        return <SettingsView user={user} avatar={avatar} settings={settings} onSettingsChange={changeSettings} onSignOut={signOut} t={t} />;
      case Category.Board:
        return <BoardView caregivers={caregivers} user={user} t={t} lang={settings.language} accounts={accounts ?? []} onNavigate={go} />;
      case Category.Calendar:
        return <CalendarView trips={data.trips} healthRecords={data.health} caregivers={caregivers} onQuickAdd={onQuickAdd} {...common} />;
      default:
        return null;
    }
  })();

  return (
    <div className={shell}>
      {background}
      {liquid.on && <div className="liquid-backdrop" aria-hidden="true" />}
      <ToastHost />
      <DialogHost />

      {!kidMode && (
        <Sidebar
          active={category}
          unread={unread}
          userName={user.name}
          userRole={t(`role${user.role}`)}
          userAvatar={avatar}
          darkMode={darkMode}
          t={t}
          onSelect={go}
          onToggleTheme={toggleTheme}
          onSignOut={signOut}
        />
      )}

      {!online && (
        <div
          role="status"
          className="fixed top-0 inset-x-0 z-[90] pt-[env(safe-area-inset-top)] bg-amber-500 text-white text-footnote font-medium text-center py-1.5 px-3"
        >
          {t('offlineBanner')}
        </div>
      )}

      <main
        className={`relative z-10 ${kidMode ? '' : 'md:pl-64'} min-h-[100dvh] pt-[env(safe-area-inset-top)] ${kidMode ? 'pb-[env(safe-area-inset-bottom,0px)]' : 'pb-[calc(env(safe-area-inset-bottom,0px)+96px)]'} md:pb-8`}
      >
        <div className="px-4 md:px-8 py-3 md:py-6 max-w-6xl mx-auto">
          <ShellContext.Provider value={shellValue}>
            {isModule && !kidMode && (
              <PageBar
                title={t(category.toLowerCase())}
                backLabel={category === Category.Board ? t('appName') : category === Category.Alerts ? t('home') : t('explore')}
                onBack={() =>
                  window.history.length > 1
                    ? back()
                    : navigate(PATHS[category === Category.Alerts || category === Category.Board ? Category.Dashboard : Category.Explore])
                }
                right={
                  category === Category.Board ? (
                    <BoardHeaderActions active={boardTab === 'manage'} label={t('boardTabManage')} onManage={() => selectBoardTab('manage')} />
                  ) : (
                    <BellButton compact />
                  )
                }
              />
            )}
            <ScreenBoundary resetKey={category} title={t('screenFailedTitle')} message={t('screenFailedMessage')} reload={t('screenReload')}>
              <Suspense fallback={<ScreenSkeleton />}>
                <div ref={viewRef}>
                  <div key={category} className={slide.current.cls}>
                    {content}
                  </div>
                </div>
              </Suspense>
            </ScreenBoundary>
          </ShellContext.Provider>
        </div>
      </main>

      <PullToRefresh onRefresh={() => refreshAll(qc)} label={t('loading')} />
      {kidMode ? null : category === Category.Board ? (
        <BoardNav active={boardTab} hidden={keyboardOpen || scrolledAway} t={t} today={boardDay(new Date().toISOString())} onSelect={selectBoardTab} />
      ) : (
        <BottomNav
          active={tabOf(category)}
          userName={user.name}
          userAvatar={avatar}
          hidden={keyboardOpen || scrolledAway}
          labels={{ home: t('home'), explore: t('explore'), add: t('add'), calendar: t('calendar'), profile: t('profile') }}
          onSelect={selectTab}
          variant={settings.navStyle}
          canAdd={parent}
        />
      )}
      {parent && !kidMode && (
        <AddSheet
          t={t}
          open={addOpen}
          onClose={() => setAddOpen(false)}
          onPick={(c) => {
            if (c === 'glucose' || c === 'vitals' || c === 'labs') return go(Category.Health, c, 'add');
            if (c === 'give' || c === 'check') {
              go(Category.Dashboard);
              return setQuickRequest({ mode: c, n: Date.now() });
            }
            onQuickAdd(c);
          }}
        />
      )}

      {searchOpen && (
        <SearchSheet
          data={{ expenses: data.expenses, health: data.health, trips: data.trips, milestones: data.milestones }}
          caregivers={caregivers}
          t={t}
          onOpen={go}
          onClose={() => setSearchOpen(false)}
        />
      )}
      <Suspense fallback={null}>
        {askOpen && parent && <AskSheet t={t} onClose={() => setAskOpen(false)} />}
        {quickAdd && isFamilyQuickAdd(quickAdd.type) && (
          <FamilyQuickAdd type={quickAdd.type} caregivers={caregivers} lang={settings.language} t={t} onNavigate={go} onClose={() => setQuickAdd(null)} />
        )}
      </Suspense>
      {quickAdd && !isFamilyQuickAdd(quickAdd.type) && <QuickAdd type={quickAdd.type} initial={quickAdd.initial} t={t} onClose={() => setQuickAdd(null)} />}
      <PasskeyPrompt enabled={justSignedInWithPassword} t={t} />
    </div>
  );
};

export default App;
