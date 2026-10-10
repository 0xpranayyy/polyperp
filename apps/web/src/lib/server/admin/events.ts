import 'server-only';
import type { Db } from '../rewards/db';
import { rewardsDb } from '../rewards/postgres';

/**
 * Daily counters for events only the server sees, for the team dashboard.
 * Counts only: no wallet addresses or other personal data are stored.
 */
export type OpsEvent = 'wallet_create_signed' | 'gasless_tx_signed' | 'funding_sign_in' | 'sync_sign_in' | 'rewards_join' | 'admin_control';

export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export async function incrementEvent(db: Db, type: OpsEvent, t = Date.now()): Promise<void> {
  await db.query(
    `insert into ops_events (day, type, count) values ($1, $2, 1)
     on conflict (day, type) do update set count = ops_events.count + 1`,
    [utcDay(t), type]);
}

/** Best effort: never slows or fails the request that triggered it. */
export function recordEvent(type: OpsEvent): void {
  if (!process.env.DATABASE_URL?.trim()) return;
  void rewardsDb().then((db) => incrementEvent(db, type)).catch(() => undefined);
}
