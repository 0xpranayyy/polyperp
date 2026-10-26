import type { Db } from '../rewards/db';
import { adjustPoints, RewardsError } from '../rewards/service';
import { audit } from './controls';

/**
 * Team tools for wallets: the user list, one wallet's profile, restrictions
 * (ban/unban), internal notes and point corrections. Every change is written
 * to the append-only audit log with who did it and why.
 *
 * A restriction applies to PerpsX only: the wallet cannot open new positions
 * here, set up a wallet through our signer, earn Rewards, or use sync and
 * email. It can always close positions, withdraw, and download or delete its
 * data. PerpsX is non-custodial and cannot stop trading elsewhere.
 */

const ADDRESS = /^0x[0-9a-f]{40}$/;
export function normalizeWallet(raw: unknown): string {
  const a = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!ADDRESS.test(a)) throw new RewardsError('invalid_address', 400);
  return a;
}

const reasonOf = (raw: unknown, min = 5) => {
  const r = typeof raw === 'string' ? raw.trim() : '';
  if (r.length < min) throw new RewardsError('reason_required', 400);
  return r.slice(0, 500);
};

export async function isRestricted(db: Db, address: string): Promise<boolean> {
  const rows = await db.query('select 1 from wallet_bans where address = $1', [address.toLowerCase()]);
  return rows.length > 0;
}

/** Throws 403 when the wallet is restricted. A no-op without a database. */
export async function assertNotRestricted(db: Db, address: string): Promise<void> {
  if (await isRestricted(db, address)) throw new RewardsError('wallet_restricted', 403);
}

export async function restrictWallet(db: Db, actor: string, rawAddress: unknown, rawReason: unknown): Promise<void> {
  const address = normalizeWallet(rawAddress);
  const reason = reasonOf(rawReason);
  await db.tx(async (tx) => {
    await tx.query(
      `insert into wallet_bans (address, reason, banned_by) values ($1, $2, $3)
       on conflict (address) do update set reason = excluded.reason, banned_by = excluded.banned_by, banned_at = now()`,
      [address, reason, actor]);
    await audit(tx, actor, 'wallet_restrict', { target: address, reason });
  });
}

export async function unrestrictWallet(db: Db, actor: string, rawAddress: unknown, rawReason: unknown): Promise<boolean> {
  const address = normalizeWallet(rawAddress);
  const reason = reasonOf(rawReason);
  return db.tx(async (tx) => {
    const rows = await tx.query('delete from wallet_bans where address = $1 returning address', [address]);
    if (!rows.length) return false;
    await audit(tx, actor, 'wallet_unrestrict', { target: address, reason });
    return true;
  });
}

export async function addNote(db: Db, actor: string, rawAddress: unknown, rawBody: unknown): Promise<void> {
  const address = normalizeWallet(rawAddress);
  const body = typeof rawBody === 'string' ? rawBody.trim().slice(0, 2000) : '';
  if (!body) throw new RewardsError('note_required', 400);
  await db.tx(async (tx) => {
    await tx.query('insert into wallet_notes (address, author, body) values ($1, $2, $3)', [address, actor, body]);
    await audit(tx, actor, 'wallet_note', { target: address });
  });
}

/** Operator point correction: an adjustment ledger row, totals refreshed, audited. */
export async function correctPoints(db: Db, actor: string, rawAddress: unknown, rawPoints: unknown, rawReason: unknown, now = Date.now()): Promise<boolean> {
  const address = normalizeWallet(rawAddress);
  const reason = reasonOf(rawReason);
  const points = typeof rawPoints === 'number' ? rawPoints : Number(rawPoints);
  if (!Number.isFinite(points) || points === 0 || Math.abs(points) > 1_000_000) throw new RewardsError('invalid_adjustment', 400);
  const refId = `team:${actor.slice(2, 10)}:${now}`;
  const applied = await adjustPoints(db, { address, points, refId, reason, now });
  if (applied) await audit(db, actor, 'points_adjust', { target: address, points, reason, refId });
  return applied;
}

export type UserFilter = 'all' | 'active7d' | 'new7d' | 'traders' | 'restricted';
export type UserSort = 'last_seen' | 'first_seen' | 'volume' | 'orders' | 'points';
const SORTS: Record<UserSort, string> = {
  last_seen: 'last_seen desc nulls last', first_seen: 'first_seen desc nulls last',
  volume: 'volume desc nulls last', orders: 'orders desc nulls last', points: 'points desc nulls last',
};
const FILTERS: Record<UserFilter, string> = {
  all: 'true',
  active7d: "last_seen > now() - interval '7 days'",
  new7d: "first_seen > now() - interval '7 days'",
  traders: 'fills > 0',
  restricted: 'restricted',
};

export interface UserRow {
  address: string;
  firstSeen: string | null;
  lastSeen: string | null;
  orders: number;
  failed: number;
  fills: number;
  volume: number;
  deposits: number;
  withdrawals: number;
  verified: boolean;
  points: number | null;
  email: 'verified' | 'pending' | null;
  restricted: { reason: string; by: string; at: string } | null;
  notes: number;
}

const USERS_SQL = `
  with addrs as (
    select address from activity_events where address is not null
    union select address from rewards_accounts
    union select address from user_prefs
    union select address from email_subscriptions
    union select address from wallet_bans
  ), act as (
    select address, min(at) as first_seen, max(at) as last_seen,
      count(*) filter (where type = 'order_placed') as orders,
      count(*) filter (where type = 'order_failed') as failed,
      count(*) filter (where type = 'order_filled') as fills,
      coalesce(sum(notional_usd) filter (where type = 'order_filled'), 0) as volume,
      coalesce(sum(notional_usd) filter (where type = 'deposit'), 0) as deposits,
      coalesce(sum(notional_usd) filter (where type = 'withdrawal'), 0) as withdrawals,
      bool_or(verified) as verified
    from activity_events where address is not null group by address
  ), notes as (
    select address, count(*) as notes from wallet_notes group by address
  ), u as (
    select a.address,
      least(act.first_seen, r.joined_at) as first_seen, act.last_seen,
      coalesce(act.orders, 0) as orders, coalesce(act.failed, 0) as failed, coalesce(act.fills, 0) as fills,
      coalesce(act.volume, 0) as volume, coalesce(act.deposits, 0) as deposits, coalesce(act.withdrawals, 0) as withdrawals,
      coalesce(act.verified, false) as verified, r.lifetime_points as points,
      case when e.address is null then null when e.verified_at is not null then 'verified' else 'pending' end as email,
      b.address is not null as restricted, b.reason as ban_reason, b.banned_by, b.banned_at,
      coalesce(notes.notes, 0) as notes
    from addrs a
    left join act using (address) left join rewards_accounts r using (address)
    left join email_subscriptions e using (address) left join wallet_bans b using (address)
    left join notes using (address)
  )`;

function toRow(r: Record<string, unknown>): UserRow {
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
  return {
    address: String(r.address), firstSeen: iso(r.first_seen), lastSeen: iso(r.last_seen),
    orders: Number(r.orders), failed: Number(r.failed), fills: Number(r.fills), volume: Number(r.volume),
    deposits: Number(r.deposits), withdrawals: Number(r.withdrawals), verified: !!r.verified,
    points: r.points == null ? null : Number(r.points), email: (r.email as UserRow['email']) ?? null,
    restricted: r.restricted ? { reason: String(r.ban_reason), by: String(r.banned_by), at: iso(r.banned_at)! } : null,
    notes: Number(r.notes),
  };
}

export async function listUsers(db: Db, opts: { q?: string; filter?: UserFilter; sort?: UserSort; limit?: number; offset?: number } = {}): Promise<{ rows: UserRow[]; total: number }> {
  const filter = FILTERS[opts.filter ?? 'all'] ?? FILTERS.all;
  const sort = SORTS[opts.sort ?? 'last_seen'] ?? SORTS.last_seen;
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? 50), 1), 500);
  const offset = Math.max(Math.floor(opts.offset ?? 0), 0);
  const q = (opts.q ?? '').trim().toLowerCase();
  const like = q ? `%${q.replace(/[^0-9a-fx]/g, '')}%` : null;
  const where = `where ${filter} and ($1::text is null or address like $1)`;
  const [rows, [count]] = await Promise.all([
    db.query<Record<string, unknown>>(`${USERS_SQL} select * from u ${where} order by ${sort}, address limit ${limit} offset ${offset}`, [like]),
    db.query<{ n: unknown }>(`${USERS_SQL} select count(*) as n from u ${where}`, [like]),
  ]);
  return { rows: rows.map(toRow), total: Number(count.n) };
}

export interface UserProfile {
  summary: UserRow | null;
  events: { at: string; type: string; source: 'browser_reported' | 'app_server'; market: string | null; side: string | null; notionalUsd: number | null; reason: string | null; verified: boolean }[];
  rewards: { referralCode: string; referredBy: string | null; joinedAt: string; points: number; streak: number; ledger: { at: string; kind: string; points: number; label: string | null }[] } | null;
  email: { masked: string; verified: boolean; prefs: unknown } | null;
  syncedKeys: string[];
  notes: { at: string; author: string; body: string }[];
  audit: { at: string; actor: string; action: string; detail: Record<string, unknown> }[];
}

const maskEmail = (e: string) => {
  const [user, domain] = e.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, user.length - 2))}@${domain ?? ''}`;
};

export async function userProfile(db: Db, rawAddress: unknown): Promise<UserProfile> {
  const address = normalizeWallet(rawAddress);
  const iso = (v: unknown) => new Date(v as string).toISOString();
  const [summary, events, account, ledger, email, sync, notes, auditRows] = await Promise.all([
    db.query<Record<string, unknown>>(`${USERS_SQL} select * from u where address = $1`, [address]),
    db.query<Record<string, unknown>>('select event_id, at, received_at, type, source, identity_kind, market, side, notional_usd, reason, verified from activity_events where address = $1 order by at desc, id desc limit 200', [address]),
    db.query<Record<string, unknown>>('select referral_code, referred_by, joined_at, lifetime_points, current_streak from rewards_accounts where address = $1', [address]),
    db.query<Record<string, unknown>>('select created_at, kind, points, label from rewards_ledger where address = $1 order by created_at desc, id desc limit 50', [address]),
    db.query<Record<string, unknown>>('select email, verified_at, prefs from email_subscriptions where address = $1', [address]),
    db.query<{ key: string }>('select key from user_prefs where address = $1 order by key', [address]),
    db.query<Record<string, unknown>>('select at, author, body from wallet_notes where address = $1 order by at desc, id desc limit 100', [address]),
    db.query<Record<string, unknown>>("select at, address, action, detail from admin_audit where detail->>'target' = $1 order by id desc limit 100", [address]),
  ]);
  const a = account[0];
  const e = email[0];
  return {
    summary: summary[0] ? toRow(summary[0]) : null,
    events: events.map((r) => ({ at: iso(r.at), type: String(r.type), source: r.source === 'app_server' ? 'app_server' : 'browser_reported', market: (r.market as string) ?? null, side: (r.side as string) ?? null, notionalUsd: r.notional_usd == null ? null : Number(r.notional_usd), reason: (r.reason as string) ?? null, verified: !!r.verified })),
    rewards: a ? {
      referralCode: String(a.referral_code), referredBy: (a.referred_by as string) ?? null, joinedAt: iso(a.joined_at),
      points: Number(a.lifetime_points), streak: Number(a.current_streak),
      ledger: ledger.map((l) => ({ at: iso(l.created_at), kind: String(l.kind), points: Number(l.points), label: (l.label as string) ?? null })),
    } : null,
    email: e ? { masked: maskEmail(String(e.email)), verified: e.verified_at != null, prefs: typeof e.prefs === 'string' ? JSON.parse(e.prefs) : e.prefs } : null,
    syncedKeys: sync.map((s) => s.key),
    notes: notes.map((n) => ({ at: iso(n.at), author: String(n.author), body: String(n.body) })),
    audit: auditRows.map((r) => ({ at: iso(r.at), actor: String(r.address), action: String(r.action), detail: (typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail) as Record<string, unknown> })),
  };
}
