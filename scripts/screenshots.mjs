/**
 * Takes the screenshots in docs/screenshots: fills an empty dev database with a made-up family, then photographs the main screens
 * on a phone-sized window in English, plus a few in Khmer and in the dark theme.
 *
 *   npm run dev            # in one terminal (no DATABASE_URL: the throwaway in-memory database)
 *   npm run screenshots    # in another
 *
 * Point it at another address with BASE_URL. It signs in as the dev server's demo account (demo / demo-password), so it does not run
 * against a real deployment. Records have fixed ids: running it again saves the same records again instead of adding more.
 * Name screens to take only those: `npm run screenshots -- home finance`.
 * It needs Playwright's Chromium: `npx playwright install chromium` once. To use a Chrome or Chromium already on the machine instead,
 * give its path in CHROMIUM_PATH.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');
const USER = { username: 'demo', password: 'demo-password' };
const PASSKEY_DISMISSED = 'ff_passkey_prompt_dismissed';

// ---------- dates, in Phnom Penh time, so the pictures always look current ----------
const pp = () => new Date(Date.now() + 7 * 3600_000);
const iso = (d) => d.toISOString().slice(0, 10);
const today = iso(pp());
const day = (n) => iso(new Date(pp().getTime() + n * 86_400_000));
/** An instant on day n at hh:mm Phnom Penh time. */
const at = (n, hh, mm = 0) => {
  const d = new Date(`${day(n)}T00:00:00Z`);
  return new Date(d.getTime() + (hh * 60 + mm - 7 * 60) * 60_000).toISOString();
};

// ---------- the API, with the session cookie ----------
let cookie = '';
const api = async (method, path, body) => {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: BASE, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};
const put = (path, body) => api('PUT', path, body);

/** What the app uses until someone changes a setting (src/App.tsx). */
const DEFAULT_SETTINGS = {
  font: 'sans',
  density: 'comfortable',
  accentColor: 'lavender',
  glassIntensity: 'high',
  language: 'en',
  monthlyBudget: 0,
  cornerRadius: 'large',
  appStyle: 'liquid',
  theme: 'playful',
  navStyle: 'docked',
  liveBackground: 'none',
};
let settings = DEFAULT_SETTINGS;
const setLanguage = (language) => put('/settings', { ...settings, language });

const ME = USER.username;
const CHILD = 'c3';
const BABY = 'c5';
/** The baby is a little under six months old, so her six-month vaccines are coming up. */
const addMonths = (isoDay, n) => {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return iso(d);
};
const BABY_DOB = addMonths(day(20), -6);
const DAD = 'c1';
const MOM = 'c2';

const seed = async () => {
  await api('POST', '/auth/login', USER);
  const boot = await api('GET', '/bootstrap');
  settings = { ...DEFAULT_SETTINGS, ...(boot.settings ?? {}) };
  // Every record has a fixed id, so running the script again saves the same records again rather than adding more.

  // People: the starter family, with a little more about each.
  await put(`/data/caregivers/${DAD}`, {
    id: DAD,
    name: 'Kosal (Dad)',
    role: 'Parent',
    phone: '012 345 678',
    email: '',
    accessLevel: 'Full',
    lastActive: 'Just now',
    dateOfBirth: '1988-03-21',
    bloodType: 'O+',
  });
  await put(`/data/caregivers/${MOM}`, {
    id: MOM,
    name: 'Chanthy (Mom)',
    role: 'Parent',
    phone: '017 888 210',
    email: '',
    accessLevel: 'Full',
    lastActive: '1 hour ago',
    dateOfBirth: '1990-09-02',
    bloodType: 'A+',
    allergies: 'Penicillin',
  });
  await put(`/data/caregivers/${CHILD}`, {
    id: CHILD,
    name: 'Vichea (Son)',
    role: 'Child',
    phone: '',
    email: '',
    accessLevel: 'ViewOnly',
    lastActive: 'Today',
    dateOfBirth: '2023-05-14',
    bloodType: 'O+',
    doctorName: 'Dr. Sophea',
  });
  await put(`/data/caregivers/${BABY}`, {
    id: BABY,
    name: 'Bopha (Daughter)',
    role: 'Child',
    phone: '',
    email: '',
    accessLevel: 'ViewOnly',
    lastActive: 'Today',
    dateOfBirth: BABY_DOB,
  });
  await put('/data/caregivers/c4', {
    id: 'c4',
    name: 'Grandma Sokha',
    role: 'Grandparent',
    phone: '011 223 344',
    email: '',
    accessLevel: 'Limited',
    lastActive: 'Yesterday',
  });

  // Money: a month of ordinary spending, a few subscriptions and the usual bills.
  const spend = [
    ['Lucky Supermarket', 46.8, 'Food', 0],
    ['Coffee', 3.5, 'Food', 0],
    ['Diapers and wipes', 24, 'Shopping', -1],
    ['Fuel', 30, 'Fuel', -2],
    ['Pharmacy', 12.4, 'Medical', -3],
    ['Aeon Mall', 58.2, 'Shopping', -4],
    ['Kids shoes', 22, 'Clothes', -5],
    ['Noodle shop', 9.5, 'Food', -6],
    ['Toy blocks', 18, 'Toys', -8],
    ['Paediatric check-up', 35, 'Medical', -9],
    ['Daycare (December)', 180, 'Childcare', -10],
    ['Market', 21.3, 'Food', -11],
    ['Grab rides', 7.8, 'Travel', -12],
    ['Fuel', 28, 'Fuel', -14],
    ['Lucky Supermarket', 52.1, 'Food', -15],
  ];
  for (const [i, [title, amount, category, n]] of spend.entries())
    await put(`/data/expenses/demo-x${i}`, { id: `demo-x${i}`, title, amount, category, date: day(n), isSubscription: false, currency: 'USD' });
  const subs = [
    ['Netflix', 9.99, 'Monthly', 9],
    ['Spotify Family', 7.99, 'Monthly', 18],
    ['iCloud 200 GB', 2.99, 'Monthly', 4],
    ['Internet (Ezecom)', 25, 'Monthly', 12],
  ];
  for (const [i, [title, amount, frequency, renew]] of subs.entries())
    await put(`/data/expenses/demo-s${i}`, {
      id: `demo-s${i}`,
      title,
      amount,
      category: 'Subscription',
      date: day(renew - 30),
      isSubscription: true,
      frequency,
      renewalDate: day(renew),
      status: 'Active',
      currency: 'USD',
    });
  await put('/data/expenses/demo-e1', {
    id: 'demo-e1',
    title: 'Electricity (EDC)',
    amount: 64.2,
    category: 'Electricity',
    date: day(-7),
    isSubscription: false,
    previousReading: 10230,
    currentReading: 10512,
    unitRate: 0.2275,
    currency: 'USD',
  });
  await put('/data/expenses/demo-w1', {
    id: 'demo-w1',
    title: 'Water (PPWSA)',
    amount: 11.6,
    category: 'Water',
    date: day(-8),
    isSubscription: false,
    previousReading: 812,
    currentReading: 836,
    currency: 'USD',
  });
  settings = { ...settings, monthlyBudget: 1200, monthlyIncome: 2600 };
  await setLanguage('en');

  // Health: the vaccines given so far (named by the schedule's codes in shared/constants.ts), visits, a past illness.
  const SCHEDULE = [
    [0, ['BCG', 'HepB_0']],
    [2, ['DPT_HepB_Hib_1', 'OPV_1', 'PCV_1', 'Rotavirus_1']],
    [4, ['DPT_HepB_Hib_2', 'OPV_2', 'PCV_2', 'Rotavirus_2']],
    [6, ['DPT_HepB_Hib_3', 'OPV_3', 'PCV_3', 'IPV']],
    [9, ['MR_1', 'JE']],
    [12, ['VitaminA_1']],
    [18, ['MR_2', 'DPT_Booster']],
  ];
  for (const [child, dob] of [
    [CHILD, '2023-05-14'],
    [BABY, BABY_DOB],
  ])
    for (const [months, codes] of SCHEDULE) {
      const given = addMonths(dob, months);
      if (given > today) continue;
      for (const code of codes)
        await put(`/data/health/demo-vac-${child}-${code}`, {
          id: `demo-vac-${child}-${code}`,
          title: code,
          type: 'Vaccine',
          date: given,
          status: 'Completed',
          memberId: child,
        });
    }
  const visits = [
    ['Paediatric check-up', day(-9), 'Completed', CHILD],
    ['Dental check', day(5), 'Scheduled', CHILD],
    ['Six-month check-up', day(11), 'Scheduled', BABY],
  ];
  for (const [i, [title, date, status, memberId]] of visits.entries())
    await put(`/data/health/demo-visit${i}`, { id: `demo-visit${i}`, title, type: 'Visit', date, status, doctorName: 'Dr. Sophea', memberId });
  await put('/data/health/demo-ill', {
    id: 'demo-ill',
    title: 'Flu A',
    type: 'Illness',
    date: day(-40),
    endDate: day(-34),
    status: 'Recovered',
    memberId: CHILD,
    notes: 'Fever for three days',
  });
  const growth = [
    [6, 67.5, 7.6, 43],
    [9, 71.2, 8.6, 44.5],
    [12, 75.0, 9.4, 45.6],
    [18, 81.3, 10.6, 46.8],
    [24, 86.8, 11.9, 47.7],
    [30, 91.0, 13.0, 48.3],
    [36, 95.4, 14.1, 48.9],
    [42, 99.2, 15.2, 49.3],
  ];
  const birth = new Date('2023-05-14T00:00:00Z');
  for (const [i, [m, h, w, hc]] of growth.entries()) {
    const d = new Date(birth);
    d.setUTCMonth(d.getUTCMonth() + m);
    if (iso(d) > today) continue;
    await put(`/data/growth/demo-g${i}`, { id: `demo-g${i}`, date: iso(d), ageMonths: m, heightCm: h, weightKg: w, headCircumferenceCm: hc, childId: CHILD });
  }
  for (const [i, [m, h, w, hc]] of [
    [0, 49.2, 3.2, 34],
    [1, 53.8, 4.2, 36.5],
    [2, 57.4, 5.1, 38.3],
    [4, 62.6, 6.4, 40.6],
  ].entries()) {
    const date = addMonths(BABY_DOB, m);
    if (date <= today)
      await put(`/data/growth/demo-bg${i}`, { id: `demo-bg${i}`, date, ageMonths: m, heightCm: h, weightKg: w, headCircumferenceCm: hc, childId: BABY });
  }
  const milestones = [
    ['Walks alone', 'Physical', 13, true],
    ['Says two-word phrases', 'Cognitive', 24, true],
    ['Plays with other children', 'Social', 30, true],
    ['Hops on one foot', 'Physical', 42, false],
    ['Counts to ten', 'Cognitive', 48, false],
  ];
  for (const [i, [title, category, ageMonth, completed]] of milestones.entries())
    await put(`/data/milestones/demo-m${i}`, {
      id: `demo-m${i}`,
      title,
      category,
      ageMonth,
      completed,
      childId: CHILD,
      dateCompleted: completed ? addMonths('2023-05-14', ageMonth) : null,
    });

  // Vitals and glucose for the grown-ups.
  const bp = [
    [128, 84, 72, 78.4],
    [124, 82, 70, 78.1],
    [131, 86, 75, 78.3],
    [122, 80, 68, 77.9],
    [126, 81, 71, 77.6],
    [119, 78, 66, 77.4],
    [121, 79, 69, 77.2],
  ];
  for (const [i, [systolic, diastolic, pulse, weightKg]] of bp.entries()) {
    const n = -2 * (bp.length - 1 - i);
    await put(`/records/vitalLog/demo-v${i}`, { id: `demo-v${i}`, memberId: DAD, at: at(n, 7, 15), day: day(n), systolic, diastolic, pulse, weightKg });
  }
  const glucose = [
    [-6, 'fasting', 104],
    [-6, 'afterLunch', 152],
    [-4, 'fasting', 98],
    [-4, 'afterDinner', 141],
    [-2, 'fasting', 110],
    [-1, 'fasting', 96],
    [-1, 'afterBreakfast', 138],
    [0, 'fasting', 101],
  ];
  const slotTime = { fasting: 6, afterBreakfast: 9, afterLunch: 14, afterDinner: 21 };
  for (const [i, [n, slot, mgdl]] of glucose.entries())
    await put(`/records/glucoseLog/demo-gl${i}`, { id: `demo-gl${i}`, memberId: MOM, at: at(n, slotTime[slot], 30), day: day(n), mgdl, slot });
  await put(`/records/medicalCard/medical-${DAD}`, {
    id: `medical-${DAD}`,
    memberId: DAD,
    heightCm: 172,
    sex: 'male',
    conditions: 'Mild high blood pressure',
    medications: 'Amlodipine 5 mg',
    emergencyName: 'Chanthy',
    emergencyPhone: '017 888 210',
  });

  // A medicine plan the child is on this week.
  await put('/records/medCourse/demo-course', {
    id: 'demo-course',
    memberId: CHILD,
    diagnosis: 'Ear infection',
    prescribedOn: day(-2),
    startOn: day(-2),
    prescriber: 'Dr. Sophea',
    drugs: [
      {
        id: 'amox',
        name: 'Amoxicillin',
        generic: 'Amoxicillin',
        strength: '250 mg / 5 mL syrup',
        dose: '5 mL',
        kind: 'scheduled',
        times: ['07:30', '13:30', '19:30'],
        everyHours: 8,
        days: 7,
        withFood: true,
      },
      {
        id: 'para',
        name: 'Paracetamol',
        generic: 'Paracetamol',
        strength: '120 mg / 5 mL syrup',
        dose: '6 mL',
        kind: 'asNeeded',
        times: [],
        minGapHours: 4,
        maxPerDay: 4,
        days: 5,
        useWhen: 'fever above 38 °C',
      },
    ],
    gaps: [],
  });

  // Plans: the calendar, a trip, chores, the shopping list, documents and goals.
  const events = [
    ['Swimming lesson', 0, '16:30', 'Olympic Stadium pool'],
    ['Grandma Sokha visits', 1, '10:00', 'Home'],
    ['Daycare Christmas party', 3, '15:00', 'Little Stars Daycare'],
    ['Pay school fees', 6, null, null],
    ['Family dinner', 9, '18:30', 'Malis Restaurant'],
    ['New Year at the beach', 15, null, 'Kep'],
  ];
  for (const [i, [title, n, time, place]] of events.entries())
    await put(`/records/familyEvent/demo-ev${i}`, { id: `demo-ev${i}`, title, date: day(n), time, place, remindDays: [1] });
  await put('/data/trips/demo-trip', {
    id: 'demo-trip',
    title: 'New Year in Kep',
    location: 'Kep',
    startDate: day(15),
    endDate: day(18),
    status: 'Upcoming',
    todos: [
      { id: 't1', task: 'Book the guesthouse', done: true },
      { id: 't2', task: 'Pack sunscreen and hats', done: false },
      { id: 't3', task: 'Car service before the drive', done: false },
    ],
  });
  await put('/data/trips/demo-trip2', {
    id: 'demo-trip2',
    title: 'Grandparents in Battambang',
    location: 'Battambang',
    startDate: day(45),
    endDate: day(47),
    status: 'Planning',
    todos: [
      { id: 't1', task: 'Ask Grandma which weekend suits', done: true },
      { id: 't2', task: 'Bus or car?', done: false },
    ],
  });
  await put('/data/trips/demo-trip3', {
    id: 'demo-trip3',
    title: 'Angkor Wat at sunrise',
    location: 'Siem Reap',
    startDate: day(-80),
    endDate: day(-77),
    status: 'Completed',
    todos: [{ id: 't1', task: 'Temple pass', done: true }],
  });
  await put('/data/trips/demo-idea', {
    id: 'demo-idea',
    title: 'Mondulkiri waterfalls',
    location: 'Mondulkiri',
    startDate: day(150),
    endDate: day(153),
    status: 'Idea',
    todos: [],
  });
  const chores = [
    ['Take out the rubbish', 'chore', { type: 'weekly', days: [1, 4] }, '19:00', [ME]],
    ['Water the plants', 'chore', { type: 'every', every: 2, unit: 'days' }, '07:00', [ME]],
    ['Clean the air-con filters', 'maintenance', { type: 'monthly', day: 20 }, '10:00', [ME]],
    ['Tidy the toys', 'chore', { type: 'every', every: 1, unit: 'days' }, '18:00', [ME]],
  ];
  for (const [i, [title, kind, recurrence, time, assignees]] of chores.entries())
    await put(`/chores/demo-ch${i}`, {
      id: `demo-ch${i}`,
      title,
      kind,
      recurrence,
      time,
      startDate: day(-14),
      assignees,
      rotate: false,
      remindBefore: 0,
      active: true,
    });
  const shopping = ['Milk', 'Eggs', 'Rice (25 kg)', 'Bananas', 'Dish soap', 'Toothpaste'];
  for (const [i, title] of shopping.entries())
    await put(`/records/shoppingItem/demo-sh${i}`, { id: `demo-sh${i}`, title, done: i >= 4, addedBy: 'Demo Parent', addedOn: day(-1), addedAt: at(-1, 9, i) });
  await put('/records/supply/demo-sup1', { id: 'demo-sup1', name: 'Drinking water (20 L)', everyDays: 7, lastBought: day(-5), remind: true });
  await put('/records/supply/demo-sup2', { id: 'demo-sup2', name: 'Cooking gas', everyDays: 45, lastBought: day(-40), remind: true });
  const docs = [
    ['Passport (Kosal)', 'identity', DAD, day(70)],
    ['Car insurance', 'car', null, day(25)],
    ['Birth certificate (Vichea)', 'identity', CHILD, null],
    ['House title', 'house', null, null],
  ];
  for (const [i, [title, category, memberId, expiry]] of docs.entries())
    await put(`/records/document/demo-doc${i}`, { id: `demo-doc${i}`, title, category, memberId, expiry });
  await put('/records/goal/demo-goal1', {
    id: 'demo-goal1',
    title: 'Teach Vichea to swim',
    category: 'family',
    childId: CHILD,
    targetDate: day(120),
    status: 'active',
    steps: [
      { id: 's1', title: 'Find a pool nearby', done: true },
      { id: 's2', title: 'Buy goggles and a float', done: true },
      { id: 's3', title: 'Ten lessons', done: false },
    ],
  });
  await put('/records/goal/demo-goal2', {
    id: 'demo-goal2',
    title: 'Repaint the living room',
    category: 'home',
    targetDate: day(60),
    status: 'active',
    progress: 30,
  });

  // Dates that come round every year.
  await put('/dates/demo-d1', { id: 'demo-d1', kind: 'wedding', title: 'Our wedding anniversary', date: '2019-12-28', yearly: true, remindDays: [7, 1] });

  // Savings and a loan.
  await put('/savings/demo-sv1', { id: 'demo-sv1', kind: 'emergency', title: 'Emergency fund', target: 6000, monthly: 250, remind: true });
  await put('/savings/demo-sv2', {
    id: 'demo-sv2',
    kind: 'education',
    title: "Vichea's school fund",
    childId: CHILD,
    target: 15000,
    monthly: 150,
    remind: true,
  });
  const deposits = [
    ['demo-sv1', -150, 1500],
    ['demo-sv1', -90, 250],
    ['demo-sv1', -60, 250],
    ['demo-sv1', -30, 250],
    ['demo-sv2', -120, 900],
    ['demo-sv2', -60, 150],
    ['demo-sv2', -30, 150],
  ];
  for (const [i, [goal, n, amount]] of deposits.entries()) await put(`/savings/${goal}/entries/demo-se${i}`, { date: day(n), amount });
  // A car loan, every instalment so far paid on time (the schedule worked out as in shared/loans.ts buildSchedule).
  const loan = { principal: 12000, annualRate: 9.5, termMonths: 48, startDate: addMonths(day(5), -13) };
  await put('/loans/demo-car', { id: 'demo-car', kind: 'car', name: 'Car loan', lender: 'ABA Bank', currency: 'USD', ...loan, fees: [], remindDays: [3] });
  const r = loan.annualRate / 1200;
  const cents = (n) => Math.round(n * 100) / 100;
  const regular = cents((loan.principal * r * (1 + r) ** loan.termMonths) / ((1 + r) ** loan.termMonths - 1));
  let balance = loan.principal;
  for (let n = 1; ; n++) {
    const dueDate = addMonths(loan.startDate, n - 1);
    if (dueDate > today) break;
    const interest = cents(balance * r);
    const principal = cents(regular - interest);
    balance = cents(balance - principal);
    await put(`/loans/demo-car/payments/demo-car-${n}`, {
      id: `demo-car-${n}`,
      loanId: 'demo-car',
      installmentNo: n,
      dueDate,
      paidOn: dueDate,
      principal,
      interest,
      fees: 0,
    });
  }

  // The Family Board: a few jobs done this week.
  const board = await api('GET', '/board');
  if ((board.state.activity ?? []).some((a) => String(a.id).startsWith('demo-'))) return;
  const jobs = (board.state.jobs ?? []).slice(0, 4);
  for (const [i, job] of jobs.entries()) await api('POST', '/board/actions', { type: 'logJob', id: `demo-bj${i}`, childId: CHILD, jobId: job.id });
  await api('POST', '/board/actions', { type: 'logMerit', id: 'demo-merit', childId: CHILD, text: 'Shared his toys with his cousin', points: 5 });
};

// ---------- the screens ----------
const SHOTS = [
  { name: 'home', path: '/' },
  { name: 'calendar', path: '/calendar' },
  { name: 'health', path: '/health' },
  { name: 'development', path: '/development' },
  { name: 'finance', path: '/finance' },
  { name: 'planning', path: '/planning' },
  { name: 'board', path: '/board' },
  { name: 'chores', path: '/chores' },
  { name: 'shopping', path: '/shopping' },
  { name: 'loans', path: '/loans' },
  { name: 'documents', path: '/documents' },
  { name: 'explore', path: '/explore' },
  { name: 'home-dark', path: '/', dark: true },
  { name: 'finance-dark', path: '/finance', dark: true },
  { name: 'home-khmer', path: '/', lang: 'km' },
  { name: 'health-khmer', path: '/health', lang: 'km' },
];

const settle = async (page) => {
  await page.waitForLoadState('networkidle').catch(() => {});
  // Skeletons gone, fonts loaded, animations finished.
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
};

/** The screenshot as WebP (an eighth the size of the PNG at the same sharpness), made by the browser itself: no image library needed. */
const asWebp = async (page, png) => {
  const dataUrl = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
    canvas.getContext('2d').drawImage(img, 0, 0);
    return canvas.toDataURL('image/webp', 0.9);
  }, png.toString('base64'));
  return Buffer.from(dataUrl.split(',')[1], 'base64');
};

const main = async () => {
  await seed();
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const only = process.argv.slice(2);
  try {
    for (const shot of SHOTS) {
      if (only.length && !only.includes(shot.name)) continue;
      const lang = shot.lang ?? 'en';
      // The language is a family setting kept on the server; the theme is kept on the phone.
      await setLanguage(lang);
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        locale: lang === 'km' ? 'km-KH' : 'en-US',
        timezoneId: 'Asia/Phnom_Penh',
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      });
      await context.addCookies(
        cookie.split('; ').map((c) => {
          const [name, ...v] = c.split('=');
          return { name, value: v.join('='), url: BASE };
        }),
      );
      await context.addInitScript(
        ([dark, lang, PASSKEY_DISMISSED]) => {
          localStorage.theme = dark ? 'dark' : 'light';
          localStorage.setItem('app_language', lang);
          // No "add a passkey" prompt over the screen.
          localStorage.setItem(PASSKEY_DISMISSED, '1');
          // The screens show the older child, who has the most to show.
          localStorage.setItem('ff_active_child', 'c3');
        },
        [!!shot.dark, lang, PASSKEY_DISMISSED],
      );
      const page = await context.newPage();
      await page.goto(BASE + shot.path);
      await settle(page);
      await writeFile(join(OUT, `${shot.name}.webp`), await asWebp(page, await page.screenshot()));
      console.log(`docs/screenshots/${shot.name}.webp`);
      await context.close();
    }
  } finally {
    await setLanguage('en').catch(() => {});
    await browser.close();
  }
};

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
