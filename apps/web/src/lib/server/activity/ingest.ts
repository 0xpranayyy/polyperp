import type { Db } from '../rewards/db';

/**
 * Activity the app reports about itself, for the team dashboard. Every field
 * is validated here; anything unexpected drops the single event, never the
 * batch. Retried reports are no-ops through `ref`.
 */
export const ACTIVITY_TYPES = ['wallet_connected', 'order_placed', 'order_failed', 'order_filled', 'order_cancelled', 'position_closed', 'deposit', 'withdrawal'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface ActivityInput {
  type: ActivityType;
  ref?: string;
  market?: string;
  side?: string;
  notionalUsd?: number;
  reason?: string;
  at?: number;
}

export const MAX_BATCH = 25;
const MAX_AGE_MS = 24 * 3_600_000;
const SIDES = new Set(['buy', 'sell', 'long', 'short']);

/** One raw event from the browser, or null when it is not acceptable. */
export function parseActivity(raw: unknown, now = Date.now()): ActivityInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !(ACTIVITY_TYPES as readonly string[]).includes(r.type)) return null;
  const out: ActivityInput = { type: r.type as ActivityType };
  if (r.ref != null) {
    if (typeof r.ref !== 'string' || !/^[A-Za-z0-9:_.-]{1,120}$/.test(r.ref)) return null;
    out.ref = r.ref;
  }
  if (r.market != null) {
    if (typeof r.market !== 'string' || !/^[A-Za-z0-9._-]{1,30}$/.test(r.market)) return null;
    out.market = r.market.toUpperCase();
  }
  if (r.side != null) {
    if (typeof r.side !== 'string' || !SIDES.has(r.side)) return null;
    out.side = r.side;
  }
  if (r.notionalUsd != null) {
    const n = r.notionalUsd;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1e9) return null;
    out.notionalUsd = Math.round(n * 100) / 100;
  }
  if (r.reason != null) {
    if (typeof r.reason !== 'string') return null;
    out.reason = r.reason.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 60) || undefined;
  }
  if (r.at != null) {
    if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
    // Clocks drift; anything in the future or older than a day is recorded as now.
    out.at = r.at > now || now - r.at > MAX_AGE_MS ? now : Math.floor(r.at);
  }
  return out;
}

/**
 * Store events for one wallet (or anonymous, address null). Returns how many
 * were new. `verified` says whether the reporting browser was signed in as
 * that wallet.
 */
export async function recordActivity(db: Db, address: string | null, verified: boolean, events: ActivityInput[], now = Date.now()): Promise<number> {
  const a = address?.toLowerCase() ?? null;
  if (a != null && !/^0x[0-9a-f]{40}$/.test(a)) throw new Error('bad address');
  let stored = 0;
  for (const e of events.slice(0, MAX_BATCH)) {
    const at = new Date(e.at ?? now);
    const rows = await db.query(
      `insert into activity_events (at, day, type, address, verified, ref, market, side, notional_usd, reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (ref) do nothing returning id`,
      [at, at.toISOString().slice(0, 10), e.type, a, verified && a != null, e.ref ? `${a ?? 'anon'}:${e.ref}` : null,
        e.market ?? null, e.side ?? null, e.notionalUsd ?? null, e.reason ?? null]);
    stored += rows.length;
  }
  return stored;
}
