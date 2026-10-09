import { PGlite } from '@electric-sql/pglite';
import type { Db } from '@/lib/server/rewards/db';
import { wrapPglite } from '@/lib/server/rewards/pglite';
import { ensureRewardsSchema } from '@/lib/server/rewards/schema';

/** In-memory Postgres for rewards tests. */
export async function createTestDb(): Promise<Db> {
  const db = wrapPglite(new PGlite());
  await ensureRewardsSchema(db);
  return db;
}

/**
 * Empty every table so one PGlite instance can be reused across tests. Booting
 * PGlite (WebAssembly Postgres) per test is slow enough to time out on a busy machine.
 */
export async function resetTestDb(db: Db): Promise<void> {
  const tables = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
  );
  if (tables.length === 0) return;
  await db.exec(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}
