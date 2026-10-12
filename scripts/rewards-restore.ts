#!/usr/bin/env tsx
/**
 * Restore a backup from R2 into a NEW, EMPTY database (for example a fresh
 * Neon branch), then check it. Refuses a database that already has accounts.
 * Never point this at production.
 *
 *   DATABASE_URL=<empty target> R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... \
 *   R2_SECRET_ACCESS_KEY=... R2_BUCKET=perpsx-db-backups \
 *   npm run rewards:restore [-- daily/<timestamp>/manifest.json]
 *
 * Without an argument it restores the newest complete backup.
 */
import { connectPostgres } from '../apps/web/src/lib/server/rewards/postgres-client';
import { latestManifestKey, restoreBackup } from '../apps/web/src/lib/server/rewards/backup';
import { r2FromEnv } from '../apps/backup/lib/r2';

async function main(url: string) {
  const store = r2FromEnv();
  const key = process.argv[2] ?? (await latestManifestKey(store));
  if (!key) throw new Error('no backups found in the bucket');
  console.log(`restoring ${key}`);
  const { db, end } = connectPostgres(url);
  try {
    const { manifest, rows, integrity } = await restoreBackup(db, store, key);
    console.log(`✓ restored backup from ${manifest.createdAt} (schema ${manifest.schemaVersion})`);
    for (const [t, n] of Object.entries(rows)) console.log(`  ${t}: ${n}`);
    console.log(integrity.ok ? '✓ rewards data is consistent' : `✗ integrity issues: ${integrity.issues.map((i) => i.check).join('; ')}`);
    process.exitCode = integrity.ok ? 0 : 1;
  } finally {
    await end();
  }
}

const url = process.env.DATABASE_URL?.trim();
if (!url || url.startsWith('pglite:')) {
  console.error('Set DATABASE_URL to the new, empty target database.');
  process.exit(1);
}
main(url).catch((err) => {
  console.error((err instanceof Error ? err.message : String(err)).replace(/postgres(ql)?:\/\/\S+/gi, '[database url]'));
  process.exit(1);
});
