import type { Role } from './permissions.js';

export enum Category {
  Dashboard = 'Dashboard',
  Explore = 'Explore',
  Alerts = 'Alerts',
  Development = 'Development',
  Health = 'Health',
  Finance = 'Finance',
  Planning = 'Planning',
  Caregivers = 'Caregivers',
  Analytics = 'Analytics',
  Settings = 'Settings',
  Calendar = 'Calendar',
  Board = 'Board',
  Dates = 'Dates',
  Household = 'Household',
  Chores = 'Chores',
  TripPlan = 'TripPlan',
  Children = 'Children',
  Education = 'Education',
  Loans = 'Loans',
  Documents = 'Documents',
  Goals = 'Goals',
  MedicalCard = 'MedicalCard',
  SharedCosts = 'SharedCosts',
  Pocket = 'Pocket',
  Shopping = 'Shopping',
}

export type TranslateFn = (key: string) => string;

export interface AppSettings {
  font: 'sans' | 'serif' | 'mono' | 'quicksand' | 'inter' | 'newsreader';
  density: 'comfortable' | 'compact';
  accentColor:
    | 'indigo'
    | 'rose'
    | 'blue'
    | 'emerald'
    | 'violet'
    | 'orange'
    | 'cyan'
    | 'fuchsia'
    | 'lime'
    | 'christmas'
    | 'rust'
    | 'gilt'
    | 'moss'
    | 'lavender'
    | 'periwinkle';
  theme?: 'playful' | 'calm' | 'mono';
  /** The bottom bar: docked to the edge with a raised Home (default), or the earlier floating pill of icons. */
  navStyle?: 'docked' | 'floating';
  glassIntensity: 'low' | 'medium' | 'high';
  cornerRadius: 'small' | 'medium' | 'large' | 'full';
  appStyle: 'liquid' | 'minimal' | 'glass' | 'neumorphic';
  language: 'en' | 'km';
  monthlyBudget: number;
  /** Household income per month in US dollars, when the family has entered it (finance overview). */
  monthlyIncome?: number;
  liveBackground: 'none' | 'floating-lines' | 'pixel-snow' | 'dot-grid' | 'color-bends' | 'prism';
  loanStage?: number;
  loanFees?: string;
  loanPaidPayments?: string;
  /** Household-wide: whether the Telegram bot's AI may see birthdays, blood types and allergies. Off unless an admin turns it on. */
  aiSharePersonal?: boolean;
}

export interface User {
  username: string;
  role: Role;
  name: string;
  avatar?: string;
}

export interface Milestone {
  id: string;
  title: string;
  category: 'Physical' | 'Cognitive' | 'Social';
  ageMonth: number;
  completed: boolean;
  dateCompleted?: string;
  notes?: string;
  photoUrl?: string;
  linkedGrowthId?: string;
  /** The child this milestone belongs to (older records: the only child). */
  childId?: string;
}

export interface GrowthRecord {
  id: string;
  date: string;
  ageMonths: number;
  heightCm: number;
  weightKg: number;
  headCircumferenceCm: number;
  /** The child measured (older records: the only child). */
  childId?: string;
}

export interface MedicationItem {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  usage?: string;
  photoUrl?: string;
}

export interface MedicalRecord {
  id: string;
  type: 'Vaccine' | 'Visit' | 'Medication' | 'Allergy' | 'Illness' | 'Grooming';
  title: string;
  date: string;
  endDate?: string;
  time?: string;
  notes?: string;
  nextDueDate?: string;
  reminderDate?: string;
  status: 'Scheduled' | 'Completed' | 'Overdue' | 'Active' | 'Recovered' | 'Recovering';
  doctorName?: string;
  memberId?: string;
  medicineName?: string;
  medicineUsage?: string;
  medicinePhotoUrl?: string;
  dosage?: string;
  frequency?: string;
  medications?: MedicationItem[];
}

export const EXPENSE_CATEGORIES = [
  'Food',
  'Shopping',
  'Clothes',
  'Toys',
  'Childcare',
  'Medical',
  'Travel',
  'Gas',
  'Fuel',
  'Bills',
  'Subscription',
  'Electricity',
  'Water',
  'Transfer',
  'Cash',
  'Other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** What a Phnom Penh water bill says, line by line (see shared/water.ts); the amount paid is the expense's own amount. */
export interface WaterBill {
  /** The bill's number, as printed. */
  invoiceNo?: string;
  dueDate?: string;
  /** The days the bill covers. */
  periodStart?: string;
  periodEnd?: string;
  /** The usage in steps, each with its own rate (riel per m³). */
  tiers: { m3: number; rate: number }[];
  /** Sewage share, a percentage of the water. */
  sewagePct?: number;
  /** Months of meter upkeep and what each costs (riel). */
  meterMonths?: number;
  meterRate?: number;
  /** Riel carried over from before (negative when paid in advance). */
  carried?: number;
  /**
   * Whether the bill has been paid. Only `false` matters: an unpaid bill is reminded about before its pay-by date and
   * after it, until it is marked paid. Unknown (not set) means no reminders: most bills are typed in after paying them.
   */
  paid?: boolean;
  /** The day it was marked paid. */
  paidOn?: string;
}

export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  isSubscription: boolean;
  /** How often a subscription bills: 'Weekly', 'Monthly', 'Yearly' or `Every:<n>:<day|week|month|year>` (see shared/frequency.ts). */
  frequency?: string;
  renewalDate?: string;
  /** A free trial: the day it ends and the first payment is made (the payments then repeat from that day). Subscriptions only. */
  trialEnds?: string;
  /** The payment whose higher price was looked at (and left as it is), so the price notice does not come back for it. */
  priceSeen?: string;
  status?: 'Active' | 'Paused' | 'Canceled';
  previousReading?: number;
  currentReading?: number;
  unitRate?: number;
  /** The line-by-line water bill; older water bills only have the readings and one rate. */
  bill?: WaterBill;
  pricePerLiter?: number;
  liters?: number;
  location?: string;
  currency?: 'USD' | 'KHR';
  /**
   * The exact riel paid, for riel payments (currency KHR). It is what is shown and edited; `amount` is then only the
   * dollar value used for totals: what the bank charged, or 4,000 riel to the dollar for payments typed in.
   */
  riel?: number;
  /** Set when the expense came from an imported bank statement, or was added by chatting with the Telegram bot. */
  source?: 'statement' | 'telegram';
  /** The bank's own reference for the transaction; re-importing the same statement never adds it twice. */
  ref?: string;
  /** The bank's original description of the transaction. */
  details?: string;
}

/** A bank line that matches an expense someone entered by hand: that expense gets the bank's reference. */
export interface StatementLink {
  id: string;
  ref: string;
  details?: string;
  /** What the bank says was paid (US dollars); a riel payment and a utility bill take it. */
  amount?: number;
  /** What the bank says was paid in riel, when the payment was in riel; a utility bill takes it. */
  riel?: number;
}

export interface Trip {
  id: string;
  title: string;
  location: string;
  startDate: string;
  startTime?: string;
  endDate: string;
  endTime?: string;
  status: 'Upcoming' | 'Completed' | 'Planning' | 'Idea';
  todos: { id: string; task: string; done: boolean; time?: string }[];
  /** Full address of the place picked on the map, and where it is. */
  address?: string;
  lat?: number;
  lng?: number;
}

export interface Caregiver {
  id: string;
  name: string;
  role: 'Parent' | 'Grandparent' | 'Nanny' | 'Babysitter' | 'Child';
  phone: string;
  email: string;
  accessLevel: 'Full' | 'Limited' | 'ViewOnly';
  lastActive: string;
  photoUrl?: string;
  dateOfBirth?: string;
  bloodType?: string;
  allergies?: string;
  doctorName?: string;
}

export interface KhmerDate {
  dayOfWeek: string;
  lunarDay: string;
  monthName: string;
  zodiacYear: string;
  stem: string;
  buddhistEra: string;
  fullDate?: string;
  gregorianDateKh?: string;
  compactDate?: string;
}

/** One imported bank statement: the period it covers and its totals (the money-out lines become expenses). */
export interface BankStatement {
  id: string;
  bank: string;
  account?: string;
  periodStart: string;
  periodEnd: string;
  openingBalance?: number;
  closingBalance?: number;
  moneyIn: number;
  moneyOut: number;
  currency: 'USD' | 'KHR';
  transactions: number;
  imported: number;
  fileName?: string;
  importedAt?: string;
  importedBy?: string;
}

/** What a quick test of the AI behind the Telegram bot and the photo reader found (Settings → Telegram). */
export interface AiCheck {
  ok: boolean;
  provider: 'claude' | 'gemini' | 'neon' | null;
  /** The model that answered. */
  model?: string;
  ms?: number;
  /** Why it did not work: nothing set up, busy, the model retired, refused, or something else (see `detail`). */
  problem?: 'no_ai' | 'busy' | 'unavailable' | 'refused' | 'error';
  detail?: string;
}
