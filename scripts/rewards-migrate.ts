#!/usr/bin/env tsx
/**
 * Bring DATABASE_URL to the latest rewards schema migration. Safe to run more
 * than once; the app also migrates on first use, so this is for provisioning
 * and for applying a new migration before a deploy.
 *
 *   DATABASE_URL=postgres://... npm run rewards:migrate
 */
import { connectPostgres } from '../apps/web/src/lib/server/rewards/postgres-client';
import { runMigrations } from '../apps/web/src/lib/server/rewards/migrations';

const url = process.env.DATABASE_URL?.trim();
if (!url || url.startsWith('pglite:')) {
  console.error('Set DATABASE_URL to a Postgres connection string (e.g. a Neon dev branch).');
  process.exit(1);
}

// tsx compiles these scripts as CommonJS, which has no top-level await.
async function main(url: string) {
  const { db, end } = connectPostgres(url);
  try {
    const { applied, current } = await runMigrations(db);
    for (const m of applied) console.log(`✓ applied ${m.version}: ${m.name}`);
    console.log(applied.length ? `✓ schema at version ${current}` : `✓ already at version ${current}; nothing to apply`);
  } finally {
    await end();
  }
}

main(url).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
