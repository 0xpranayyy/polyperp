#!/usr/bin/env tsx
/**
 * Check that every rewards total matches the ledger. Read-only; exits 1 when
 * anything disagrees. Run it after a migration, after a restore, and on a
 * schedule. A read-only database role is enough.
 *
 *   DATABASE_URL=postgres://... npm run rewards:verify
 */
import { connectPostgres } from '../apps/web/src/lib/server/rewards/postgres-client';
import { checkRewardsIntegrity } from '../apps/web/src/lib/server/rewards/integrity';

const url = process.env.DATABASE_URL?.trim();
if (!url || url.startsWith('pglite:')) {
  console.error('Set DATABASE_URL to a Postgres connection string.');
  process.exit(1);
}

// tsx compiles these scripts as CommonJS, which has no top-level await.
async function main(url: string) {
  const { db, end } = connectPostgres(url);
  try {
    const report = await checkRewardsIntegrity(db);
    console.log(`schema ${report.schemaVersion}/${report.latestVersion} · ${report.accounts} accounts · ${report.ledgerRows} ledger rows · ${report.ledgerPoints} points · ${report.erasures} erasures`);
    for (const issue of report.issues) {
      console.error(`✗ ${issue.check}: ${issue.count}`);
      for (const row of issue.sample) console.error(`    ${JSON.stringify(row)}`);
    }
    if (report.ok) console.log('✓ rewards data is consistent');
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    await end();
  }
}

main(url).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
