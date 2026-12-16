/**
 * Every table that holds the family's own data, in the order it can be copied (a table that points at another comes after it), with
 * how many rows to move at a time. Rows that carry photos or files go a few at a time to keep each request small.
 *
 * Two things read this list: moving the data to a new database (migrate.ts) and the backup (backup.ts). A new table must be added
 * here, or named in NOT_COPIED with the reason; a test fails until one or the other is done, so nothing is silently left behind.
 */
export interface DataTable {
  name: string;
  order: string;
  chunk: number;
}

export const DATA_TABLES: DataTable[] = [
  // Rows that carry base64 photos are copied a few at a time to keep each request small.
  { name: 'caregivers', order: 'id', chunk: 5 },
  { name: 'milestones', order: 'id', chunk: 5 },
  { name: 'health_records', order: 'id', chunk: 5 },
  { name: 'user_profiles', order: 'user_id', chunk: 3 },
  { name: 'growth_records', order: 'id', chunk: 200 },
  { name: 'expenses', order: 'id', chunk: 200 },
  { name: 'statements', order: 'id', chunk: 200 },
  { name: 'trips', order: 'id', chunk: 100 },
  { name: 'app_settings', order: 'user_id', chunk: 100 },
  { name: 'passkey_credentials', order: 'id', chunk: 100 },
  { name: 'push_subscriptions', order: 'endpoint', chunk: 100 },
  { name: 'telegram_chats', order: 'chat_id', chunk: 100 },
  { name: 'notifications', order: 'id', chunk: 200 },
  { name: 'notification_reads', order: 'username, notification_id', chunk: 500 },
  // The Family Board board (one document) and the insurance policies with the premiums paid on them.
  { name: 'family_board', order: 'id', chunk: 1 },
  { name: 'policies', order: 'id', chunk: 100 },
  { name: 'policy_payments', order: 'policy_id, due_date', chunk: 500 },
  { name: 'savings_goals', order: 'id', chunk: 100 },
  { name: 'savings_entries', order: 'goal_id, id', chunk: 500 },
  // Files and photos are copied a few at a time to keep each request small.
  { name: 'attachments', order: 'id', chunk: 3 },
  { name: 'memories', order: 'id', chunk: 100 },
  // Where the family lives, who to call, and the links they shared (the links copy last, as they point at a place).
  { name: 'household_locations', order: 'id', chunk: 100 },
  { name: 'household_contacts', order: 'id', chunk: 100 },
  { name: 'household_shares', order: 'token', chunk: 100 },
  // Recurring tasks, then each time one fell due.
  { name: 'chores', order: 'id', chunk: 100 },
  { name: 'chore_runs', order: 'id', chunk: 500 },
  // Added after the first version of this list: dates that come round every year, the Italy trip plan, and the family centre
  // (documents, goals, school records and activities live in family_records; a loan's payments copy after the loan they belong to).
  { name: 'family_dates', order: 'id', chunk: 100 },
  { name: 'trip_plans', order: 'id', chunk: 20 },
  { name: 'family_records', order: 'id', chunk: 20 },
  { name: 'loans', order: 'id', chunk: 100 },
  { name: 'loan_payments', order: 'id', chunk: 500 },
];

/** Tables that are deliberately not copied or backed up, and why. */
export const NOT_COPIED: Record<string, string> = {
  users: 'accounts are made from FAMILY_USERS and the people screen; the copy brings them across separately, the backup lists them without passwords',
  schema_meta: 'version bookkeeping, rebuilt by the app',
  auth_challenges: 'short-lived sign-in challenges',
  login_attempts: 'sign-in rate-limit counters',
  telegram_link_codes: 'one-time invitation codes that expire',
  telegram_sign_ins: 'browser sign-ins waiting for a tap in Telegram (5 minutes)',
  telegram_log: 'chat history used to ignore repeated deliveries; it refills as people talk',
  telegram_state: 'a guided entry in progress',
  telegram_pending: 'a question waiting for a button tap',
};
