import { z } from 'zod';
import { type MedBottle, medBottleSchema } from './cabinet.js';
import { isRealDate } from './dates.js';
import { type FamilyEvent, familyEventSchema } from './events.js';
import { type GlucoseLog, type GlucoseMeter, glucoseLogSchema, glucoseMeterSchema } from './glucose.js';
import { type SymptomLog, symptomLogSchema } from './illness.js';
import { type LabResult, labResultSchema } from './labs.js';
import { type DoseLog, doseLogSchema, type MedCourse, medCourseSchema } from './medicine.js';
import { MONEYS, splitProblem } from './sharedCosts.js';
import { type ShoppingItem, type Supply, shoppingItemSchema, supplySchema } from './shopping.js';
import { type VitalLog, vitalLogSchema } from './vitals.js';

/**
 * The family's newer records (education, activities, documents) share one store: each collection has a schema and says whether
 * every record belongs to one child. Only parents can reach them (the role allow-list in api/_lib/access.ts closes every route
 * that is not listed to children and guests). The server validates with the same schemas, so a
 * record that passes here is what gets saved.
 */

const id = z.string().min(1).max(80);
const text = (max: number) => z.string().max(max);
const opt = (max: number) => z.string().max(max).nullish();
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();
const remindDays = z.array(z.number().int().min(0).max(60)).max(8);

/** A grade band: a percentage from which a letter (or word) applies, e.g. { label: 'A', min: 90 }. */
const band = z.object({ label: text(12).trim().min(1), min: z.number().min(0).max(100) });

export const schoolProfileSchema = z.object({
  id,
  childId: id,
  schoolName: text(120).trim().min(1),
  grade: opt(40),
  className: opt(40),
  academicYear: text(20).trim().min(1),
  /** The terms of the year, in order, e.g. ["Term 1", "Term 2"]. */
  terms: z.array(text(30).trim().min(1)).min(1).max(6),
  currentTerm: opt(30),
  studentId: opt(40),
  teacher: opt(80),
  teacherContact: opt(120),
  address: opt(200),
  contact: opt(120),
  enrolledOn: optDate,
  notes: opt(1000),
  /** How a percentage becomes a grade; empty means percentages only. */
  gradingScale: z.array(band).max(15),
});

export const subjectSchema = z.object({
  id,
  childId: id,
  name: text(60).trim().min(1),
  nameKm: opt(60),
  nameEn: opt(60),
  teacher: opt(80),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullish(),
  /** Target percentage the family hopes for. */
  target: z.number().min(0).max(100).nullish(),
  notes: opt(500),
  archived: z.boolean().optional(),
});

export const assessmentSchema = z
  .object({
    id,
    childId: id,
    subjectId: id,
    academicYear: text(20).trim().min(1),
    term: text(30).trim().min(1),
    title: text(120).trim().min(1),
    date,
    score: z.number().min(0).max(100_000),
    maxScore: z.number().positive().max(100_000),
    /** The grade written on the paper, if any (otherwise it comes from the scale). */
    grade: opt(12),
    teacherComment: opt(1000),
    parentNote: opt(1000),
  })
  .refine((a) => a.score <= a.maxScore, { message: 'The score cannot be higher than the maximum', path: ['score'] });

export const ASSIGNMENT_STATUSES = ['not_started', 'in_progress', 'submitted', 'completed', 'late'] as const;
const PRIORITIES = ['low', 'normal', 'high'] as const;

export const assignmentSchema = z.object({
  id,
  childId: id,
  subjectId: id.nullish(),
  title: text(160).trim().min(1),
  assignedDate: optDate,
  dueDate: date,
  status: z.enum(ASSIGNMENT_STATUSES),
  priority: z.enum(PRIORITIES),
  score: z.number().min(0).max(100_000).nullish(),
  maxScore: z.number().positive().max(100_000).nullish(),
  notes: opt(1000),
  completedDate: optDate,
  /** Files kept with the assignment (attachments). */
  fileIds: z.array(id).max(5).optional(),
});

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused', 'holiday'] as const;

export const attendanceSchema = z.object({
  id,
  childId: id,
  date,
  status: z.enum(ATTENDANCE_STATUSES),
  reason: opt(200),
  note: opt(500),
});

export const SCHOOL_EVENT_KINDS = ['exam', 'holiday', 'meeting', 'activity', 'deadline', 'event'] as const;

export const schoolEventSchema = z
  .object({
    id,
    childId: id,
    kind: z.enum(SCHOOL_EVENT_KINDS),
    title: text(160).trim().min(1),
    date,
    endDate: optDate,
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullish(),
    subjectId: id.nullish(),
    notes: opt(1000),
    remindDays,
  })
  .refine((e) => !e.endDate || e.endDate >= e.date, { message: 'The end is before the start', path: ['endDate'] });

export const ACTIVITY_KINDS = ['sport', 'cycling', 'swimming', 'music', 'drawing', 'reading', 'coding', 'language', 'family', 'other'] as const;

export const activitySchema = z.object({
  id,
  childId: id,
  kind: z.enum(ACTIVITY_KINDS),
  title: text(120).trim().min(1),
  date,
  durationMin: z.number().int().min(0).max(1440).nullish(),
  location: opt(120),
  notes: opt(1000),
  achievement: opt(200),
  /** Repeats on these weekdays (0 = Sunday) until the end date, for lessons and practice. */
  repeatWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  repeatUntil: optDate,
});

export const DOCUMENT_CATEGORIES = ['school', 'health', 'identity', 'house', 'car', 'finance', 'insurance', 'travel', 'family', 'other'] as const;

export const documentSchema = z
  .object({
    id,
    title: text(160).trim().min(1),
    category: z.enum(DOCUMENT_CATEGORIES),
    /** The family member it belongs to, if any. */
    memberId: id.nullish(),
    date: optDate,
    expiry: optDate,
    reminderDate: optDate,
    notes: opt(1000),
    fileIds: z.array(id).max(5).optional(),
  })
  .refine((d) => !d.reminderDate || !d.expiry || d.reminderDate <= d.expiry, { message: 'The reminder is after the expiry', path: ['reminderDate'] });

export const GOAL_CATEGORIES = ['family', 'education', 'health', 'travel', 'home', 'finance', 'other'] as const;
export const GOAL_STATUSES = ['active', 'paused', 'done'] as const;

const goalStep = z.object({ id, title: text(120).trim().min(1), done: z.boolean() });

/**
 * A family goal. Its progress comes from the first of these that applies: the steps ticked off, the savings goal it follows, the
 * loan it follows, or the percentage entered by hand.
 */
export const goalSchema = z.object({
  id,
  title: text(120).trim().min(1),
  category: z.enum(GOAL_CATEGORIES),
  /** The child it is about, if any. */
  childId: id.nullish(),
  targetDate: optDate,
  status: z.enum(GOAL_STATUSES),
  /** Progress entered by hand (0-100), used when nothing else is followed. */
  progress: z.number().min(0).max(100).nullish(),
  steps: z.array(goalStep).max(30).optional(),
  savingsGoalId: id.nullish(),
  loanId: id.nullish(),
  notes: opt(1000),
  completedOn: optDate,
});

/** One medical card per person: the id is made from the person's, so saving it again replaces it. */
export const medicalCardId = (memberId: string) => `medical-${memberId}`;

/** What is kept with a person's medical card beyond their profile (which holds blood type, allergies and the doctor). */
export const medicalCardSchema = z
  .object({
    id,
    memberId: id,
    conditions: opt(500),
    medications: opt(500),
    note: opt(500),
    /** For grown-ups (a child's height is on the growth chart): height for the BMI, and sex for the ranges that differ. */
    heightCm: z.number().min(50).max(250).nullish(),
    sex: z.enum(['male', 'female']).nullish(),
    /** Operations and hospital stays, with the year ("Gallbladder removed, 2019"). */
    surgeries: opt(500),
    /** Whom to call first in an emergency, beyond the family in the app. */
    emergencyName: opt(80),
    emergencyPhone: opt(40),
  })
  .refine((c) => c.id === medicalCardId(c.memberId), { message: 'A person has one medical card', path: ['id'] });

const person = text(40).trim().min(1);
const money = z.enum(MONEYS as [string, ...string[]]) as z.ZodType<'USD' | 'KHR'>;

/**
 * A cost several people share: who paid, who owes a part (equally or by amounts typed) and on what date. People are named, not linked
 * to a family profile, so an uncle or a neighbour can share a cost too. Who owes whom is worked out from these (shared/sharedCosts.ts).
 */
export const sharedCostSchema = z
  .object({
    id,
    title: text(120).trim().min(1),
    date,
    amount: z.number().positive().max(1_000_000_000),
    currency: money,
    paidBy: person,
    split: z.enum(['equal', 'amounts']),
    parts: z
      .array(z.object({ name: person, amount: z.number().min(0).max(1_000_000_000).nullish() }))
      .min(1)
      .max(12),
    note: opt(300),
  })
  .superRefine((c, ctx) => {
    const problem = splitProblem(c);
    if (problem) ctx.addIssue({ code: 'custom', message: SPLIT_MESSAGE[problem], path: [problem === 'amounts' ? 'parts' : 'amount'] });
  });

const SPLIT_MESSAGE = {
  precision: 'Use cents for dollars and whole riel',
  nobody: 'Choose who shares it',
  duplicate: 'A person is listed twice',
  amounts: 'The amounts must add up to the total',
} as const;

/** Someone paying someone back (part or all of what they owe). */
export const settlementSchema = z
  .object({
    id,
    date,
    from: person,
    to: person,
    amount: z.number().positive().max(1_000_000_000),
    currency: money,
    note: opt(300),
  })
  .refine((s) => s.from.trim().toLowerCase() !== s.to.trim().toLowerCase(), { message: 'Pick two different people', path: ['to'] })
  .refine((s) => (s.currency === 'USD' ? Math.abs(Math.round(s.amount * 100) - s.amount * 100) < 1e-6 : Number.isInteger(s.amount)), {
    message: 'Use cents for dollars and whole riel',
    path: ['amount'],
  });

export type SchoolProfile = z.infer<typeof schoolProfileSchema>;
export type Subject = z.infer<typeof subjectSchema>;
export type Assessment = z.infer<typeof assessmentSchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];
export type Attendance = z.infer<typeof attendanceSchema>;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export type SchoolEvent = z.infer<typeof schoolEventSchema>;
export type SchoolEventKind = (typeof SCHOOL_EVENT_KINDS)[number];
export type Activity = z.infer<typeof activitySchema>;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type FamilyDocument = z.infer<typeof documentSchema>;
export type Goal = z.infer<typeof goalSchema>;
export type MedicalCard = z.infer<typeof medicalCardSchema>;
export type SharedCost = z.infer<typeof sharedCostSchema>;
export type Settlement = z.infer<typeof settlementSchema>;
export type { DoseLog, FamilyEvent, MedCourse, ShoppingItem, Supply };
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

interface Collection {
  schema: z.ZodType<{ id: string }, unknown>;
  /** Every record names its child (childId), which must be a child in the family. Other kinds may name one (childId) but need not. */
  child: boolean;
  /** The field used to order records and to load a range of dates. */
  dateField?: string;
  /** Whether files can be kept with a record. */
  files?: boolean;
}

export type CollectionName =
  | 'schoolProfile'
  | 'subject'
  | 'assessment'
  | 'assignment'
  | 'attendance'
  | 'schoolEvent'
  | 'activity'
  | 'document'
  | 'goal'
  | 'medicalCard'
  | 'sharedCost'
  | 'settlement'
  | 'shoppingItem'
  | 'supply'
  | 'familyEvent'
  | 'medCourse'
  | 'doseLog'
  | 'symptomLog'
  | 'medBottle'
  | 'glucoseLog'
  | 'glucoseMeter'
  | 'vitalLog'
  | 'labResult';

export const COLLECTIONS: Record<CollectionName, Collection> = {
  schoolProfile: { schema: schoolProfileSchema, child: true },
  subject: { schema: subjectSchema, child: true },
  assessment: { schema: assessmentSchema, child: true, dateField: 'date' },
  assignment: { schema: assignmentSchema, child: true, dateField: 'dueDate', files: true },
  attendance: { schema: attendanceSchema, child: true, dateField: 'date' },
  schoolEvent: { schema: schoolEventSchema, child: true, dateField: 'date' },
  activity: { schema: activitySchema, child: true, dateField: 'date' },
  document: { schema: documentSchema, child: false, dateField: 'expiry', files: true },
  goal: { schema: goalSchema, child: false, dateField: 'targetDate' },
  medicalCard: { schema: medicalCardSchema, child: false },
  sharedCost: { schema: sharedCostSchema, child: false, dateField: 'date' },
  settlement: { schema: settlementSchema, child: false, dateField: 'date' },
  shoppingItem: { schema: shoppingItemSchema, child: false, dateField: 'addedOn' },
  supply: { schema: supplySchema, child: false, dateField: 'lastBought' },
  familyEvent: { schema: familyEventSchema, child: false, dateField: 'date' },
  medCourse: { schema: medCourseSchema, child: false, dateField: 'prescribedOn' },
  doseLog: { schema: doseLogSchema, child: false, dateField: 'day' },
  symptomLog: { schema: symptomLogSchema, child: false, dateField: 'day' },
  medBottle: { schema: medBottleSchema, child: false, dateField: 'expiresOn' },
  glucoseLog: { schema: glucoseLogSchema, child: false, dateField: 'day' },
  glucoseMeter: { schema: glucoseMeterSchema, child: false },
  vitalLog: { schema: vitalLogSchema, child: false, dateField: 'day' },
  labResult: { schema: labResultSchema, child: false, dateField: 'date' },
};
const COLLECTION_NAMES = Object.keys(COLLECTIONS) as CollectionName[];
export const isCollection = (v: string): v is CollectionName => (COLLECTION_NAMES as string[]).includes(v);

export interface RecordTypes {
  schoolProfile: SchoolProfile;
  subject: Subject;
  assessment: Assessment;
  assignment: Assignment;
  attendance: Attendance;
  schoolEvent: SchoolEvent;
  activity: Activity;
  document: FamilyDocument;
  goal: Goal;
  medicalCard: MedicalCard;
  sharedCost: SharedCost;
  settlement: Settlement;
  shoppingItem: ShoppingItem;
  supply: Supply;
  familyEvent: FamilyEvent;
  medCourse: MedCourse;
  doseLog: DoseLog;
  symptomLog: SymptomLog;
  medBottle: MedBottle;
  glucoseLog: GlucoseLog;
  glucoseMeter: GlucoseMeter;
  vitalLog: VitalLog;
  labResult: LabResult;
}

/** Records of several collections at once, as the API returns them. */
export type RecordsDoc = { [K in CollectionName]?: RecordTypes[K][] };
