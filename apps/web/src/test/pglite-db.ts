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
