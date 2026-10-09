/**
 * Minimal database seam for rewards. Production uses postgres.js against
 * Neon; tests use PGlite. Queries use `$1` placeholders.
 */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Run multi-statement SQL with no parameters (schema setup). */
  exec(text: string): Promise<void>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}
