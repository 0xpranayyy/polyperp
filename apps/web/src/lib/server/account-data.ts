import 'server-only';
import type { Db } from './rewards/db';
import { eraseRewardsAccount } from './rewards/erasure';

/**
 * Everything PerpsX stores on its server about one wallet, for "Download my
 * data", and the matching delete. Operator audit entries and anonymous daily
 * counters are not per-user data and are not included.
 */
export interface AccountExport {
  address: string;
  generatedAt: string;
  rewards: {
    account: Record<string, unknown> | null;
    ledger: Record<string, unknown>[];
    fills: Record<string, unknown>[];
    achievements: Record<string, unknown>[];
    seasonTotals: Record<string, unknown>[];
  };
  email: { email: string; verifiedAt: string | null; prefs: unknown; sentNotifications: number } | null;
  syncedPreferences: Record<string, { updatedAt: number; value: unknown }>;
  activity: Record<string, unknown>[];
  campaignAttribution: Record<string, unknown> | null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
const clean = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, iso(v)]));

export async function exportAccountData(db: Db, address: string, now = Date.now()): Promise<AccountExport> {
  const a = address.toLowerCase();
  const [account] = await db.query<Record<string, unknown>>(
    'select address, trading_account, referral_code, referred_by, joined_at, lifetime_points, lifetime_volume_usd, current_streak, best_streak, last_active_day from rewards_accounts where address = $1', [a]);
  const [ledger, fills, achievements, seasonTotals, emailRows, sends, prefs] = await Promise.all([
    db.query<Record<string, unknown>>('select season, kind, ref_id, points, created_at from rewards_ledger where address = $1 order by created_at', [a]),
    db.query<Record<string, unknown>>('select trade_id, side, instrument_id, price, quantity, notional_usd, is_maker, ts, points, source from rewards_fills where address = $1 order by ts', [a]),
    db.query<Record<string, unknown>>('select achievement_id, unlocked_at from rewards_achievements where address = $1', [a]),
    db.query<Record<string, unknown>>('select season, points from rewards_season_totals where address = $1 order by season', [a]),
    db.query<{ email: string; verified_at: unknown; prefs: unknown }>('select email, verified_at, prefs from email_subscriptions where address = $1', [a]),
    db.query<{ n: string | number }>('select count(*) as n from email_sends where address = $1', [a]),
    db.query<{ key: string; value: unknown; updated_at: string | number }>('select key, value, updated_at from user_prefs where address = $1', [a]),
  ]);
  const [activity, campaignRows] = await Promise.all([
    db.query<Record<string, unknown>>(
      'select at, type, market, side, notional_usd, reason, verified from activity_events where address = $1 order by at', [a]),
    db.query<Record<string, unknown>>(
      'select creator_id, campaign_id, link_id, first_click_at, attributed_at, created_at from kol_attributions where address = $1', [a]),
  ]);
  const e = emailRows[0];
  return {
    address: a,
    generatedAt: new Date(now).toISOString(),
    rewards: { account: account ? clean(account) : null, ledger: ledger.map(clean), fills: fills.map(clean), achievements: achievements.map(clean), seasonTotals: seasonTotals.map(clean) },
    email: e ? { email: e.email, verifiedAt: (iso(e.verified_at) as string | null) ?? null, prefs: typeof e.prefs === 'string' ? JSON.parse(e.prefs) : e.prefs, sentNotifications: Number(sends[0]?.n ?? 0) } : null,
    activity: activity.map(clean),
    campaignAttribution: campaignRows[0] ? clean(campaignRows[0]) : null,
    syncedPreferences: Object.fromEntries(prefs.map((p) => [p.key, { updatedAt: Number(p.updated_at), value: typeof p.value === 'string' ? JSON.parse(p.value) : p.value }])),
  };
}

/** Delete every per-user row for this wallet. Referrals by others are kept, unlinked. */
export async function deleteAccountData(db: Db, address: string): Promise<void> {
  const a = address.toLowerCase();
  await db.tx(async (tx) => {
    await eraseRewardsAccount(tx, a, 'deleted_account_data');
    await tx.query('delete from user_prefs where address = $1', [a]);
    await tx.query('delete from activity_events where address = $1', [a]);
    await tx.query('delete from wallet_notes where address = $1', [a]);
    await tx.query('delete from email_sends where address = $1', [a]);
    await tx.query('delete from email_subscriptions where address = $1', [a]);
  });
}
