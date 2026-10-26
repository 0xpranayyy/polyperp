import 'server-only';
import type { Db } from './db';
import { connectPostgres } from './postgres-client';
import { ensureRewardsSchema } from './migrations';

let cached: Promise<Db> | null = null;

/**
 * Shared pool per server instance. `max: 1` keeps serverless functions from
 * exhausting Neon connections. `pglite:<dir>` runs an in-process Postgres for
 * local use without provisioning a database; it is refused on Vercel.
 */
function getRewardsDb(): Promise<Db> {
  if (cached) return cached;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is not configured');
  if (url.startsWith('pglite:')) {
    // Never on a hosted deployment, where the filesystem is temporary and each
    // instance would get its own empty database. A local `next start` is fine.
    if (process.env.VERCEL) throw new Error('pglite DATABASE_URL is for local use only, not on Vercel');
    cached = import('@electric-sql/pglite').then(async ({ PGlite }) => {
      const { wrapPglite } = await import('./pglite');
      return wrapPglite(new PGlite(url.slice('pglite:'.length) || undefined));
    });
    return cached;
  }
  cached = Promise.resolve(connectPostgres(url, { idleTimeout: 20 }).db);
  return cached;
}

let schemaReady: Promise<void> | null = null;

/** Database with the rewards schema applied once per server instance. */
export async function rewardsDb(): Promise<Db> {
  const db = await getRewardsDb();
  if (!schemaReady) {
    schemaReady = ensureRewardsSchema(db).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
  return db;
}

/** Query-only database handle for public read endpoints; never runs schema migrations. */
export async function rewardsReadDb(): Promise<Pick<Db, 'query'>> {
  const db = await getRewardsDb();
  return { query: db.query };
}
