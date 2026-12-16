import type { AppSettings, BankStatement, Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, StatementLink, Trip } from '../../shared/types.js';
import type { Db, Row } from './db.js';
import { HttpError } from './http.js';

/**
 * Column names are the lowercase names Postgres created for the original (unquoted) schema,
 * so the existing production data is read and written in place.
 *
 * Photos are stored as data URLs. Sending them inline made every list fetch multi-megabyte, so reads swap
 * them for a versioned /api/photo/... URL the browser caches forever; writes accept that URL back as
 * "unchanged" (see keepPhoto).
 */

const PHOTO_PREFIX = '/api/photo/';
const isPhotoRef = (v?: string | null) => !!v && v.startsWith(PHOTO_PREFIX);
const photoValue = (v?: string | null) => (isPhotoRef(v) ? '' : (v ?? ''));
const n = (v: unknown): number | undefined => (v === null || v === undefined ? undefined : Number(v));
const s = (v: unknown): string | undefined => (v === null || v === undefined || v === '' ? undefined : String(v));

const photoUrlSql = (table: string, col: string) =>
  `CASE WHEN ${col} LIKE 'data:%' THEN '${PHOTO_PREFIX}${table}/' || id || '?v=' || left(md5(${col}), 8) ELSE ${col} END`;

const MEDICATIONS_SQL = `(
  SELECT COALESCE(jsonb_agg(
    CASE WHEN m->>'photoUrl' LIKE 'data:%' AND m ? 'id'
      THEN jsonb_set(m, '{photoUrl}', to_jsonb('${PHOTO_PREFIX}med/' || h.id || '/' || (m->>'id') || '?v=' || left(md5(m->>'photoUrl'), 8)))
      ELSE m END), '[]'::jsonb)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(h.medications) = 'array' THEN h.medications ELSE '[]'::jsonb END) m
) AS medications`;

const SELECTS = {
  milestones: `SELECT id, title, category, agemonth, completed, datecompleted, notes, ${photoUrlSql('milestones', 'photourl')} AS photourl, linkedgrowthid, child_id FROM milestones ORDER BY agemonth ASC, title ASC`,
  growth: `SELECT id, date, agemonths, heightcm, weightkg, headcircumferencecm, child_id FROM growth_records ORDER BY agemonths ASC`,
  health: `SELECT h.id, h.type, h.title, h.date, h.enddate, h.time, h.notes, h.nextduedate, h.reminderdate, h.status, h.doctorname, h.memberid,
      h.medicinename, h.medicineusage, ${photoUrlSql('health', 'h.medicinephotourl')} AS medicinephotourl, h.dosage, h.frequency, ${MEDICATIONS_SQL}
    FROM health_records h ORDER BY h.date DESC`,
  expenses: `SELECT id, title, amount, category, date, issubscription, frequency, renewaldate, status, previous_reading, current_reading, unit_rate,
      price_per_liter, liters, location, currency, riel, source, ref, details, bill, trial_ends, price_seen FROM expenses ORDER BY date DESC`,
  statements: `SELECT * FROM statements ORDER BY period_end DESC, imported_at DESC`,
  trips: `SELECT * FROM trips ORDER BY startdate ASC`,
  caregivers: `SELECT id, name, role, phone, email, accesslevel, lastactive, ${photoUrlSql('caregivers', 'photourl')} AS photourl, dateofbirth, bloodtype, allergies, doctorname FROM caregivers ORDER BY name ASC`,
} as const;

const mappers = {
  milestones: (r: Row): Milestone => ({
    id: r.id,
    title: r.title,
    category: r.category,
    ageMonth: Number(r.agemonth),
    completed: !!r.completed,
    dateCompleted: s(r.datecompleted),
    notes: s(r.notes),
    photoUrl: s(r.photourl),
    linkedGrowthId: s(r.linkedgrowthid),
    childId: s(r.child_id),
  }),
  growth: (r: Row): GrowthRecord => ({
    id: r.id,
    date: String(r.date ?? ''),
    ageMonths: Number(r.agemonths),
    heightCm: Number(r.heightcm),
    weightKg: Number(r.weightkg),
    headCircumferenceCm: Number(r.headcircumferencecm ?? 0),
    childId: s(r.child_id),
  }),
  health: (r: Row): MedicalRecord => ({
    id: r.id,
    type: r.type,
    title: r.title,
    date: String(r.date ?? ''),
    endDate: s(r.enddate),
    time: s(r.time),
    notes: s(r.notes),
    nextDueDate: s(r.nextduedate),
    reminderDate: s(r.reminderdate),
    status: r.status,
    doctorName: s(r.doctorname),
    memberId: s(r.memberid),
    medicineName: s(r.medicinename),
    medicineUsage: s(r.medicineusage),
    medicinePhotoUrl: s(r.medicinephotourl),
    dosage: s(r.dosage),
    frequency: s(r.frequency),
    medications: Array.isArray(r.medications) ? r.medications : [],
  }),
  expenses: (r: Row): Expense => ({
    id: r.id,
    title: r.title,
    amount: Number(r.amount),
    category: r.category,
    date: String(r.date ?? ''),
    isSubscription: !!r.issubscription,
    frequency: s(r.frequency) as Expense['frequency'],
    renewalDate: s(r.renewaldate),
    trialEnds: s(r.trial_ends),
    priceSeen: s(r.price_seen),
    status: r.issubscription ? ((s(r.status) as Expense['status']) ?? 'Active') : (s(r.status) as Expense['status']),
    previousReading: n(r.previous_reading),
    currentReading: n(r.current_reading),
    unitRate: n(r.unit_rate),
    bill: r.bill && typeof r.bill === 'object' && Array.isArray(r.bill.tiers) ? r.bill : undefined,
    pricePerLiter: n(r.price_per_liter),
    liters: n(r.liters),
    location: s(r.location),
    currency: (r.currency as Expense['currency']) || 'USD',
    riel: n(r.riel),
    source: r.source === 'statement' || r.source === 'telegram' ? r.source : undefined,
    ref: s(r.ref),
    details: s(r.details),
  }),
  trips: (r: Row): Trip => ({
    id: r.id,
    title: r.title,
    location: r.location ?? '',
    startDate: String(r.startdate ?? ''),
    startTime: s(r.starttime),
    endDate: String(r.enddate ?? ''),
    endTime: s(r.endtime),
    status: r.status,
    todos: Array.isArray(r.todos) ? r.todos : [],
    address: s(r.address),
    lat: r.lat === null || r.lat === undefined ? undefined : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? undefined : Number(r.lng),
  }),
  caregivers: (r: Row): Caregiver => ({
    id: r.id,
    name: r.name,
    role: r.role,
    phone: r.phone ?? '',
    email: r.email ?? '',
    accessLevel: r.accesslevel,
    lastActive: r.lastactive ?? '',
    photoUrl: s(r.photourl),
    dateOfBirth: s(r.dateofbirth),
    bloodType: s(r.bloodtype),
    allergies: s(r.allergies),
    doctorName: s(r.doctorname),
  }),
};

const statementFromRow = (r: Row): BankStatement => ({
  id: r.id,
  bank: r.bank,
  account: s(r.account),
  periodStart: r.period_start,
  periodEnd: r.period_end,
  openingBalance: n(r.opening_balance),
  closingBalance: n(r.closing_balance),
  moneyIn: Number(r.money_in),
  moneyOut: Number(r.money_out),
  currency: r.currency === 'KHR' ? 'KHR' : 'USD',
  transactions: Number(r.transactions),
  imported: Number(r.imported),
  fileName: s(r.file_name),
  importedAt: r.imported_at ? new Date(r.imported_at).toISOString() : undefined,
  importedBy: s(r.imported_by),
});

interface FamilyData {
  milestones: Milestone[];
  growth: GrowthRecord[];
  health: MedicalRecord[];
  expenses: Expense[];
  trips: Trip[];
  caregivers: Caregiver[];
  statements: BankStatement[];
}

const unreadSql = `SELECT count(*)::int AS unread FROM notifications n
  WHERE n.created_at > now() - interval '30 days' AND (n.audience IS NULL OR n.audience = $1) AND n.actor IS DISTINCT FROM $1
    AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.username = $1)`;

/** Everything the app needs on launch, in a single database round trip. */
export const loadBootstrap = async (db: Db, username: string) => {
  const [milestones, growth, health, expenses, trips, caregivers, statements, accounts, settings, avatar, unread] = await db.batch([
    { text: SELECTS.milestones },
    { text: SELECTS.growth },
    { text: SELECTS.health },
    { text: SELECTS.expenses },
    { text: SELECTS.trips },
    { text: SELECTS.caregivers },
    { text: SELECTS.statements },
    { text: `SELECT username, name FROM users ORDER BY username` },
    { text: `SELECT * FROM app_settings WHERE user_id IN ($1, '${FAMILY}')`, params: [username] },
    { text: `SELECT CASE WHEN avatar LIKE 'data:%' THEN left(md5(avatar), 8) END AS v FROM user_profiles WHERE user_id = $1`, params: [username] },
    { text: unreadSql, params: [username] },
  ]);
  const data: FamilyData = {
    milestones: milestones.map(mappers.milestones),
    growth: growth.map(mappers.growth),
    health: health.map(mappers.health),
    expenses: expenses.map(mappers.expenses),
    trips: trips.map(mappers.trips),
    caregivers: caregivers.map(mappers.caregivers),
    statements: statements.map(statementFromRow),
  };
  return {
    data,
    // Everyone who signs in; used to recognise transfers between the family's own accounts in bank statements.
    accounts: accounts.map((a) => ({ username: String(a.username), name: String(a.name) })),
    settings: settings.length
      ? settingsFromRows(
          settings.find((r) => r.user_id === username),
          settings.find((r) => r.user_id === FAMILY),
        )
      : null,
    avatar: avatar[0]?.v ? `${PHOTO_PREFIX}avatar/${encodeURIComponent(username)}?v=${avatar[0].v}` : null,
    unread: Number(unread[0]?.unread ?? 0),
  };
};

/**
 * What a child or a guest gets on launch: none of the family's data (money, health, growth, the other children), only their own
 * look and language. The few things they can open load their own data from their own routes.
 */
export const loadLimitedBootstrap = async (db: Db, username: string) => {
  const [mine] = await db.query(`SELECT * FROM app_settings WHERE user_id = $1`, [username]);
  const data: FamilyData = { milestones: [], growth: [], health: [], expenses: [], trips: [], caregivers: [], statements: [] };
  return { data, accounts: [], settings: settingsFromRows(mine, {}), avatar: null, unread: 0 };
};

/** Household-wide values (budget, loan tracking) live on one shared row so every parent sees the same numbers. */
const FAMILY = '__family__';

const settingsFromRows = (mine?: Row, family?: Row): AppSettings => {
  const shared = family ?? mine ?? {};
  const me = mine ?? {};
  return {
    font: me.font ?? 'sans',
    density: me.density ?? 'comfortable',
    accentColor: me.accentcolor ?? 'lavender',
    glassIntensity: me.glassintensity ?? 'high',
    language: me.language ?? 'km',
    cornerRadius: me.cornerradius ?? 'large',
    appStyle: me.appstyle ?? 'liquid',
    theme: me.theme === 'calm' || me.theme === 'mono' ? me.theme : 'playful',
    navStyle: me.navstyle === 'floating' ? 'floating' : 'docked',
    liveBackground: me.livebackground ?? 'none',
    monthlyBudget: Number(shared.monthlybudget ?? 0),
    loanStage: shared.loan_stage === null || shared.loan_stage === undefined ? -1 : Number(shared.loan_stage),
    loanFees: shared.loan_fees ?? '',
    loanPaidPayments: shared.loan_paid_payments ?? '',
    aiSharePersonal: shared.ai_share_personal === true,
    monthlyIncome: shared.monthly_income === null || shared.monthly_income === undefined ? undefined : Number(shared.monthly_income),
  };
};

/** `canChangeHousehold`: only an admin may change what the AI is allowed to see; for anyone else that value is left as it is. */
export const saveSettings = async (db: Db, username: string, v: AppSettings, canChangeHousehold = false) => {
  await db.batch([
    {
      text: `INSERT INTO app_settings (user_id, font, density, accentcolor, glassintensity, language, cornerradius, appstyle, livebackground, theme, navstyle)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (user_id) DO UPDATE SET font=EXCLUDED.font, density=EXCLUDED.density, accentcolor=EXCLUDED.accentcolor, glassintensity=EXCLUDED.glassintensity,
               language=EXCLUDED.language, cornerradius=EXCLUDED.cornerradius, appstyle=EXCLUDED.appstyle, livebackground=EXCLUDED.livebackground,
               theme=EXCLUDED.theme, navstyle=EXCLUDED.navstyle`,
      params: [
        username,
        v.font,
        v.density,
        v.accentColor,
        v.glassIntensity,
        v.language,
        v.cornerRadius,
        v.appStyle,
        v.liveBackground,
        v.theme ?? 'playful',
        v.navStyle ?? 'docked',
      ],
    },
    {
      text: `INSERT INTO app_settings (user_id, monthlybudget, loan_stage, loan_fees, loan_paid_payments, ai_share_personal, monthly_income) VALUES ('${FAMILY}',$1,$2,$3,$4,$5,$6)
             ON CONFLICT (user_id) DO UPDATE SET monthlybudget=EXCLUDED.monthlybudget, loan_stage=EXCLUDED.loan_stage, loan_fees=EXCLUDED.loan_fees, loan_paid_payments=EXCLUDED.loan_paid_payments,
               ai_share_personal=COALESCE(EXCLUDED.ai_share_personal, app_settings.ai_share_personal),
               monthly_income=COALESCE(EXCLUDED.monthly_income, app_settings.monthly_income)`,
      params: [
        v.monthlyBudget,
        v.loanStage ?? -1,
        v.loanFees ?? '',
        v.loanPaidPayments ?? '',
        canChangeHousehold && typeof v.aiSharePersonal === 'boolean' ? v.aiSharePersonal : null,
        typeof v.monthlyIncome === 'number' ? v.monthlyIncome : null,
      ],
    },
  ]);
};

export const saveAvatar = (db: Db, username: string, dataUrl: string) =>
  db.query(
    `INSERT INTO user_profiles (user_id, avatar, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET avatar = EXCLUDED.avatar, updated_at = now()`,
    [username, dataUrl],
  );

/** The only child's id when the family has exactly one, so a record saved without saying whose it is (the bot, an older app) still belongs to someone. */
const ONLY_CHILD = `(SELECT CASE WHEN count(*) = 1 THEN min(id) END FROM caregivers WHERE role = 'Child')`;

/** Returns true when the row was newly created (used to decide whether the family gets a push). */
export const upsert = async (db: Db, resource: keyof typeof mappers, v: any): Promise<boolean> => {
  let rows: Row[];
  switch (resource) {
    case 'milestones': {
      const keep = isPhotoRef(v.photoUrl);
      rows = await db.query(
        `INSERT INTO milestones (id, title, category, agemonth, completed, datecompleted, notes, photourl, linkedgrowthid, child_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($11, ${ONLY_CHILD}))
         ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, category=EXCLUDED.category, agemonth=EXCLUDED.agemonth, completed=EXCLUDED.completed,
           datecompleted=EXCLUDED.datecompleted, notes=EXCLUDED.notes, linkedgrowthid=EXCLUDED.linkedgrowthid,
           photourl = CASE WHEN $10 THEN milestones.photourl ELSE EXCLUDED.photourl END,
           child_id = COALESCE($11, milestones.child_id, EXCLUDED.child_id)
         RETURNING (xmax = 0) AS inserted`,
        [
          v.id,
          v.title,
          v.category,
          v.ageMonth,
          v.completed,
          v.dateCompleted ?? null,
          v.notes ?? '',
          photoValue(v.photoUrl),
          v.linkedGrowthId ?? null,
          keep,
          v.childId ?? null,
        ],
      );
      break;
    }
    case 'growth':
      rows = await db.query(
        `INSERT INTO growth_records (id, date, agemonths, heightcm, weightkg, headcircumferencecm, child_id)
         VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, ${ONLY_CHILD}))
         ON CONFLICT (id) DO UPDATE SET date=EXCLUDED.date, agemonths=EXCLUDED.agemonths, heightcm=EXCLUDED.heightcm, weightkg=EXCLUDED.weightkg,
           headcircumferencecm=EXCLUDED.headcircumferencecm, child_id=COALESCE($7, growth_records.child_id, EXCLUDED.child_id)
         RETURNING (xmax = 0) AS inserted`,
        [v.id, v.date, v.ageMonths, v.heightCm, v.weightKg, v.headCircumferenceCm, v.childId ?? null],
      );
      break;
    case 'health': {
      const existing = await db.query(`SELECT medications, medicinephotourl FROM health_records WHERE id = $1`, [v.id]);
      const oldMeds: any[] = Array.isArray(existing[0]?.medications) ? existing[0].medications : [];
      const meds = (v.medications ?? []).map((m: any) => {
        if (!isPhotoRef(m.photoUrl)) return m;
        const old = oldMeds.find((o) => o.id === m.id);
        return { ...m, photoUrl: old?.photoUrl ?? '' };
      });
      const first = meds[0];
      const keepPhoto = isPhotoRef(v.medicinePhotoUrl);
      const photo = keepPhoto ? (existing[0]?.medicinephotourl ?? '') : (v.medicinePhotoUrl ?? first?.photoUrl ?? '');
      rows = await db.query(
        `INSERT INTO health_records (id, type, title, date, enddate, time, notes, nextduedate, reminderdate, status, doctorname, memberid,
           medicinename, medicineusage, medicinephotourl, dosage, frequency, medications)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
         ON CONFLICT (id) DO UPDATE SET type=EXCLUDED.type, title=EXCLUDED.title, date=EXCLUDED.date, enddate=EXCLUDED.enddate, time=EXCLUDED.time,
           notes=EXCLUDED.notes, nextduedate=EXCLUDED.nextduedate, reminderdate=EXCLUDED.reminderdate, status=EXCLUDED.status,
           doctorname=EXCLUDED.doctorname, memberid=EXCLUDED.memberid, medicinename=EXCLUDED.medicinename, medicineusage=EXCLUDED.medicineusage,
           medicinephotourl=EXCLUDED.medicinephotourl, dosage=EXCLUDED.dosage, frequency=EXCLUDED.frequency, medications=EXCLUDED.medications
         RETURNING (xmax = 0) AS inserted`,
        [
          v.id,
          v.type,
          v.title,
          v.date,
          v.endDate ?? null,
          v.time ?? '',
          v.notes ?? '',
          v.nextDueDate ?? null,
          v.reminderDate ?? null,
          v.status,
          v.doctorName ?? '',
          v.memberId ?? null,
          v.medicineName || first?.name || '',
          v.medicineUsage || first?.usage || '',
          photo,
          v.dosage || first?.dosage || '',
          v.frequency || first?.frequency || '',
          JSON.stringify(meds),
        ],
      );
      break;
    }
    case 'expenses':
      rows = await db.query(
        `INSERT INTO expenses (id, title, amount, category, date, issubscription, frequency, renewaldate, status, previous_reading, current_reading,
           unit_rate, price_per_liter, liters, location, currency, source, ref, details, riel, bill, trial_ends, price_seen)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22,$23)
         ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, amount=EXCLUDED.amount, category=EXCLUDED.category, date=EXCLUDED.date,
           issubscription=EXCLUDED.issubscription, frequency=EXCLUDED.frequency, renewaldate=EXCLUDED.renewaldate, status=EXCLUDED.status,
           previous_reading=EXCLUDED.previous_reading, current_reading=EXCLUDED.current_reading, unit_rate=EXCLUDED.unit_rate,
           price_per_liter=EXCLUDED.price_per_liter, liters=EXCLUDED.liters, location=EXCLUDED.location, currency=EXCLUDED.currency,
           source=EXCLUDED.source, ref=EXCLUDED.ref, details=EXCLUDED.details, riel=EXCLUDED.riel, bill=EXCLUDED.bill,
           trial_ends=EXCLUDED.trial_ends, price_seen=EXCLUDED.price_seen
         RETURNING (xmax = 0) AS inserted`,
        [
          v.id,
          v.title,
          v.amount,
          v.category,
          v.date,
          v.isSubscription,
          v.frequency ?? null,
          v.renewalDate ?? null,
          v.status ?? null,
          v.previousReading ?? null,
          v.currentReading ?? null,
          v.unitRate ?? null,
          v.pricePerLiter ?? null,
          v.liters ?? null,
          v.location ?? null,
          v.currency ?? 'USD',
          v.source ?? null,
          v.ref ?? null,
          v.details ?? null,
          v.currency === 'KHR' ? (v.riel ?? null) : null,
          v.category === 'Water' && v.bill ? JSON.stringify(v.bill) : null,
          // A trial belongs to a subscription; the price notice is looked at once and then stays that way.
          v.isSubscription ? v.trialEnds || null : null,
          v.isSubscription ? v.priceSeen || null : null,
        ],
      );
      break;
    case 'trips':
      rows = await db.query(
        `INSERT INTO trips (id, title, location, startdate, starttime, enddate, endtime, status, todos, address, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, location=EXCLUDED.location, startdate=EXCLUDED.startdate, starttime=EXCLUDED.starttime,
           enddate=EXCLUDED.enddate, endtime=EXCLUDED.endtime, status=EXCLUDED.status, todos=EXCLUDED.todos,
           address=EXCLUDED.address, lat=EXCLUDED.lat, lng=EXCLUDED.lng
         RETURNING (xmax = 0) AS inserted`,
        [
          v.id,
          v.title,
          v.location,
          v.startDate,
          v.startTime ?? '',
          v.endDate,
          v.endTime ?? '',
          v.status,
          JSON.stringify(v.todos ?? []),
          v.address ?? null,
          v.lat ?? null,
          v.lng ?? null,
        ],
      );
      break;
    case 'caregivers': {
      const keep = isPhotoRef(v.photoUrl);
      rows = await db.query(
        `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, photourl, dateofbirth, bloodtype, allergies, doctorname)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, role=EXCLUDED.role, phone=EXCLUDED.phone, email=EXCLUDED.email, accesslevel=EXCLUDED.accesslevel,
           dateofbirth=EXCLUDED.dateofbirth, bloodtype=EXCLUDED.bloodtype, allergies=EXCLUDED.allergies, doctorname=EXCLUDED.doctorname,
           photourl = CASE WHEN $13 THEN caregivers.photourl ELSE EXCLUDED.photourl END
         RETURNING (xmax = 0) AS inserted`,
        [
          v.id,
          v.name,
          v.role,
          v.phone ?? '',
          v.email ?? '',
          v.accessLevel,
          v.lastActive ?? '',
          photoValue(v.photoUrl),
          v.dateOfBirth ?? '',
          v.bloodType ?? '',
          v.allergies ?? '',
          v.doctorName ?? '',
          keep,
        ],
      );
      break;
    }
  }
  return !!rows[0]?.inserted;
};

const TABLE_OF: Record<keyof typeof mappers, string> = {
  milestones: 'milestones',
  growth: 'growth_records',
  health: 'health_records',
  expenses: 'expenses',
  trips: 'trips',
  caregivers: 'caregivers',
};

export const remove = async (db: Db, resource: keyof typeof mappers, id: string): Promise<boolean> => {
  const rows = await db.query(`DELETE FROM ${TABLE_OF[resource]} WHERE id = $1 RETURNING id`, [id]);
  return rows.length > 0;
};

/** Destructive: wipes family records (not accounts, passkeys or settings). Admin-only at the route. */
export const wipeFamilyData = (db: Db) => db.query(`TRUNCATE TABLE expenses, statements, health_records, milestones, trips, growth_records`);

/**
 * Saves an imported bank statement and its expenses in one transaction (one round trip however many lines it has).
 * Lines already imported (same id or bank reference) are left exactly as they are, so any category the family changed
 * stays.
 */
export const importStatement = async (
  db: Db,
  statement: Omit<BankStatement, 'importedAt' | 'importedBy'>,
  expenses: Expense[],
  username: string,
  links: StatementLink[] = [],
) => {
  const rows = await db.query<{ added: number }>(
    `WITH added AS (
       INSERT INTO expenses (id, title, amount, category, date, issubscription, currency, source, ref, details, riel)
       SELECT id, title, amount, category, date, FALSE, currency, 'statement', ref, details, riel
       FROM json_to_recordset($1::json) AS x(id TEXT, title TEXT, amount NUMERIC, category TEXT, date TEXT, currency TEXT, ref TEXT, details TEXT, riel NUMERIC)
       -- A reference already on another record (forwarded to the bot, or merged into a hand-entered one) is not added again.
       WHERE x.ref IS NULL OR NOT EXISTS (SELECT 1 FROM expenses e WHERE e.ref = x.ref)
       ON CONFLICT (id) DO NOTHING
       RETURNING id
     ), linked AS (
       -- Lines already entered by hand: that entry keeps everything it has and gains the bank's reference.
       UPDATE expenses e SET ref = x.ref, details = COALESCE(e.details, x.details),
         amount = CASE WHEN (e.category IN ('Electricity', 'Water') OR e.currency = 'KHR') AND x.amount IS NOT NULL THEN x.amount ELSE e.amount END,
         riel = CASE WHEN e.category IN ('Electricity', 'Water') AND e.currency = 'KHR' AND x.riel IS NOT NULL THEN x.riel ELSE e.riel END
       FROM json_to_recordset($15::json) AS x(id TEXT, ref TEXT, details TEXT, amount NUMERIC, riel NUMERIC)
       WHERE e.id = x.id AND e.ref IS NULL
       RETURNING e.id
     )
     INSERT INTO statements (id, bank, account, period_start, period_end, opening_balance, closing_balance, money_in, money_out, currency,
       transactions, imported, file_name, imported_by)
     VALUES ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, (SELECT count(*) FROM added), $13, $14)
     ON CONFLICT (id) DO UPDATE SET opening_balance = EXCLUDED.opening_balance, closing_balance = EXCLUDED.closing_balance,
       money_in = EXCLUDED.money_in, money_out = EXCLUDED.money_out, transactions = EXCLUDED.transactions,
       imported = statements.imported + EXCLUDED.imported, file_name = EXCLUDED.file_name, imported_by = EXCLUDED.imported_by, imported_at = now()
     RETURNING (SELECT count(*) FROM added)::int AS added`,
    [
      JSON.stringify(
        expenses.map((e) => ({
          id: e.id,
          title: e.title,
          amount: e.amount,
          category: e.category,
          date: e.date,
          currency: e.currency ?? 'USD',
          ref: e.ref ?? null,
          details: e.details ?? null,
          riel: e.currency === 'KHR' ? (e.riel ?? null) : null,
        })),
      ),
      statement.id,
      statement.bank,
      statement.account ?? null,
      statement.periodStart,
      statement.periodEnd,
      statement.openingBalance ?? null,
      statement.closingBalance ?? null,
      statement.moneyIn,
      statement.moneyOut,
      statement.currency,
      statement.transactions,
      statement.fileName ?? null,
      username,
      JSON.stringify(links.map((l) => ({ id: l.id, ref: l.ref, details: l.details ?? null, amount: l.amount ?? null, riel: l.riel ?? null }))),
    ],
  );
  return Number(rows[0]?.added ?? 0);
};

/**
 * One payment saved twice (by hand, and from the bank): the hand-entered record stays, with its title, category,
 * litres and so on, and takes the bank's reference so the next statement recognises it. The bank copy is deleted.
 */
export const mergeExpenses = async (db: Db, keep: string, remove: string): Promise<boolean> => {
  const rows = await db.query(
    `WITH gone AS (
       DELETE FROM expenses WHERE id = $2 AND id <> $1 AND EXISTS (SELECT 1 FROM expenses WHERE id = $1) RETURNING ref, details, amount, riel
     )
     -- A utility bill keeps its readings but takes the amount actually paid (the bank's), which can differ a little.
     -- A riel payment keeps the riel typed in and takes the dollars the bank actually charged for it.
     UPDATE expenses SET ref = COALESCE(expenses.ref, gone.ref), details = COALESCE(expenses.details, gone.details),
       amount = CASE WHEN expenses.category IN ('Electricity', 'Water') OR expenses.currency = 'KHR' THEN gone.amount ELSE expenses.amount END,
       riel = CASE WHEN expenses.category IN ('Electricity', 'Water') THEN COALESCE(gone.riel, expenses.riel) ELSE expenses.riel END
     FROM gone WHERE expenses.id = $1
     RETURNING expenses.id`,
    [keep, remove],
  );
  return rows.length > 0;
};

interface PhotoBlob {
  mime: string;
  bytes: Buffer;
}

const decodeDataUrl = (dataUrl: string | null | undefined): PhotoBlob | null => {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i.exec(dataUrl ?? '');
  return m ? { mime: m[1], bytes: Buffer.from(m[2], 'base64') } : null;
};

export const loadPhoto = async (db: Db, kind: string, id: string, sub?: string): Promise<PhotoBlob> => {
  let dataUrl: string | null | undefined;
  switch (kind) {
    case 'milestones':
      dataUrl = (await db.query(`SELECT photourl AS p FROM milestones WHERE id = $1`, [id]))[0]?.p;
      break;
    case 'caregivers':
      dataUrl = (await db.query(`SELECT photourl AS p FROM caregivers WHERE id = $1`, [id]))[0]?.p;
      break;
    case 'health':
      dataUrl = (await db.query(`SELECT medicinephotourl AS p FROM health_records WHERE id = $1`, [id]))[0]?.p;
      break;
    case 'avatar':
      dataUrl = (await db.query(`SELECT avatar AS p FROM user_profiles WHERE user_id = $1`, [id]))[0]?.p;
      break;
    case 'med': {
      const meds = (await db.query(`SELECT medications AS p FROM health_records WHERE id = $1`, [id]))[0]?.p;
      dataUrl = Array.isArray(meds) ? meds.find((m: any) => m.id === sub)?.photoUrl : null;
      break;
    }
    default:
      throw new HttpError(404, 'Unknown photo type');
  }
  const blob = decodeDataUrl(dataUrl);
  if (!blob) throw new HttpError(404, 'Photo not found');
  return blob;
};
