import { defineConfig } from '@neon/config/v1';

/**
 * The Neon services FamilyFlow uses, applied with `neon deploy` (which also writes their settings into .env.local):
 * Postgres (always there), Neon Auth (email sign-in), the AI Gateway, Object Storage (photos and PDFs), Realtime (the
 * family board) and a Function with a schedule trigger that runs the tick job every five minutes.
 * Function secrets come from the env file: `neon deploy --env .env.local`.
 */
export default defineConfig({
  preview: { realtime: true },
  auth: true,
  aiGateway: true,
  functions: {
    tick: {
      name: 'FamilyFlow tick job',
      source: './functions/tick.ts',
      env: {
        // The app's public address, e.g. https://family.example.com; without it (or CRON_SECRET) the function does nothing.
        APP_URL: { value: process.env.APP_URL, required: false, onUndefined: 'skip' },
        CRON_SECRET: { value: process.env.CRON_SECRET, required: false, onUndefined: 'skip' },
      },
    },
  },
  triggers: {
    'tick-every-5-minutes': { type: 'schedule', function: 'tick', cron: '*/5 * * * *', enabled: true },
  },
  buckets: { uploads: { access: 'private' } },
  branch: (branch) => {
    if (branch.isDefault) return {};
    if (!branch.exists) return { ttl: '7d' };
    return {};
  },
});
