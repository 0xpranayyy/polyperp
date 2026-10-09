import 'server-only';
import postgres from 'postgres';
import type { Db } from './db';
import { ensureRewardsSchema } from './schema';

type Sql = postgres.Sql | postgres.TransactionSql;

function wrap(sql: Sql): Db {
  return {
    query: async <T,>(text: string, params: unknown[] = []) =>
      (await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[])) as unknown as T[],
    exec: async (text: string) => {
      await sql.unsafe(text);
    },
    tx: async <T,>(fn: (db: Db) => Promise<T>) => {
      if ('begin' in sql) return (await sql.begin((t) => fn(wrap(t)))) as T;
      // Already inside a transaction: nest with a savepoint.
      return (await (sql as postgres.TransactionSql).savepoint((t) => fn(wrap(t)))) as T;
    },
  };
}

let cached: Promise<Db> | null = null;

/**
 * Shared pool per server instance. `max: 1` keeps serverless functions from
 * exhausting Neon connections. `pglite:<dir>` runs an in-process Postgres for
 * local development without provisioning a database; it is refused in production.
 */
function getRewardsDb(): Promise<Db> {
  if (cached) return cached;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is not configured');
  if (url.startsWith('pglite:')) {
    if (process.env.NODE_ENV === 'production') throw new Error('pglite DATABASE_URL is for local development only');
    cached = import('@electric-sql/pglite').then(async ({ PGlite }) => {
      const { wrapPglite } = await import('./pglite');
      return wrapPglite(new PGlite(url.slice('pglite:'.length) || undefined));
    });
    return cached;
  }
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  cached = Promise.resolve(wrap(postgres(url, { max: 1, idle_timeout: 20, prepare: false, ssl: local ? false : 'require' })));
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
