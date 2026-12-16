#!/usr/bin/env node
// Prints fresh secrets for FamilyFlow. Run once:  npm run keys
// Paste the output into Vercel (Project -> Settings -> Environment Variables) or into .env.local for local development.
import { randomBytes } from 'node:crypto';
import webpush from 'web-push';

const vapid = webpush.generateVAPIDKeys();
const secret = () => randomBytes(32).toString('base64url');

console.log(`# --- generated ${new Date().toISOString()} ---
SESSION_SECRET=${secret()}
CRON_SECRET=${secret()}
VAPID_PUBLIC_KEY=${vapid.publicKey}
VAPID_PRIVATE_KEY=${vapid.privateKey}
VAPID_SUBJECT=mailto:you@example.com

# Still to fill in yourself:
#   DATABASE_URL   your Neon connection string (use a NEW password)
#   FAMILY_USERS   [{"username":"Kosal","name":"Dad","role":"Admin","password":"choose-a-long-one"},{"username":"Chanthy","name":"Mom","role":"Admin","password":"choose-another"}]
#
# Keep VAPID_PRIVATE_KEY and SESSION_SECRET private. If you ever change VAPID keys, people must turn notifications off and on again.
`);
