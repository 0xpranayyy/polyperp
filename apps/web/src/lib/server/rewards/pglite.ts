import type { PGlite } from '@electric-sql/pglite';
import type { Db } from './db';

type Queryable = Pick<PGlite, 'query' | 'exec'>;

/** Wrap PGlite (in-process Postgres) as a rewards Db. Tests and local dev only. */
export function wrapPglite(pg: PGlite, inner: Queryable = pg, inTx = false): Db {
  const db: Db = {
    query: async <T,>(text: string, params: unknown[] = []) => (await inner.query<T>(text, params)).rows,
    exec: async (text: string) => {
      await inner.exec(text);
    },
    tx: async <T,>(fn: (db: Db) => Promise<T>) =>
      inTx ? fn(db) : pg.transaction((t) => fn(wrapPglite(pg, t as unknown as Queryable, true))),
  };
  return db;
}
