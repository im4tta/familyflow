import type { Db } from './db.js';

/**
 * Idempotent migrations. Every statement is CREATE/ALTER ... IF NOT EXISTS, so it is safe to run
 * against the existing production database (no data is dropped or rewritten) as well as a fresh one.
 * Bump SCHEMA_VERSION when adding a statement; each server instance checks the version once.
 */
const SCHEMA_VERSION = 29;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS milestones (
     id TEXT PRIMARY KEY, title TEXT, category TEXT, agemonth NUMERIC, completed BOOLEAN, datecompleted TEXT,
     notes TEXT, photourl TEXT, linkedgrowthid TEXT)`,
  `CREATE TABLE IF NOT EXISTS growth_records (
     id TEXT PRIMARY KEY, date TEXT, agemonths NUMERIC, heightcm NUMERIC, weightkg NUMERIC, headcircumferencecm NUMERIC)`,
  `CREATE TABLE IF NOT EXISTS health_records (
     id TEXT PRIMARY KEY, type TEXT, title TEXT, date TEXT, enddate TEXT, time TEXT, notes TEXT, nextduedate TEXT,
     reminderdate TEXT, status TEXT, doctorname TEXT, memberid TEXT, medicinename TEXT, medicineusage TEXT,
     medicinephotourl TEXT, dosage TEXT, frequency TEXT, medications JSONB)`,
  `CREATE TABLE IF NOT EXISTS expenses (
     id TEXT PRIMARY KEY, title TEXT, amount NUMERIC, category TEXT, date TEXT, issubscription BOOLEAN, frequency TEXT,
     renewaldate TEXT, status TEXT, previous_reading NUMERIC, current_reading NUMERIC, unit_rate NUMERIC,
     price_per_liter NUMERIC, liters NUMERIC, location TEXT, currency TEXT DEFAULT 'USD')`,
  `CREATE TABLE IF NOT EXISTS trips (
     id TEXT PRIMARY KEY, title TEXT, location TEXT, startdate TEXT, starttime TEXT, enddate TEXT, endtime TEXT,
     status TEXT, todos JSONB)`,
  `CREATE TABLE IF NOT EXISTS caregivers (
     id TEXT PRIMARY KEY, name TEXT, role TEXT, phone TEXT, email TEXT, accesslevel TEXT, lastactive TEXT, photourl TEXT,
     dateofbirth TEXT, bloodtype TEXT, allergies TEXT, doctorname TEXT)`,
  `CREATE TABLE IF NOT EXISTS app_settings (
     user_id TEXT PRIMARY KEY, font TEXT, density TEXT, accentcolor TEXT, glassintensity TEXT, language TEXT,
     monthlybudget NUMERIC, cornerradius TEXT, appstyle TEXT, livebackground TEXT, loan_stage NUMERIC,
     loan_fees TEXT, loan_paid_payments TEXT)`,
  `CREATE TABLE IF NOT EXISTS user_profiles (user_id TEXT PRIMARY KEY, avatar TEXT, updated_at TIMESTAMPTZ DEFAULT now())`,

  // --- auth ---
  `CREATE TABLE IF NOT EXISTS users (
     username TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'User',
     password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS passkey_credentials (
     id TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
     public_key TEXT NOT NULL, counter BIGINT NOT NULL DEFAULT 0, transports TEXT, device_type TEXT,
     backed_up BOOLEAN NOT NULL DEFAULT FALSE, label TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     last_used_at TIMESTAMPTZ)`,
  `CREATE TABLE IF NOT EXISTS auth_challenges (
     id TEXT PRIMARY KEY, challenge TEXT NOT NULL, kind TEXT NOT NULL, username TEXT, expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, count INT NOT NULL DEFAULT 0, window_start TIMESTAMPTZ NOT NULL DEFAULT now())`,

  // --- notifications ---
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     endpoint TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
     p256dh TEXT NOT NULL, auth TEXT NOT NULL, user_agent TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS notifications (
     id BIGSERIAL PRIMARY KEY, dedupe_key TEXT UNIQUE, kind TEXT NOT NULL, params JSONB NOT NULL DEFAULT '{}'::jsonb,
     url TEXT NOT NULL DEFAULT '/', audience TEXT, actor TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS statements (
     id TEXT PRIMARY KEY, bank TEXT NOT NULL, account TEXT, period_start TEXT NOT NULL, period_end TEXT NOT NULL,
     opening_balance NUMERIC, closing_balance NUMERIC, money_in NUMERIC NOT NULL DEFAULT 0, money_out NUMERIC NOT NULL DEFAULT 0,
     currency TEXT NOT NULL DEFAULT 'USD', transactions INT NOT NULL DEFAULT 0, imported INT NOT NULL DEFAULT 0, file_name TEXT,
     imported_by TEXT, imported_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS notification_reads (
     username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE, notification_id BIGINT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
     PRIMARY KEY (username, notification_id))`,

  // --- Telegram bot (v7) ---
  `CREATE TABLE IF NOT EXISTS telegram_chats (
     chat_id BIGINT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE, title TEXT,
     linked_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS telegram_link_codes (
     code TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL)`,
  // v26: signing in on a browser from Telegram (api/_lib/telegramSignIn.ts): a request waits for a tap in the bot
  `CREATE TABLE IF NOT EXISTS telegram_sign_ins (
     id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, username TEXT REFERENCES users(username) ON DELETE CASCADE,
     approved_at TIMESTAMPTZ, expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS telegram_log (
     id BIGSERIAL PRIMARY KEY, chat_id BIGINT NOT NULL, update_id BIGINT UNIQUE, role TEXT NOT NULL, text TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v8: where a chat is in a guided entry (pick a category, then the amount, …)
  `CREATE TABLE IF NOT EXISTS telegram_state (
     chat_id BIGINT PRIMARY KEY, flow TEXT NOT NULL, step TEXT NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v11: the Family Board (children's jobs, points, rewards), one shared document for the family
  `CREATE TABLE IF NOT EXISTS family_board (
     id TEXT PRIMARY KEY, state JSONB NOT NULL, updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v12: insurance policies that pay into a child's future (Family Board → Plan), and the premiums paid on them
  `CREATE TABLE IF NOT EXISTS policies (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, provider TEXT, policy_number TEXT, child_id TEXT, premium NUMERIC NOT NULL,
     interval_months INT NOT NULL, first_due_date TEXT NOT NULL, last_due_date TEXT, payout_amount NUMERIC, payout_age INT,
     payout_date TEXT, remind BOOLEAN NOT NULL DEFAULT TRUE, notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS policy_payments (
     policy_id TEXT NOT NULL REFERENCES policies(id) ON DELETE CASCADE, due_date TEXT NOT NULL, paid_on TEXT, amount NUMERIC NOT NULL,
     paid_by TEXT, note TEXT, expense_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (policy_id, due_date))`,
  // v13: savings goals and what was put in, files kept with a policy, and the memory book
  `CREATE TABLE IF NOT EXISTS savings_goals (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, child_id TEXT, target NUMERIC, target_months INT, monthly NUMERIC,
     income NUMERIC, percent NUMERIC, payday_day INT, due_date TEXT, completed_on TEXT, remind BOOLEAN NOT NULL DEFAULT TRUE, note TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS savings_entries (
     id TEXT NOT NULL, goal_id TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE, date TEXT NOT NULL, amount NUMERIC NOT NULL,
     added_by TEXT, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (goal_id, id))`,
  `CREATE TABLE IF NOT EXISTS attachments (
     id TEXT PRIMARY KEY, owner_kind TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INT NOT NULL,
     data TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v16: things the bot asked a person to confirm with a button (deleting a record); see botPending.ts
  `CREATE TABLE IF NOT EXISTS telegram_pending (
     id TEXT PRIMARY KEY, chat_id BIGINT NOT NULL, action TEXT NOT NULL, data JSONB NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS memories (
     id TEXT PRIMARY KEY, child_id TEXT NOT NULL, date TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, added_by TEXT,
     photo_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v18: the wedding anniversary, other anniversaries and any date that comes round every year (members' birthdays come from their profile)
  `CREATE TABLE IF NOT EXISTS family_dates (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, yearly BOOLEAN NOT NULL DEFAULT TRUE,
     remind_days INT[] NOT NULL DEFAULT '{}', note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v19: the Italy trip plan, one document with a revision number so two people editing at once cannot silently overwrite each other
  `CREATE TABLE IF NOT EXISTS trip_plans (
     id TEXT PRIMARY KEY, doc JSONB NOT NULL, rev INT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`,
  // v20: the household's places (home address in Khmer and English, map pin, Wi-Fi), emergency contacts, and expiring share links
  `CREATE TABLE IF NOT EXISTS household_locations (
     id TEXT PRIMARY KEY, label TEXT NOT NULL, is_primary BOOLEAN NOT NULL DEFAULT FALSE,
     addr_km JSONB NOT NULL DEFAULT '{}'::jsonb, addr_en JSONB NOT NULL DEFAULT '{}'::jsonb,
     lat DOUBLE PRECISION, lng DOUBLE PRECISION, phone TEXT, contact_name TEXT, note_km TEXT, note_en TEXT,
     wifi_name TEXT, wifi_password TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS household_contacts (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, name_km TEXT, kind TEXT NOT NULL DEFAULT 'family', phone TEXT NOT NULL, note TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS household_shares (
     token TEXT PRIMARY KEY, location_id TEXT NOT NULL REFERENCES household_locations(id) ON DELETE CASCADE,
     include_phone BOOLEAN NOT NULL DEFAULT TRUE, expires_at TIMESTAMPTZ, created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  // v21: recurring household tasks (bin day, water delivery, a service) and each time one fell due, with who was asked and who did it
  `CREATE TABLE IF NOT EXISTS chores (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'chore', recurrence JSONB NOT NULL, time TEXT NOT NULL DEFAULT '07:00',
     start_date TEXT NOT NULL, end_date TEXT, assignees TEXT[] NOT NULL DEFAULT '{}', rotate BOOLEAN NOT NULL DEFAULT FALSE,
     remind_before INT NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE, note TEXT, last_done_on TEXT, created_by TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS chore_runs (
     id TEXT PRIMARY KEY, chore_id TEXT NOT NULL REFERENCES chores(id) ON DELETE CASCADE, due_date TEXT NOT NULL, assignee TEXT,
     status TEXT NOT NULL DEFAULT 'open', done_by TEXT, done_at TIMESTAMPTZ, snooze_until TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (chore_id, due_date))`,
  // v22: the newer family records (education, activities, documents): one row per record, validated by shared/records.ts
  `CREATE TABLE IF NOT EXISTS family_records (
     id TEXT PRIMARY KEY, collection TEXT NOT NULL, child_id TEXT, member_id TEXT, date TEXT, data JSONB NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`,
  // v23: loans and their payments (shared/loans.ts). Loans are not expenses and are never added into spending.
  `CREATE TABLE IF NOT EXISTS loans (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, lender TEXT, currency TEXT NOT NULL DEFAULT 'USD', principal NUMERIC NOT NULL,
     annual_rate NUMERIC, term_months INT, start_date TEXT NOT NULL, payment_amount NUMERIC, schedule JSONB, fees JSONB NOT NULL DEFAULT '[]'::jsonb,
     stage INT, remind_days INT[] NOT NULL DEFAULT '{3,0}', closed_on TEXT, notes TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`,
  `CREATE TABLE IF NOT EXISTS loan_payments (
     id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE, installment_no INT, due_date TEXT, paid_on TEXT,
     principal NUMERIC NOT NULL DEFAULT 0, interest NUMERIC NOT NULL DEFAULT 0, fees NUMERIC NOT NULL DEFAULT 0, note TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by TEXT)`,
];

// Columns that older deployments added over time; harmless no-ops when they already exist.
const COLUMNS = [
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS language TEXT`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS monthlybudget NUMERIC`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS cornerradius TEXT`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS appstyle TEXT`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS livebackground TEXT`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS loan_stage NUMERIC`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS loan_fees TEXT`,
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS loan_paid_payments TEXT`,
  `ALTER TABLE caregivers ADD COLUMN IF NOT EXISTS dateofbirth TEXT`,
  `ALTER TABLE caregivers ADD COLUMN IF NOT EXISTS bloodtype TEXT`,
  `ALTER TABLE caregivers ADD COLUMN IF NOT EXISTS allergies TEXT`,
  `ALTER TABLE caregivers ADD COLUMN IF NOT EXISTS doctorname TEXT`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS starttime TEXT`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS endtime TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS memberid TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS medicinename TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS medicineusage TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS medicinephotourl TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS time TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS enddate TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS dosage TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS frequency TEXT`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS medications JSONB`,
  `ALTER TABLE health_records ADD COLUMN IF NOT EXISTS reminderdate TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS status TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS previous_reading NUMERIC`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS current_reading NUMERIC`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS unit_rate NUMERIC`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS price_per_liter NUMERIC`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS liters NUMERIC`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS location TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'USD'`,
  `ALTER TABLE milestones ADD COLUMN IF NOT EXISTS linkedgrowthid TEXT`,
  `ALTER TABLE growth_records ADD COLUMN IF NOT EXISTS headcircumferencecm NUMERIC`,
  // v6: expenses imported from bank statements
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS ref TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS details TEXT`,
  // v8: the place a trip goes to, picked from a map search
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS address TEXT`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION`,
  `ALTER TABLE trips ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION`,
  // v9: each person's theme (playful, calm, mono)
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS theme TEXT`,
  // v8: which bot messages each chat wants (digest, alerts, budget, weekly, monthly); a missing key means on
  `ALTER TABLE telegram_chats ADD COLUMN IF NOT EXISTS prefs JSONB NOT NULL DEFAULT '{}'::jsonb`,
  // v11: riel payments keep the exact riel amount (amount stays the dollar value used for totals)
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS riel NUMERIC`,
  // v14: a water bill's lines (steps with their rates, sewage share, meter upkeep), kept as written on the bill
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS bill JSONB`,
  // v24: a subscription's free trial (the day it ends and the first charge is made), and the payment whose price rise has been looked at
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS trial_ends TEXT`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS price_seen TEXT`,
  // v11: docked bar or the earlier floating bar
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS navstyle TEXT`,
  `ALTER TABLE policies ADD COLUMN IF NOT EXISTS completed_on TEXT`,
  `ALTER TABLE policies ADD COLUMN IF NOT EXISTS call_notes TEXT`,
  `ALTER TABLE policies ADD COLUMN IF NOT EXISTS payer_username TEXT`,
  `ALTER TABLE policies ADD COLUMN IF NOT EXISTS backup_after_days INT`,
  // v15: ending every session of an account (lost phone, changed password) is one increment; tokens carry the version they were issued for
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INT NOT NULL DEFAULT 1`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ`,
  // v17: whether the bot's AI may see birthdays, blood types and allergies (household-wide, off unless an admin turns it on)
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS ai_share_personal BOOLEAN`,
  // v18: how many days before a member's birthday the family is reminded (household-wide; empty means the default 7, 1 and the day itself)
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS birthday_remind_days INT[]`,
  // v22: growth and milestones belong to a child (older rows are given to the only child, when there is exactly one)
  `ALTER TABLE growth_records ADD COLUMN IF NOT EXISTS child_id TEXT`,
  `ALTER TABLE milestones ADD COLUMN IF NOT EXISTS child_id TEXT`,
  // v22: household income per month, optional, for the finance overview
  `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS monthly_income NUMERIC`,
  // v29: an email login kept by Neon Auth, linked to the account by its owner (see neonAuth.ts)
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS neon_auth_sub TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS neon_auth_email TEXT`,
];

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_health_member ON health_records(memberid)`,
  `CREATE INDEX IF NOT EXISTS idx_health_date ON health_records(date)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category)`,
  `CREATE INDEX IF NOT EXISTS idx_milestones_completed ON milestones(completed)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(username)`,
  `CREATE INDEX IF NOT EXISTS idx_telegram_log_chat ON telegram_log(chat_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_attachments_owner ON attachments(owner_kind, owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_child ON memories(child_id, date DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_records_collection_child ON family_records(collection, child_id, date)`,
  // one payment per instalment of a loan (extra payments have no instalment number)
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_loan_payments_installment ON loan_payments(loan_id, installment_no) WHERE installment_no IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON loan_payments(loan_id)`,
  `CREATE INDEX IF NOT EXISTS idx_chore_runs_open ON chore_runs(status, due_date)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_neon_auth ON users(neon_auth_sub) WHERE neon_auth_sub IS NOT NULL`,
];

// Budget and loan tracking belong to the household, not to whoever happened to save them. Copy the most complete
// per-user values into one shared row the first time; existing rows are left untouched.
const FAMILY_SETTINGS = `INSERT INTO app_settings (user_id, monthlybudget, loan_stage, loan_fees, loan_paid_payments)
  SELECT '__family__', monthlybudget, loan_stage, loan_fees, loan_paid_payments FROM app_settings
  WHERE user_id <> '__family__'
  ORDER BY length(coalesce(loan_paid_payments, '')) DESC, length(coalesce(loan_fees, '')) DESC, coalesce(monthlybudget, 0) DESC LIMIT 1
  ON CONFLICT (user_id) DO NOTHING`;

// The previous seed stored generated third-party avatar URLs (api.dicebear.com) on the starter family members.
// They are placeholders, not uploads; clearing them lets the app show local initials instead of calling a third party.
const CLEAN_PLACEHOLDERS = `UPDATE caregivers SET photourl = '' WHERE photourl LIKE 'https://api.dicebear.com/%'`;

// v8: lavender is the new default look. Only on the upgrade to v8, so someone who picks rust again later keeps it.
const LAVENDER = `UPDATE app_settings SET accentcolor = 'lavender' WHERE accentcolor IS NULL OR accentcolor = 'rust'`;

// v10: Gas means cooking gas (LPG). Gasoline bought at petrol stations was filed under Gas by the statement import
// and by quick entries ("សាំង"), which mixed it into the refill tracking. It moves to the new Fuel category; refills
// typed in by hand (with their litres) stay Gas.
const FUEL = `UPDATE expenses SET category = 'Fuel'
  WHERE category = 'Gas' AND liters IS NULL
    AND (source = 'statement' OR ref IS NOT NULL OR title ~* '(សាំង|fuel|petrol|gasoline|diesel)')`;

// v11: riel payments keep the exact riel. Bank lines say it in their details ("ORIGINAL AMOUNT 85,000.00 KHR") and
// become riel payments that keep the dollars the bank charged; the rest were typed in riel and stored at 4,000 riel to
// the dollar, which is as close as it gets.
const BANK_RIEL = `UPDATE expenses SET currency = 'KHR',
    riel = replace(substring(details from 'ORIGINAL AMOUNT ([0-9,]+(?:\\.[0-9]+)?) KHR'), ',', '')::numeric
  WHERE riel IS NULL AND details ~ 'ORIGINAL AMOUNT [0-9,]+(\\.[0-9]+)? KHR'`;
const TYPED_RIEL = `UPDATE expenses SET riel = ROUND(amount * 4000) WHERE currency = 'KHR' AND riel IS NULL`;

// v22: growth and milestones saved before they had a child are given to the only child. With two or more children it would be a
// guess, so nothing is changed then (the app shows such rows under the first child until someone assigns them).
const ONLY_CHILD = `(SELECT CASE WHEN count(*) = 1 THEN min(id) END FROM caregivers WHERE role = 'Child')`;
const CHILD_LINKS = [
  `UPDATE growth_records SET child_id = ${ONLY_CHILD} WHERE child_id IS NULL`,
  `UPDATE milestones SET child_id = ${ONLY_CHILD} WHERE child_id IS NULL`,
];

// v25: Liquid Glass becomes the look. The old default style was "glass"; anyone still on it moves to "liquid" once (Settings can put it back).
const LIQUID_STYLE = `UPDATE app_settings SET appstyle = 'liquid' WHERE appstyle = 'glass'`;

const ready = new WeakMap<Db, Promise<void>>();

/** Runs migrations at most once per server instance, and only when the stored version is behind. */
export const ensureSchema = (db: Db): Promise<void> => {
  let pending = ready.get(db);
  if (!pending) {
    pending = (async () => {
      let stored = 0;
      try {
        const rows = await db.query<{ value: string }>(`SELECT value FROM schema_meta WHERE key = 'schema_version'`);
        stored = Number(rows[0]?.value) || 0;
        if (stored >= SCHEMA_VERSION) return;
      } catch {
        // schema_meta does not exist yet: first run
      }
      const once = [
        ...(stored < 8 ? [LAVENDER] : []),
        ...(stored < 10 ? [FUEL] : []),
        ...(stored < 11 ? [BANK_RIEL, TYPED_RIEL] : []),
        ...(stored < 22 ? CHILD_LINKS : []),
        ...(stored < 25 ? [LIQUID_STYLE] : []),
      ];
      await db.batch([...TABLES, ...COLUMNS, ...INDEXES, FAMILY_SETTINGS, CLEAN_PLACEHOLDERS, ...once].map((text) => ({ text })));
      await db.query(`INSERT INTO schema_meta (key, value) VALUES ('schema_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [
        String(SCHEMA_VERSION),
      ]);
    })().catch((e) => {
      ready.delete(db);
      throw e;
    });
    ready.set(db, pending);
  }
  return pending;
};
