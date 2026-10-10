import 'server-only';
import type { Db } from '../rewards/db';

/** Preference keys that may be synced, with a size cap per value. */
export const SYNC_KEYS = ['drawings', 'alerts', 'indicators', 'journal'] as const;
export type SyncKey = (typeof SYNC_KEYS)[number];
export const MAX_VALUE_BYTES = 256_000;

export const isSyncKey = (k: unknown): k is SyncKey => typeof k === 'string' && (SYNC_KEYS as readonly string[]).includes(k);

export interface StoredPref { value: unknown; updatedAt: number }

export async function getPrefs(db: Db, address: string): Promise<Partial<Record<SyncKey, StoredPref>>> {
  const rows = await db.query<{ key: string; value: unknown; updated_at: string | number }>(
    'select key, value, updated_at from user_prefs where address = $1', [address]);
  const out: Partial<Record<SyncKey, StoredPref>> = {};
  for (const r of rows) {
    if (!isSyncKey(r.key)) continue;
    out[r.key] = { value: typeof r.value === 'string' ? JSON.parse(r.value) : r.value, updatedAt: Number(r.updated_at) };
  }
  return out;
}

/**
 * Last write wins by the client's timestamp: an older write never replaces a
 * newer one. Returns what is stored afterwards.
 */
export async function putPref(db: Db, address: string, key: SyncKey, value: unknown, updatedAt: number): Promise<StoredPref> {
  await db.query(
    `insert into user_prefs (address, key, value, updated_at) values ($1, $2, $3::jsonb, $4)
     on conflict (address, key) do update set value = excluded.value, updated_at = excluded.updated_at
     where excluded.updated_at > user_prefs.updated_at`,
    [address, key, JSON.stringify(value), updatedAt]);
  return (await getPrefs(db, address))[key]!;
}

export async function deletePrefs(db: Db, address: string): Promise<void> {
  await db.query('delete from user_prefs where address = $1', [address]);
}
