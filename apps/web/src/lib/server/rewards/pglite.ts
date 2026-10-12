import type { PGlite } from '@electric-sql/pglite';
import type { Db } from './db';

type Queryable = Pick<PGlite, 'query' | 'exec'>;

/** Points are numeric(20,2); read them as numbers, the same as the postgres.js pool. */
const PARSERS = { 1700: (v: string) => Number(v) };

/** Wrap PGlite (in-process Postgres) as a rewards Db. Tests and local dev only. */
export function wrapPglite(pg: PGlite, inner: Queryable = pg, inTx = false): Db {
  const db: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await inner.query<T>(text, params, { parsers: PARSERS })).rows,
    exec: async (text: string) => {
      await inner.exec(text);
    },
    tx: async <T,>(fn: (db: Db) => Promise<T>) =>
      inTx ? fn(db) : pg.transaction((t) => fn(wrapPglite(pg, t as unknown as Queryable, true))),
  };
  return db;
}
