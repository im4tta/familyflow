# FamilyFlow architecture

FamilyFlow is one web app, one API function and one Postgres database, with a Telegram bot and a Telegram Mini App that are two more ways in to the same data. This page says how the parts fit, how the "Family Household Super App" brief maps onto them, and what is not built yet.

## The parts

```mermaid
flowchart LR
  subgraph Clients
    PWA["Web app / installed PWA<br/>React 19 · Vite · TanStack Query"]
    MA["Telegram Mini App<br/>the same web app, opened inside Telegram"]
    TG["Telegram chat<br/>the family bot"]
    RIDER["Share link /s/token<br/>(no account: riders, guests)"]
  end
  subgraph Server["One API function (api/index.ts) on Vercel"]
    ROUTER["Router + same-origin check"]
    ACCESS["Roles: access.ts (deny by default)"]
    MODULES["Modules: household · chores · finance · health · board · …"]
    BOT["Bot: telegramBot.ts → flows, buttons, assistant"]
    JOBS["Jobs: /api/cron/tick (every minute)<br/>/api/cron/reminders (daily 08:00)"]
  end
  DB[("Postgres on Neon<br/>(over HTTPS)")]
  AI["Gemini / Claude<br/>(free text, photos, voice)"]
  PUSH["Web push"]

  PWA -->|"/api, cookie"| ROUTER
  MA -->|"/api, bearer token"| ROUTER
  RIDER -->|"/api/share/token"| ROUTER
  TG -->|"webhook (secret header)"| BOT
  ROUTER --> ACCESS --> MODULES --> DB
  BOT --> MODULES
  BOT -.-> AI
  JOBS --> MODULES
  MODULES -->|"notify()"| PUSH
  MODULES -->|"notify()"| TG
```

| Area         | Where                       | Notes                                                                                                                                                                    |
| ------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Front end    | `src/`                      | React, Tailwind, TanStack Query. One bootstrap request loads the family's data; screens read from that cache. Khmer and English.                                         |
| API          | `api/index.ts`, `api/_lib/` | One function for every route (one warm instance instead of a cold start per route). Plain TypeScript, zod-validated input from `shared/schemas.ts`.                      |
| Shared logic | `shared/`                   | Pure functions used by the app, the API and the bot, with tests: addresses and map links, chore schedules, permissions, dates (Phnom Penh time), spending, translations. |
| Database     | `api/_lib/db.ts`            | A two-method interface (`query`, `batch`). Neon's HTTP driver in production, PGlite (an in-memory Postgres) in tests and `npm run dev`.                                  |

### Why this shape, and not Fastify + grammY + Prisma

The brief suggested a new Node service with grammY and Prisma. The app already existed and worked, with a bot, tests and a deployment, so the work was added to it rather than rebuilt:

- **Serverless fits a household.** One function, scale to zero, free hosting tiers, and nothing to keep running.
- **The bot is a webhook handler.** Telegram calls one URL; the handler is a function of (update, database). It uses `fetch` against the Bot API, so there is no long-running bot process to keep alive, and no second place that holds state.
- **SQL behind a tiny interface** instead of an ORM: the same statements run on Neon and in tests, and the schema is additive (`api/_lib/schema.ts`, versioned, applied once per instance).
- **Validation lives in one place** (`shared/schemas.ts`, zod), used by the server for every write and by the forms.

## Data model

All tables are in `api/_lib/schema.ts`; adding to the schema means adding statements and raising `SCHEMA_VERSION` (older data is never rewritten).

| Area                                    | Tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People and sign-in                      | `users` (username, name, role: Admin · User · Child · Guest, password hash, session version), `passkey_credentials`, `auth_challenges`, `login_attempts`, `app_settings`, `user_profiles`                                                                                                                                                                                                                                                                                              |
| Household (module A)                    | `household_locations` (Khmer and English address as JSON, map pin, phone, notes, Wi-Fi), `household_contacts`, `household_shares` (random token, place, whether the phone is included, expiry, creator)                                                                                                                                                                                                                                                                                |
| Tasks (module B)                        | `chores` (title, kind, recurrence as JSON, time, assignees, rotation, heads-up days), `chore_runs` (one per due day: open, done, skipped; assignee; who finished it; snooze time)                                                                                                                                                                                                                                                                                                      |
| Money (module C)                        | `expenses`, `statements`, `policies`, `policy_payments`, `savings_goals`, `savings_entries`, `trips`, `trip_plans`                                                                                                                                                                                                                                                                                                                                                                     |
| Family                                  | `caregivers` (the people in the family profiles, children included), `growth_records` and `milestones` (both with a `child_id`), `health_records`, `memories`, `family_dates`, `family_board`, `attachments`                                                                                                                                                                                                                                                                           |
| Education, activities, documents, goals | `family_records` (one row per record: `collection`, `child_id`, `member_id`, a `date` to order and range by, the record as JSON). The kinds and their shapes are the zod schemas in `shared/records.ts` (`schoolProfile`, `subject`, `assessment`, `assignment`, `attendance`, `schoolEvent`, `activity`, `document`, `goal`); the server validates with the same schemas, checks that a named child or member exists, and keeps files in `attachments` (owner kind = the collection). |
| Loans                                   | `loans` (kind, currency, principal, rate, term, first payment date, regular payment, the bank's schedule as JSON, fees as JSON, approval stage, reminder days, closed date) and `loan_payments` (loan, instalment number, due and paid dates, principal, interest, fees; one per instalment). Amounts stay in the loan's own currency. The old per-family `loan_stage`, `loan_fees` and `loan_paid_payments` settings are read once (schema 23) and left untouched.                    |
| Telegram                                | `telegram_chats` (chat ↔ account, per-chat notification choices), `telegram_link_codes` (one-time, short-lived), `telegram_log` (conversation, de-duplicates Telegram's retries), `telegram_state` (a guided entry in progress), `telegram_pending` (a question waiting for a tap)                                                                                                                                                                                                     |
| Notifications                           | `notifications` (the inbox; `audience` null means the parents), `notification_reads`, `push_subscriptions`                                                                                                                                                                                                                                                                                                                                                                             |
| Plumbing                                | `schema_meta` (schema version, job bookkeeping)                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The records of the older modules keep their original column names; newer tables use the same style as the household tables.

## How the brief maps onto what exists

| Brief                                                                                                                                                                                           | Status                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Address and location**: bilingual (Khmer / English) address, rider-ready card for Grab, Foodpanda, Nham24 and PassApp, Google / Apple Maps links, Telegram location pin, short link and QR | **Built** (`shared/household.ts`, `api/_lib/household.ts`, `/household`, the bot's 📍 Address). The words are composed by rules (capital: sangkat / khan; provinces: khum / srok), not by AI translation. A Maps embed is not used; the pin opens the maps app. A bot can send a fixed place, not a live location.                                           |
| **B. Tasks**: recurring tasks, assignment, alerts with Done / Reassign / Snooze                                                                                                                 | **Built** (`shared/chores.ts`, `api/_lib/choreTick.ts`, `botChores.ts`): calendar schedules and "N days after it was done", rotation, heads-up, 1- and 3-day follow-ups, a household health score. Smart autofill and suggestions ("the electricity bill is usually paid around this date"), allowances and child requests, and inventory are **not built**. |
| **C. Money**: expenses and utilities, multi-currency, household health                                                                                                                          | **Built before this brief**: expenses (USD and riel), water bill calculator and scan, bank statement import, budget, reports with CSV, the morning digest. **Not built**: splitting a bill between members, a PDF digest (CSV and print exist), and a `/spend` command (plain messages such as "coffee 2.50" are saved without AI).                          |
| **D. Roles and auth**                                                                                                                                                                           | **Built**: Admin, Parent, Child and Guest; the route allowlist; Telegram sign-in with the Mini App's signed launch data.                                                                                                                                                                                                                                     |
| **Bot menu**: 📍 Address, 📋 Tasks, ➕ Expense, 📊 Dashboard (Mini App), settings, 🆘 Emergency                                                                                                 | **Built** with a menu per role. The settings key is 🔔 Notifications; the Mini App key (📱) appears when the app's address is https.                                                                                                                                                                                                                         |
| **Flows**: location sharing, quick expense, a morning task alert                                                                                                                                | **Built.** The morning alert is sent at the first job run of the day; with a once-a-day cron (Vercel's free plan) that is 08:00, with a more frequent outside call to the tick job it is at each task's own time (see the README).                                                                                                                           |
| **Deliverables**: schema, backend, Mini App, i18n with fallbacks, `.env.example`, webhook and domain guide                                                                                      | This page, the README (deploy on Vercel, the Telegram bot and Mini App setup), `.env.example`. Docker Compose was written and then removed again: the app runs on Vercel and does not need it.                                                                                                                                                               |

## A request, from the outside in

1. `api/index.ts` rejects a write that does not come from the app's own address (Origin / Fetch-Metadata), except Telegram's webhook (which carries a secret) and the browser's CSP reports.
2. The schema is made or upgraded if this instance has not checked yet; accounts from `FAMILY_USERS` are created on first run.
3. `access.ts` decides whether this role may call this route. A parent may call everything; a Child or a Guest only the listed routes; the answer for the rest is 403. The role is read from the database (cached 30 s per instance, and dropped at once when it changes).
4. The module handler validates input with zod, reads or writes through `db`, and answers JSON. Large answers are sent with an ETag.

A **share link** (`/s/<token>`) is the one page that needs no account: the token is random (about 58 bits), it expires, it can be stopped, guessing is slowed per address, and what it shows is the place only (never the Wi-Fi password; the phone only if the link was made with it).

## The family centre

How the newer modules are built, so the next one follows the same shape:

- **One store for the small record kinds.** Education, activities, documents and goals share `family_records` and one set of endpoints instead of a table and a router each: `GET /api/records?c=assignment,schoolEvent&child=<id>`, `PUT` and `DELETE /api/records/<kind>/<id>`, and `/files` for photos and PDFs. A new kind is a zod schema and one line in `COLLECTIONS` (`shared/records.ts`). Loans have their own tables because payments need a uniqueness rule (one per instalment) and totals.
- **Pure logic in `shared/`, with tests.** `education.ts` (percentages, averages, trends, attendance, homework state), `activities.ts` (repeats), `loans.ts` (schedules, balance, next due, late, payoff, reminders), `documents.ts`, `goals.ts`, `leadTimes.ts` (the one "remind N days before" rule), `attention.ts` (what needs attention across all of them), `search.ts`, `onboarding.ts`. The screens, the daily job, the assistant and the bot all call the same functions, so they agree.
- **Every child record names its child** (`childId`); nothing assumes one child. `useActiveChild` keeps the chosen child on the device and `shared/children.ts` decides which child an older record without one belongs to.
- **Parents only, enforced by the server.** The routes are not in the role allow-list (`api/_lib/access.ts`), so a Child or a Guest is refused before the handler runs, and each handler also calls `requireParent`. The assistant's loan and school tools refuse anyone who is not a parent.
- **Reminders** are in `api/_lib/schoolReminders.ts`, `recordReminders.ts` and `loans.ts` (`remindLoans`), called from `runReminders`. Each has a dedupe key made of the item, its date and the stage, and a stage is "the nearest lead time reached", so a missed day is made up and nothing repeats.
- **Migrations** are additive and gated by `SCHEMA_VERSION`.

## Appearance: Liquid Glass

`src/liquid.ts` is a tiny store (no React context) that says what the screens should do: `on` (use the package's components), `cards` (cards refract too) and `intensity`. It combines the account's style and glass-intensity settings with a per-device level kept in `localStorage` (`ff_liquid_level`: auto, full, light, off). `UI.tsx` is the one place that swaps components: `Button`, `IconButton`, `Switch`, `Segmented` and `Modal` use `GlassButton`, `GlassSwitch`, `GlassSegmented` and a refracting panel; `Card` refracts through `useRefraction` only when `cards` is on and otherwise gets a CSS material (`html[data-liquid="on"] .glass-panel`). `BottomNav` becomes `GlassNav`. The package's light/dark comes from `<body data-theme>`, because `<html data-theme>` already names the look (playful, calm, mono); its accent and font tokens are set from the app's in `index.css`. A clickable card's cover button is kept above the card's text with `.liquid-card` rules, because the package raises every child of a glass surface. Everything else (a screen, a list) is unchanged: with the style off, none of the package's components render.

## The Telegram bot

```
Telegram ──webhook──▶ telegramWebhook  (secret header checked; one update per update_id)
                         │
              message ───┤──▶ handleMessage ──▶ linked chat? ──▶ role gate (Child / Guest: a short list)
                         │                          │
                         │                          ├─ command or menu key ─▶ address · tasks · today · spent · report · notify · undo · …
                         │                          ├─ a guided entry in progress ─▶ botFlows (expense, growth, health)
                         │                          ├─ plain spending ("coffee 2.50") ─▶ quickEntry, no AI
                         │                          └─ anything else ─▶ assistant (Gemini or Claude) with the family's data
         callback_query ─┴──▶ handleButton ──▶ role check ──▶ route table (botButtons.ts): a: address · k: tasks · r: reports ·
                                                                n: notification choices · d: delete or keep · u/c/s/b: under a saved entry
```

- Every button tap is acknowledged at once and then handled; anything that fails is said in the chat.
- `callback_data` is at most 64 bytes, so ids are cut to a prefix and looked up with `startsWith`.
- The menu under the message box is a reply keyboard that depends on the role; the Mini App key is a `web_app` key and sends nothing.
- A family-wide alert is sent by `notify()` (`api/_lib/push.ts`): the inbox row, a push to each device and a message in each chat, to the parents only unless the alert names one person. Chats choose what they get (`/notify`).
- Bot replies are written in `COPY` (`botCommon.ts`), one object per language.

### Signing in from the Mini App

```
Telegram opens  https://app/#tgWebAppData=<signed launch data>
   └▶ the app posts the launch data  ──▶  POST /api/auth/telegram
         server: recompute HMAC_SHA256(key = HMAC_SHA256("WebAppData", bot token), "sorted k=v lines")
                 compare in constant time · auth_date at most 1 h old · no duplicate fields
                 telegram user id → telegram_chats → account (never connected = 403)
         answer: session cookie + bearer token (12 h)   ← Telegram Web frames the app, where cookies are refused
   └▶ every later request carries the token in Authorization
```

## Jobs

One idempotent job (`/api/cron/tick`) makes the day's task runs, sends reminders, follow-ups and snoozed tasks back, and remembers what it did. The daily job (`/api/cron/reminders`) sends the morning digest, bills and renewals, tidies old rows and deletes stored files no row points at. Vercel's free plan can only run a job once a day, so there the whole day's tasks go out together at the daily run and a snooze returns the next morning (the bot says so). Calling the tick job every few minutes gives each task its own time: `functions/tick.ts` is a Neon Function that a schedule trigger in `neon.ts` runs every five minutes (it needs `APP_URL` and `CRON_SECRET`); Vercel Pro or any outside timer works too.

## Neon services

All optional, declared in `neon.ts`, configured by environment variables (README → Neon):

- **Neon Auth** (`api/_lib/neonAuth.ts`, `src/services/neonAuth.ts`): the browser signs in to Neon Auth, takes its 15-minute EdDSA JWT and posts it to `/api/auth/neon`; the server checks it against the branch's JWKS, issuer and audience and signs in the account that login was linked to. Linking happens only while signed in (Settings → Account security), because Neon Auth does not verify emails by default.
- **AI Gateway** (`api/_lib/neonAi.ts`): OpenAI-style chat completions with tool calls, so the assistant, the photo reader and the prescription reader work with any model in the branch's catalog. A Claude or Gemini key, when set, is used instead.
- **Object Storage** (`api/_lib/fileStore.ts`): file bytes in the private `uploads` bucket, `neon-storage:<key>` in `attachments.data`. Old data: URLs keep working; backups and restores read and write both.
- **Realtime** (`api/_lib/live.ts`, `src/hooks/useLiveBoard.ts`): a sealed live query of `family_board (id, updated_at)`. A change makes the open board fetch `/api/board` again, so permissions stay in one place.

## Languages

- **App:** `shared/translations.ts` holds `en` and `km`, one flat key → text object each. `t(key)` returns the chosen language's text, then the English text, then the key itself, so a missing translation shows English and never a bare key. A test checks the two languages have the same keys.
- **Bot and notifications:** `COPY` in `botCommon.ts` and `shared/notifCopy.ts` are typed per language, so a missing key in one is a type error.
- **Which language:** each account has one (Settings; an admin chooses it for a child or a guest). The bot answers each chat in its account's language and understands the menu keys in either.
- **Adding a language** means adding an object to each of those three places; the fallbacks make a partly translated language usable from the first commit.
- Dates, weekdays and numbers are written by the browser for the app's language; Khmer text has its own font fallback.

## Limits worth knowing

- A Telegram bot cannot read someone's location or share a live location; it sends the family's fixed pin.
- The AI features need `GEMINI_API_KEY` (free tier, content may be used by Google to improve its products) or `ANTHROPIC_API_KEY`; everything else works without either.
- Emergency numbers listed for Cambodia (117, 118, 119) should be checked by the family before they are relied on.
- Roles are enforced by the server. The screens hiding what a role cannot do is a courtesy, not the protection.
