// Restores a FamilyFlow backup into the database in DATABASE_URL (this REPLACES the family data there):
//   DATABASE_URL=<address> npx tsx scripts/restore-backup.ts familyflow-backup-2026-10-24.zip --yes
import { readFileSync } from 'node:fs';
import { connect } from '../api/_lib/db.js';
import { restoreBackup } from '../api/_lib/restore.js';

const [file, flag] = process.argv.slice(2);
if (!file || flag !== '--yes' || !process.env.DATABASE_URL) {
  console.error('Usage: DATABASE_URL=<address> npx tsx scripts/restore-backup.ts <backup.zip> --yes\nThis replaces the family data in that database.');
  process.exit(1);
}
const result = await restoreBackup(connect(process.env.DATABASE_URL), new Uint8Array(readFileSync(file)));
console.log(
  `Restored ${Object.values(result.tables).reduce((a, b) => a + b, 0)} rows in ${Object.keys(result.tables).length} tables and ${result.files} files.`,
);
if (result.missingFiles) console.log(`${result.missingFiles} attached files were not in the backup and are not restored.`);
if (result.peopleAdded) console.log(`${result.peopleAdded} people were added without a password: invite them again from Settings → Family members & guests.`);
