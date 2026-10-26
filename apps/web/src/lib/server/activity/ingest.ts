import type { Db } from '../rewards/db';

/**
 * Activity the app reports about itself, for the team dashboard. Every field
 * is validated here; anything unexpected drops the single event, never the
 * batch. Retried reports are no-ops through `ref`.
 */
export const ACTIVITY_TYPES = [
  'wallet_connected', 'session_opened', 'session_renewed', 'session_failed',
  'invite_created', 'invite_redeemed', 'access_granted', 'access_revoked', 'rewards_joined',
  'order_placed', 'order_failed', 'order_filled', 'order_cancelled',
  'position_opened', 'position_updated', 'position_closed',
  'deposit_started', 'deposit', 'deposit_failed', 'withdrawal_started', 'withdrawal', 'withdrawal_failed',
  'reward_earned', 'referral_joined', 'integration_health',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface ActivityInput {
  type: ActivityType;
  eventId?: string;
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** One raw event from the browser, or null when it is not acceptable. */
export function parseActivity(raw: unknown, now = Date.now()): ActivityInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !(ACTIVITY_TYPES as readonly string[]).includes(r.type)) return null;
  const out: ActivityInput = { type: r.type as ActivityType };
  if (r.eventId != null) {
    if (typeof r.eventId !== 'string' || !UUID.test(r.eventId)) return null;
    out.eventId = r.eventId.toLowerCase();
  }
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
  return insertActivity(db, address, verified, events, now, 'browser_reported');
}

/** Trusted first-party lifecycle event; clients cannot choose this source. */
export async function recordAppActivity(db: Db, event: ActivityInput, address: string | null = null, now = Date.now()): Promise<number> {
  return insertActivity(db, address, address !== null, [event], now, 'app_server');
}

async function insertActivity(db: Db, address: string | null, verified: boolean, events: ActivityInput[], now: number, source: 'browser_reported' | 'app_server'): Promise<number> {
  const a = address?.toLowerCase() ?? null;
  if (a != null && !/^0x[0-9a-f]{40}$/.test(a)) throw new Error('bad address');
  let stored = 0;
  for (const e of events.slice(0, MAX_BATCH)) {
    const at = new Date(e.at ?? now);
    const rows = await db.query(
      `insert into activity_events
       (at, day, type, address, verified, ref, market, side, notional_usd, reason, source, identity_kind, event_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       on conflict do nothing returning id`,
      [at, at.toISOString().slice(0, 10), e.type, a, verified && a != null, e.ref ? `${a ?? 'anon'}:${e.ref}` : null,
        e.market ?? null, e.side ?? null, e.notionalUsd ?? null, e.reason ?? null, source,
        a == null ? 'anonymous' : verified ? 'wallet_matched' : 'wallet_claimed', e.eventId ?? crypto.randomUUID()]);
    stored += rows.length;
  }
  return stored;
}
