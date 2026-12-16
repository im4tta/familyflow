# FamilyFlow

A family app for health, growth, money and plans, in English and Khmer. It installs on phones as a PWA, signs in with passkeys and sends real push notifications. A Telegram bot and an AI assistant let the family add things in plain words.

> **Status:** this repository is the starting point for the public, hosted version. It is a single-family app today; multi-family hosting with Google sign-in is the next milestone (see _Roadmap_).

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/home.webp" alt="Home: today's medicine, spending this month and the children" width="220"></td>
    <td><img src="docs/screenshots/health.webp" alt="Health: upcoming visits and the vaccine history" width="220"></td>
    <td><img src="docs/screenshots/finance.webp" alt="Finance: spending this month, utilities and budget" width="220"></td>
    <td><img src="docs/screenshots/board.webp" alt="Family Board: points, streaks and the family goal" width="220"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/calendar.webp" alt="Calendar for the month with today's events" width="220"></td>
    <td><img src="docs/screenshots/development.webp" alt="Development: milestones and growth for a child" width="220"></td>
    <td><img src="docs/screenshots/loans.webp" alt="Loans: the car loan, what is still owed and the next payment" width="220"></td>
    <td><img src="docs/screenshots/shopping.webp" alt="Shopping list and home supplies" width="220"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/home-khmer.webp" alt="Home in Khmer" width="220"></td>
    <td><img src="docs/screenshots/health-khmer.webp" alt="Health in Khmer" width="220"></td>
    <td><img src="docs/screenshots/home-dark.webp" alt="Home in the dark theme" width="220"></td>
    <td><img src="docs/screenshots/finance-dark.webp" alt="Finance in the dark theme" width="220"></td>
  </tr>
</table>

More in [`docs/screenshots`](docs/screenshots): chores, documents, planning and Explore. The family in them is made up. To take them again, run `npm run dev`, then `npm run screenshots` in a second terminal. The script fills the in-memory database with the demo family and photographs each screen at phone size. It needs Playwright's Chromium: run `npx playwright install chromium` once.

## Features

- **Health:** medical cards, vaccines (with the schedule), illnesses with temperature and dose logs, medicine plans, growth and milestones for children; vitals (blood pressure, pulse, weight/BMI, waist) and lab results (with photo scan) for adults; a glucose log book.
- **Money:** expenses and budgets, subscriptions (free trials, price rises), usual bills, water and electricity bills (with photo scan), bank statement import, loans with schedules, reminders and a financial health view, shared costs, pocket money.
- **Family Board:** jobs, points and rewards for children, insurance and savings plans for a child's future, a memory book, parenting lessons.
- **Plans:** calendar, tasks and chores, school (assignments, grades, attendance), activities, documents with renewal reminders, goals, a trip planner, shopping list and home supplies.
- **Everywhere:** search, a morning brief, a monthly PDF report, backup/export/restore, Liquid Glass appearance, light and dark.

## What runs where

- **Browser:** React 19 + Vite + Tailwind, routed by URL. It never talks to the database.
- **Server:** one Vercel serverless function, `api/index.ts` (every `/api/...` path is rewritten to it in `vercel.json`), in front of Postgres (Neon). It handles sign-in, every read and write, photos, push and passkeys.
- **Daily job:** Vercel Cron calls `/api/cron/reminders` each morning to create the day's reminders and log recurring subscription expenses.

## Local development

```bash
npm install
npm run dev          # http://localhost:3000, UI and API together
```

Without `DATABASE_URL` the API uses a throwaway in-memory Postgres (PGlite); sign in as `demo` / `demo-password`. Put real values in `.env.local` to work against a real database (see `.env.example`).

| Script                                |                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `npm run dev`                         | dev server (UI + API)                                                       |
| `npm run build`                       | production build into `dist/`                                               |
| `npm test`                            | unit, API, migration and translation tests (real Postgres engine in memory) |
| `npm run typecheck` / `lint` / `knip` | TypeScript, Biome, unused code                                              |
| `npm run keys`                        | generate secrets and VAPID keys                                             |
| `npm run screenshots`                 | demo family + screenshots into `docs/screenshots` (with `npm run dev` on)   |

`.npmrc` sets `legacy-peer-deps=true`, which avoids an npm resolver crash with this dependency set.

## Deploy on Vercel

1. **Database:** create a Postgres database (Neon works well). Migrations run automatically on the first request and only add tables or columns.
2. **Secrets:** run `npm run keys`. It prints `SESSION_SECRET`, `CRON_SECRET` and the VAPID push keys.
3. **Environment variables** (Vercel → Project → Settings → Environment Variables), see `.env.example`:

   | Variable                                                 | Required      | Notes                                                                                                        |
   | -------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
   | `DATABASE_URL`                                           | yes           | Postgres connection string                                                                                   |
   | `SESSION_SECRET`                                         | yes           | 32+ random characters                                                                                        |
   | `FAMILY_USERS`                                           | yes           | JSON list of the first accounts, e.g. `[{"username":"parent","name":"Dad","role":"Admin","password":"..."}]` |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for push      | from `npm run keys`                                                                                          |
   | `CRON_SECRET`                                            | for reminders | Vercel sends it to the cron route automatically                                                              |
   | `TELEGRAM_BOT_TOKEN`                                     | for the bot   | from @BotFather                                                                                              |
   | `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`                  | for AI        | free-text entries, photo scans, the assistant. If both are set, Claude is used                               |

4. Import the repository into Vercel (framework: Vite). `vercel.json` sets the API function, the cron schedule, SPA routing and security headers.
5. Sign in, add a passkey in **Settings**, and turn on notifications on each phone. On iPhone, web push works only after **Share → Add to Home Screen**.

Keep the function and the database in the same region (for Cambodia, Singapore): the app makes several database calls per request.

## Security

- Signed session cookies bound to a session version; roles come from the database, not the cookie.
- Passwords hashed with scrypt; rate limits on sign-in, passkeys, AI and scan endpoints.
- Writes must come from the app's own origin; uploads are served sandboxed with `nosniff`.
- A strict Content-Security-Policy (`vercel.json`): no inline scripts, no eval.
- Birthdays, blood types and allergies are not sent to the AI unless an admin allows it.

## Project layout

```
api/index.ts   single API entry (router)
api/_lib/      auth, sessions, passkeys, push, reminders, data access, migrations, Telegram bot, assistant, photo scans
shared/        types, validation (zod) and pure logic shared by the app, the API and the bot, with tests
src/           React app: shell and router, views, components, services, service worker
tests/         API, logic and database-upgrade tests
docs/          architecture notes
scripts/       key generator, in-memory database for local dev, screenshot script
```

## Roadmap

1. Multi-family hosting: Google sign-in, every row scoped to a family, invitations.
2. One shared Telegram bot for all families.
3. Hosted AI with per-family limits.
4. Privacy-friendly analytics, a privacy policy and account deletion.
