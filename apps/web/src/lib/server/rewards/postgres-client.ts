import postgres from 'postgres';
import type { Db } from './db';

/**
 * postgres.js as a rewards Db. Not server-only so the provisioning and audit
 * scripts can use the same connection settings as the app.
 */
type Sql = postgres.Sql | postgres.TransactionSql;

export function wrap(sql: Sql): Db {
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

/**
 * Points are numeric(20,2): exact in the database and in SQL sums. They are
 * read as JS numbers, which is exact at two decimals far beyond any balance.
 */
const NUMERIC = { to: 1700, from: [1700], serialize: (v: unknown) => String(v), parse: (v: string) => Number(v) };

/** One pooled connection; `max: 1` keeps serverless functions from exhausting Neon connections. */
export function connectPostgres(url: string, opts: { idleTimeout?: number } = {}): { db: Db; end: () => Promise<void> } {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const sql = postgres(url, { max: 1, idle_timeout: opts.idleTimeout, prepare: false, ssl: local ? false : 'require', onnotice: () => {}, types: { numeric: NUMERIC } });
  return { db: wrap(sql), end: () => sql.end() };
}
