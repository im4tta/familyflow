import { z } from 'zod';
import { isRealDate } from './dates.js';
import { isFrequency } from './frequency.js';
import { INVITABLE_ROLES } from './permissions.js';
import { EXPENSE_CATEGORIES } from './types.js';

// In the browser, zod's just-in-time compiler is switched off: the page's Content-Security-Policy forbids eval, and zod would try it
// (and be reported) on every load. The server keeps it.
if (typeof document !== 'undefined') z.config({ jitless: true });

/**
 * Validation shared by the browser (forms) and the API (untrusted input).
 * Every write that reaches the database passes through one of these.
 */

const id = z.string().min(1).max(80);
const text = (max = 500) => z.string().max(max);
const optText = (max = 500) => z.string().max(max).nullish();
// A date is empty (not set) or a real calendar day written YYYY-MM-DD: "banana" or 2026-02-30 would sort wrongly and break calendars.
const isoDate = z
  .string()
  .max(32)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)');
// Photos are stored as compressed JPEG data URLs; an unchanged photo comes back as an /api/photo/... URL. Anything else (an SVG,
// a javascript: URL, arbitrary text) is refused: a photo is served from the app's own address, so it must be a real raster image.
const PHOTO_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const isAllowedPhoto = (v: string): boolean =>
  v === '' || (v.length <= 300 && v.startsWith('/api/photo/')) || PHOTO_DATA.test(v) || (v.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(v));
const photo = z.string().max(2_500_000).refine(isAllowedPhoto, 'A photo must be a JPEG, PNG or WebP image').nullish();
const num = z.number().finite();

const milestoneSchema = z.object({
  id,
  title: text(200).min(1),
  category: z.enum(['Physical', 'Cognitive', 'Social']),
  ageMonth: num.min(0).max(600),
  completed: z.boolean(),
  dateCompleted: isoDate.nullish(),
  notes: optText(4000),
  photoUrl: photo,
  linkedGrowthId: id.nullish(),
  childId: id.nullish(),
});

const growthSchema = z.object({
  id,
  date: isoDate.min(1),
  ageMonths: num.min(0).max(600),
  heightCm: num.min(0).max(300),
  weightKg: num.min(0).max(500),
  headCircumferenceCm: num.min(0).max(100),
  childId: id.nullish(),
});

const medicationSchema = z.object({
  id,
  name: text(200),
  dosage: text(200),
  frequency: text(200),
  usage: optText(1000),
  photoUrl: photo,
});

const healthSchema = z.object({
  id,
  type: z.enum(['Vaccine', 'Visit', 'Medication', 'Allergy', 'Illness', 'Grooming']),
  title: text(300).min(1),
  date: isoDate.min(1),
  endDate: isoDate.nullish(),
  time: optText(16),
  notes: optText(4000),
  nextDueDate: isoDate.nullish(),
  reminderDate: isoDate.nullish(),
  status: z.enum(['Scheduled', 'Completed', 'Overdue', 'Active', 'Recovered', 'Recovering']),
  doctorName: optText(200),
  memberId: id.nullish(),
  medicineName: optText(200),
  medicineUsage: optText(1000),
  medicinePhotoUrl: photo,
  dosage: optText(200),
  frequency: optText(200),
  medications: z.array(medicationSchema).max(50).nullish(),
});

const waterBillSchema = z.object({
  invoiceNo: optText(60),
  dueDate: isoDate.nullish(),
  periodStart: isoDate.nullish(),
  periodEnd: isoDate.nullish(),
  tiers: z.array(z.object({ m3: num.min(0).max(100_000), rate: num.min(0).max(1_000_000) })).max(8),
  sewagePct: num.min(0).max(100).nullish(),
  meterMonths: num.min(0).max(120).nullish(),
  meterRate: num.min(0).max(1_000_000).nullish(),
  carried: num.min(-100_000_000).max(100_000_000).nullish(),
  paid: z.boolean().nullish(),
  paidOn: isoDate.nullish(),
});

export const expenseSchema = z
  .object({
    id,
    title: text(200).min(1),
    amount: num.min(0),
    category: z.enum(EXPENSE_CATEGORIES),
    date: isoDate.min(1),
    isSubscription: z.boolean(),
    frequency: z.string().refine(isFrequency, 'Not a billing period').nullish(),
    renewalDate: isoDate.nullish(),
    trialEnds: isoDate.nullish(),
    priceSeen: optText(80),
    status: z.enum(['Active', 'Paused', 'Canceled']).nullish(),
    previousReading: num.nullish(),
    currentReading: num.nullish(),
    unitRate: num.nullish(),
    bill: waterBillSchema.nullish(),
    pricePerLiter: num.nullish(),
    liters: num.nullish(),
    location: optText(200),
    currency: z.enum(['USD', 'KHR']).nullish(),
    // The exact riel paid, for riel payments; amount is then the dollar value (the bank's, or 4,000 riel to the dollar).
    riel: num.min(0).nullish(),
    source: z.enum(['statement', 'telegram']).nullish(),
    ref: optText(80),
    details: optText(500),
  })
  .refine(
    (d) =>
      !((d.category === 'Electricity' || d.category === 'Water') && d.previousReading != null && d.currentReading != null) ||
      d.currentReading! >= d.previousReading!,
    { message: 'Current reading must be >= previous reading', path: ['currentReading'] },
  );

const tripSchema = z.object({
  id,
  title: text(200).min(1),
  location: text(300),
  startDate: isoDate.min(1),
  startTime: optText(16),
  endDate: isoDate,
  endTime: optText(16),
  status: z.enum(['Upcoming', 'Completed', 'Planning', 'Idea']),
  todos: z.array(z.object({ id, task: text(500), done: z.boolean(), time: optText(16) })).max(300),
  // The place picked from the map search (the location text stays the short name shown everywhere).
  address: optText(500),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
});

const caregiverSchema = z.object({
  id,
  name: text(120).min(1),
  role: z.enum(['Parent', 'Grandparent', 'Nanny', 'Babysitter', 'Child']),
  phone: text(40),
  email: text(200),
  accessLevel: z.enum(['Full', 'Limited', 'ViewOnly']),
  lastActive: text(60),
  photoUrl: photo,
  dateOfBirth: isoDate.nullish(),
  bloodType: optText(10),
  allergies: optText(500),
  doctorName: optText(200),
});

export const settingsSchema = z.object({
  font: z.enum(['sans', 'serif', 'mono', 'quicksand', 'inter', 'newsreader']),
  density: z.enum(['comfortable', 'compact']),
  accentColor: z.enum([
    'indigo',
    'rose',
    'blue',
    'emerald',
    'violet',
    'orange',
    'cyan',
    'fuchsia',
    'lime',
    'christmas',
    'rust',
    'gilt',
    'moss',
    'lavender',
    'periwinkle',
  ]),
  // The overall look: Playful (lavender, outlined), Calm (blue glass) or Mono (black and white).
  theme: z.enum(['playful', 'calm', 'mono']).default('playful'),
  navStyle: z.enum(['docked', 'floating']).default('docked'),
  glassIntensity: z.enum(['low', 'medium', 'high']),
  cornerRadius: z.enum(['small', 'medium', 'large', 'full']),
  appStyle: z.enum(['liquid', 'minimal', 'glass', 'neumorphic']),
  language: z.enum(['en', 'km']),
  monthlyBudget: num.min(0),
  monthlyIncome: num.min(0).max(100_000_000).optional(),
  liveBackground: z.enum(['none', 'floating-lines', 'pixel-snow', 'dot-grid', 'color-bends', 'prism']),
  loanStage: num.optional(),
  loanFees: text(4000).optional(),
  loanPaidPayments: text(20000).optional(),
  aiSharePersonal: z.boolean().optional(),
});

const statementSchema = z.object({
  id,
  bank: text(80).min(1),
  account: optText(80),
  periodStart: isoDate.min(1),
  periodEnd: isoDate.min(1),
  openingBalance: num.nullish(),
  closingBalance: num.nullish(),
  moneyIn: num.min(0),
  moneyOut: num.min(0),
  currency: z.enum(['USD', 'KHR']),
  transactions: z.number().int().min(0),
  imported: z.number().int().min(0),
  fileName: optText(200),
});

/** A bank line someone already entered by hand: the entry gets the bank's reference instead of a second copy. */
const statementLinkSchema = z.object({ id, ref: text(80).min(1), details: optText(500), amount: num.min(0).optional(), riel: num.min(0).optional() });

/** A whole statement in one request: its summary, the money-out lines the family chose to keep as expenses, and links. */
export const statementImportSchema = z.object({
  statement: statementSchema,
  expenses: z.array(expenseSchema).max(3000),
  links: z.array(statementLinkSchema).max(3000).default([]),
});

/** Two records of one payment: `keep` (typed by hand) takes the bank reference of `remove`, which is deleted. */
export const mergeExpensesSchema = z.object({ keep: id, remove: id });

export const loginSchema = z.object({ username: text(60).min(1), password: text(200).min(1) });

/** Changing your own password: the current one proves it is you; what the new one must satisfy is in passwordRules.ts. */
export const changePasswordSchema = z.object({ current: text(200).min(1), next: text(400).min(1) });

export const RESOURCE_SCHEMAS = {
  milestones: milestoneSchema,
  growth: growthSchema,
  health: healthSchema,
  expenses: expenseSchema,
  trips: tripSchema,
  caregivers: caregiverSchema,
} as const;

export type ResourceName = keyof typeof RESOURCE_SCHEMAS;
export const RESOURCE_NAMES = Object.keys(RESOURCE_SCHEMAS) as ResourceName[];

// ---------- Family Board ----------

const boardTitle = text(200);
const boardDescription = optText(1000);
const boardPoints = z.number().int().min(0).max(10_000);
const timestamp = z.string().max(40);

const BOARD_JOB_CATEGORIES = ['role', 'goal', 'merit'] as const;
export const BOARD_PHASES = ['all', 'early', 'junior', 'senior', 'teen'] as const;
export const BOARD_REWARD_CATEGORIES = ['privilege', 'experience', 'material'] as const;
export const BOARD_REWARD_ICONS = [
  'smartphone',
  'utensils',
  'users',
  'book',
  'tent',
  'gift',
  'icecream',
  'gamepad',
  'bike',
  'ticket',
  'music',
  'star',
] as const;

/** A job a child can do: a household duty (role), a learning milestone (goal) or a good deed (merit). */
const boardJobSchema = z.object({
  id,
  titleKh: boardTitle,
  titleEn: boardTitle,
  points: z.number().int().min(0).max(1000),
  category: z.enum(BOARD_JOB_CATEGORIES),
  phase: z.enum(BOARD_PHASES),
  /** Extra points when the child's daily streak reaches a multiple of streakDays. */
  streakBonus: z.number().int().min(0).max(1000).nullish(),
  streakDays: z.number().int().min(2).max(365).nullish(),
  descriptionKh: boardDescription,
  descriptionEn: boardDescription,
  custom: z.boolean().nullish(),
});

const boardRewardSchema = z.object({
  id,
  titleKh: boardTitle,
  titleEn: boardTitle,
  pointsRequired: z.number().int().min(1).max(10_000),
  category: z.enum(BOARD_REWARD_CATEGORIES),
  icon: z.enum(BOARD_REWARD_ICONS),
  /** The age phases it is offered to; none means every age. */
  phases: z.array(z.enum(BOARD_PHASES)).max(5).nullish(),
  descriptionKh: boardDescription,
  descriptionEn: boardDescription,
  custom: z.boolean().nullish(),
});

const boardRedemptionSchema = z.object({
  id,
  rewardId: id,
  childId: id,
  titleKh: boardTitle,
  titleEn: boardTitle,
  points: boardPoints,
  status: z.enum(['pending', 'approved', 'declined']),
  requestedAt: timestamp,
  requestedBy: optText(120),
  decidedAt: timestamp.nullish(),
  decidedBy: optText(120),
});

const boardEntrySchema = z.object({
  id,
  childId: id,
  kind: z.enum(['job', 'merit', 'bonus', 'adjust', 'redeem', 'declined']),
  titleKh: boardTitle,
  titleEn: boardTitle,
  /** The change to the child's balance (negative for deductions and rewards). */
  points: z.number().int().min(-10_000).max(10_000),
  at: timestamp,
  by: optText(120),
  jobId: id.nullish(),
  category: z.enum(BOARD_JOB_CATEGORIES).nullish(),
  /** A streak bonus points at the job entry that earned it, so undoing the job undoes the bonus too. */
  parentId: id.nullish(),
});

const boardGoalSchema = z.object({
  titleKh: boardTitle,
  titleEn: boardTitle,
  targetPoints: z.number().int().min(1).max(1_000_000),
  currentPoints: z.number().int().min(0).max(10_000_000),
});

const boardChildSchema = z.object({
  points: boardPoints,
  earned: z.number().int().min(0).max(10_000_000),
  maxStreak: z.number().int().min(0).max(10_000),
  /** Lifetime counts for badges (the activity log only keeps the latest 1000 entries, which is not 13 years). Missing means 0. */
  jobs: z.number().int().min(0).max(10_000_000).optional(),
  deeds: z.number().int().min(0).max(10_000_000).optional(),
  rewards: z.number().int().min(0).max(10_000_000).optional(),
});

/** A child saying "I did it" in kid mode: a parent approves it before the points are given. */
const boardClaimSchema = z.object({
  id,
  childId: id,
  jobId: id,
  at: timestamp,
  status: z.enum(['pending', 'approved', 'declined']),
  decidedBy: optText(120),
  decidedAt: timestamp.nullish(),
});

/** A weekly family meeting that was held; `week` is the Monday of that week (YYYY-MM-DD). */
const boardMeetingSchema = z.object({
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  at: timestamp,
  by: optText(120),
  note: optText(1000),
});

/** The whole board: one shared document for the family (children are keyed by their family-member id). */
export const boardStateSchema = z.object({
  version: z.literal(1),
  /** Which starter jobs and rewards this board has been given (see BOARD_LIBRARY_VERSION); missing means the first set. */
  library: z.number().int().min(1).max(1000).nullish(),
  goal: boardGoalSchema,
  children: z.record(id, boardChildSchema).refine((r) => Object.keys(r).length <= 30, 'Too many children'),
  jobs: z.array(boardJobSchema).max(200),
  rewards: z.array(boardRewardSchema).max(100),
  redemptions: z.array(boardRedemptionSchema).max(300),
  activity: z.array(boardEntrySchema).max(1000),
  claims: z.array(boardClaimSchema).max(200).optional(),
  meetings: z.array(boardMeetingSchema).max(120).optional(),
});

/** One change to the board. The server applies it to the latest document, so two parents can log at the same time. */
export const boardActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('logJob'), id, childId: id, jobId: id }),
  z.object({ type: z.literal('logMerit'), id, childId: id, text: text(200).trim().min(1), points: z.number().int().min(1).max(100) }),
  z.object({ type: z.literal('adjust'), id, childId: id, points: z.number().int().min(-1000).max(1000), reason: text(200).trim().min(1) }),
  z.object({ type: z.literal('revert'), entryId: id }),
  z.object({ type: z.literal('requestReward'), id, childId: id, rewardId: id }),
  z.object({ type: z.literal('decideReward'), redemptionId: id, approve: z.boolean() }),
  z.object({ type: z.literal('claimJob'), id, childId: id, jobId: id }),
  z.object({ type: z.literal('decideClaim'), claimId: id, approve: z.boolean() }),
  z.object({ type: z.literal('holdMeeting'), week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: text(1000) }),
  z.object({ type: z.literal('saveJob'), job: boardJobSchema }),
  z.object({ type: z.literal('deleteJob'), jobId: id }),
  z.object({ type: z.literal('saveReward'), reward: boardRewardSchema }),
  z.object({ type: z.literal('deleteReward'), rewardId: id }),
  z.object({
    type: z.literal('setGoal'),
    titleKh: boardTitle,
    titleEn: boardTitle,
    targetPoints: z.number().int().min(1).max(1_000_000),
    reset: z.boolean(),
  }),
]);

export type BoardState = z.infer<typeof boardStateSchema>;
export type BoardJob = z.infer<typeof boardJobSchema>;
export type BoardReward = z.infer<typeof boardRewardSchema>;
export type BoardRedemption = z.infer<typeof boardRedemptionSchema>;
export type BoardEntry = z.infer<typeof boardEntrySchema>;
export type BoardAction = z.infer<typeof boardActionSchema>;
export type BoardClaim = z.infer<typeof boardClaimSchema>;
export type BoardMeeting = z.infer<typeof boardMeetingSchema>;

// ---------- Insurance policies (Family Board, Plan) ----------

/** A policy that pays for a child's future, with a premium every few months. Amounts are US dollars. */
export const policySchema = z.object({
  id,
  title: text(120).min(1),
  provider: optText(120),
  policyNumber: optText(60),
  /** The child it is for (a family member with the Child role). */
  childId: id.nullish(),
  premium: num.min(0.01).max(1_000_000),
  intervalMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  /** A premium date the app counts from; every later date follows from it and the interval. */
  firstDueDate: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/),
  /** The last premium date, when the policy has a fixed premium term. */
  lastDueDate: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  payoutAmount: num.min(0).max(100_000_000).nullish(),
  payoutAge: z.number().int().min(1).max(100).nullish(),
  /** Overrides the date worked out from the child's birthday and the payout age. */
  payoutDate: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  remind: z.boolean(),
  notes: optText(1000),
  /** What to say or have ready when calling the insurer. */
  callNotes: optText(1000),
  /** The parent who normally pays (their username): reminders go to them first, and to everyone once it is late. */
  payerUsername: optText(80),
  /** Days overdue before everyone else is told too (when a payer is set). */
  backupAfterDays: z.number().int().min(1).max(60).nullish(),
  /** The day the policy was marked done (paid out, ended): reminders stop and it moves to Completed. */
  completedOn: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});

/** What is sent to record a premium as paid. */
export const policyPaymentInputSchema = z.object({
  /** The day the money was paid; missing when it is not known (older payments). */
  paidOn: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  amount: num.min(0).max(1_000_000),
  note: optText(200),
  /** Also add the payment to Finance spending. */
  alsoExpense: z.boolean(),
});

export interface PolicyPayment {
  /** The premium date this payment covers. */
  dueDate: string;
  paidOn: string | null;
  amount: number;
  paidBy: string | null;
  note: string | null;
  /** The Finance expense that was added with it, if any. */
  expenseId: string | null;
}

export type Policy = z.infer<typeof policySchema>;

/** A file kept with a policy (the policy card, the schedule PDF). */
export interface AttachmentMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
}
export type PolicyWithPayments = Policy & { payments: PolicyPayment[]; attachments: AttachmentMeta[] };
export type PolicyPaymentInput = z.infer<typeof policyPaymentInputSchema>;

/** A file for a policy: the card, the schedule. Images and PDFs only. */
export const attachmentInputSchema = z.object({
  name: text(120).min(1),
  dataUrl: z
    .string()
    .regex(/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/)
    .max(3_200_000),
});

// ---------- Savings (Family Board, Plan → Savings) ----------

export const SAVINGS_KINDS = ['pay_first', 'emergency', 'education', 'sinking', 'custom'] as const;
export type SavingsKind = (typeof SAVINGS_KINDS)[number];

/**
 * Money the family sets aside. Amounts are US dollars. A goal is "pay yourself first" (a share of income saved on
 * payday), an emergency fund (months of spending), a child's education, a sinking fund for a known expense, or custom.
 */
export const savingsGoalSchema = z.object({
  id,
  kind: z.enum(SAVINGS_KINDS),
  title: text(120).min(1),
  childId: id.nullish(),
  /** A fixed amount to reach. Emergency funds use targetMonths instead when they have it. */
  target: num.min(0).max(1_000_000_000).nullish(),
  targetMonths: z.number().int().min(1).max(60).nullish(),
  /** What is planned to go in every month. For pay-yourself-first it is income × percent. */
  monthly: num.min(0).max(100_000_000).nullish(),
  income: num.min(0).max(100_000_000).nullish(),
  percent: num.min(0).max(100).nullish(),
  /** The day of the month money comes in, and so the day to pay yourself. */
  paydayDay: z.number().int().min(1).max(28).nullish(),
  dueDate: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  completedOn: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  remind: z.boolean(),
  note: optText(500),
});

/** Money put in (positive) or taken out (negative). */
export const savingsEntryInputSchema = z.object({
  date: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: num.refine((n) => n !== 0 && Math.abs(n) <= 100_000_000, 'Enter an amount'),
  note: optText(200),
});

export interface SavingsEntry {
  id: string;
  date: string;
  amount: number;
  by: string | null;
  note: string | null;
}

export type SavingsGoal = z.infer<typeof savingsGoalSchema>;
export type SavingsGoalWithEntries = SavingsGoal & { entries: SavingsEntry[] };
export type SavingsEntryInput = z.infer<typeof savingsEntryInputSchema>;

// ---------- Memory book (Family Board, Progress) ----------

export const MEMORY_KINDS = ['moment', 'deed', 'milestone'] as const;

export const memoryInputSchema = z.object({
  id,
  childId: id,
  date: isoDate.regex(/^\d{4}-\d{2}-\d{2}$/),
  caption: text(500),
  kind: z.enum(MEMORY_KINDS),
  /** A new photo, as a compressed data URL. Missing keeps the photo the memory already has. */
  photo: z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,/)
    .max(1_500_000)
    .nullish(),
});

export interface Memory {
  id: string;
  childId: string;
  date: string;
  caption: string;
  kind: (typeof MEMORY_KINDS)[number];
  by: string | null;
  /** The photo, when there is one: /api/attachment/<photoId>. */
  photoId: string | null;
}
export type MemoryInput = z.infer<typeof memoryInputSchema>;

// ---------- family dates ----------

export const familyDateSchema = z.object({
  id,
  kind: z.enum(['birthday', 'wedding', 'anniversary', 'other']),
  title: text(120).trim().min(1),
  date: isoDate.min(1),
  yearly: z.boolean(),
  remindDays: z.array(z.number().int().min(0).max(60)).max(12),
  note: optText(1000),
});

export const dateSettingsSchema = z.object({ birthdayRemindDays: z.array(z.number().int().min(0).max(60)).max(12) });

// ---------- household: places, contacts and share links ----------

const addressSchema = z.object({
  houseNo: text(40),
  street: text(120),
  village: text(120),
  commune: text(120),
  district: text(120),
  province: text(120),
  landmark: text(300),
});

export const householdLocationSchema = z.object({
  id,
  label: text(80).trim().min(1),
  primary: z.boolean(),
  km: addressSchema,
  en: addressSchema,
  lat: z.number().finite().min(-90).max(90).nullish(),
  lng: z.number().finite().min(-180).max(180).nullish(),
  phone: optText(40),
  contactName: optText(80),
  noteKm: optText(500),
  noteEn: optText(500),
  wifiName: optText(80),
  wifiPassword: optText(120),
});

export const householdContactSchema = z.object({
  id,
  name: text(80).trim().min(1),
  nameKm: optText(80),
  kind: z.enum(['family', 'doctor', 'neighbour', 'school', 'other']),
  phone: text(40).trim().min(1),
  note: optText(300),
});

export const shareInputSchema = z.object({
  /** Hours the link works for; null keeps it until it is stopped. */
  ttlHours: z.union([z.literal(24), z.literal(168), z.null()]),
  includePhone: z.boolean(),
});

// ---------- people who can sign in ----------

const memberLanguage = z.enum(['km', 'en']);
export const memberInputSchema = z.object({ name: text(80).trim().min(1), role: z.enum(INVITABLE_ROLES), language: memberLanguage.optional() });
export const memberUpdateSchema = z.object({
  name: text(80).trim().min(1).optional(),
  role: z.enum(INVITABLE_ROLES).optional(),
  language: memberLanguage.optional(),
});

// ---------- chores ----------

const every = z.number().int().min(1).max(365);
const unit = z.enum(['days', 'weeks', 'months']);
const recurrenceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  z.object({ type: z.literal('weekly'), days: z.array(z.number().int().min(1).max(7)).min(1).max(7) }),
  z.object({ type: z.literal('monthly'), day: z.number().int().min(1).max(31) }),
  z.object({ type: z.literal('every'), every, unit }),
  z.object({ type: z.literal('afterDone'), every, unit }),
]);

export const choreSchema = z.object({
  id,
  title: text(120).trim().min(1),
  kind: z.enum(['chore', 'maintenance', 'supply', 'school', 'other']),
  recurrence: recurrenceSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM'),
  startDate: isoDate.min(1),
  endDate: isoDate.nullish(),
  assignees: z.array(text(60)).max(10),
  rotate: z.boolean(),
  remindBefore: z.number().int().min(0).max(30),
  active: z.boolean(),
  note: optText(500),
});

/** What can be done with one time a chore fell due. */
export const choreRunActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('done') }),
  z.object({ action: z.literal('skip') }),
  z.object({ action: z.literal('reopen') }),
  z.object({ action: z.literal('snooze'), minutes: z.number().int().min(5).max(1440).optional() }),
  z.object({ action: z.literal('reassign'), to: text(60).min(1) }),
]);

// ---------- trip plan ----------

const money = z.number().finite().min(0).max(1_000_000);
const pct = z.number().finite().min(0).max(1000);
const label = (max = 120) => z.string().max(max);

export const tripPlanSchema = z.object({
  id: z.literal('italy'),
  title: label(),
  childId: id.nullish(),
  scenarioAge: z.number().int().min(0).max(30),
  startMonth: z.number().int().min(1).max(12),
  cities: z
    .array(z.object({ id, name: label(80).trim().min(1), nights: z.number().int().min(0).max(60), nightlyEur: money }))
    .min(1)
    .max(12),
  travellers: z
    .array(
      z.object({
        id,
        name: label(80).trim().min(1),
        memberId: id.nullish(),
        dob: isoDate.nullish(),
        nationality: label(60),
        visaNeeded: z.boolean(),
      }),
    )
    .min(1)
    .max(12),
  assumptions: z.object({
    usdPerEur: z.number().finite().min(0.1).max(10),
    inflationPct: z.number().finite().min(0).max(30),
    contingencyPct: z.number().finite().min(0).max(100),
    flightAdultEur: money,
    flightChildPct: pct,
    foodAdultEur: money,
    foodChildEur: money,
    sightsAdultEur: money,
    sightsChildEur: money,
    localAdultEur: money,
    localChildEur: money,
    trainLegAdultEur: money,
    trainChildPct: pct,
    trainLegs: z.number().int().min(0).max(40),
    cityTaxAdultEur: money,
    insuranceAdultEur: money,
    insuranceChildEur: money,
    vfsFeeEur: money,
    passportAdultUsd: money,
    passportChildUsd: money,
    passportPhotosUsd: money,
    transfersEur: money,
    visaApplyDaysBefore: z.number().int().min(15).max(183),
  }),
  tasks: z
    .array(
      z.object({
        id,
        key: label(60).nullish(),
        title: label(200),
        offsetDays: z.number().int().min(0).max(1500),
        done: z.boolean(),
        owner: label(60).nullish(),
        note: label(1000).nullish(),
      }),
    )
    .max(80),
  docs: z
    .array(
      z.object({
        id,
        key: label(60).nullish(),
        kind: z.enum(['passport', 'visa', 'insurance', 'other']),
        label: label(120),
        travellerId: id.nullish(),
        status: z.enum(['todo', 'working', 'done']),
        expiry: isoDate.nullish(),
        note: label(1000).nullish(),
      }),
    )
    .max(80),
  extras: z.array(z.object({ id, label: label(120).trim().min(1), amountUsd: money })).max(40),
  savingsGoalId: id.nullish(),
  note: label(2000).nullish(),
});
