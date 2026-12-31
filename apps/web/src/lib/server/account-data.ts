import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Db } from './rewards/db';
import { eraseRewardsAccount } from './rewards/erasure';
import { betaProfile } from './beta/service';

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
  beta: {
    privySubject: string;
    createdAt: string;
    status: string | null;
    source: string | null;
    grantedAt: string | null;
    revokedAt: string | null;
    revokedReason: string | null;
    referralAllowance: number;
    referralsUsed: number;
    referralCode: string | null;
    referralCodes: { id: number; status: string; code: string | null; expiresAt: string | null }[];
    admission: Record<string, unknown> | null;
    referredUsers: number;
  } | null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
const clean = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, iso(v)]));

export async function exportAccountData(db: Db, address: string, betaUserId: string, now = Date.now()): Promise<AccountExport> {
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
      'select event_id, at, received_at, type, source, identity_kind, market, side, notional_usd, reason, verified from activity_events where address = $1 order by at', [a]),
    db.query<Record<string, unknown>>(
      'select creator_id, campaign_id, link_id, first_click_at, attributed_at, created_at from kol_attributions where address = $1', [a]),
  ]);
  const e = emailRows[0];
  const [betaRows, admissionRows, referrals] = await Promise.all([
    db.query<{ privy_subject: string; created_at: unknown; status: string | null; source: string | null; granted_at: unknown; revoked_at: unknown; revoked_reason: string | null; allowance: number | null; used: number | null }>(
      `select u.privy_subject, u.created_at, e.status, e.source, e.granted_at, e.revoked_at, e.revoked_reason, a.allowance, a.used
       from beta_users u left join beta_entitlements e on e.user_id = u.id
       left join beta_referral_allowances a on a.user_id = u.id
       where u.id = $1 and u.erased_at is null`, [betaUserId]),
    db.query<Record<string, unknown>>(
      `select i.kind as invite_kind, r.redeemed_at, (r.referred_by_user_id is not null) as used_referral
       from beta_redemptions r join beta_invite_codes i on i.id = r.invite_id where r.user_id = $1`, [betaUserId]),
    db.query<{ n: number | string }>('select count(*) as n from beta_redemptions where referred_by_user_id = $1', [betaUserId]),
  ]);
  const betaRow = betaRows[0];
  const betaAccess = betaRow ? await betaProfile(db, betaUserId) : null;
  return {
    address: a,
    generatedAt: new Date(now).toISOString(),
    rewards: { account: account ? clean(account) : null, ledger: ledger.map(clean), fills: fills.map(clean), achievements: achievements.map(clean), seasonTotals: seasonTotals.map(clean) },
    email: e ? { email: e.email, verifiedAt: (iso(e.verified_at) as string | null) ?? null, prefs: typeof e.prefs === 'string' ? JSON.parse(e.prefs) : e.prefs, sentNotifications: Number(sends[0]?.n ?? 0) } : null,
    activity: activity.map(clean),
    campaignAttribution: campaignRows[0] ? clean(campaignRows[0]) : null,
    syncedPreferences: Object.fromEntries(prefs.map((p) => [p.key, { updatedAt: Number(p.updated_at), value: typeof p.value === 'string' ? JSON.parse(p.value) : p.value }])),
    beta: betaRow ? {
      privySubject: betaRow.privy_subject,
      createdAt: new Date(betaRow.created_at as string).toISOString(),
      status: betaRow.status,
      source: betaRow.source,
      grantedAt: betaRow.granted_at ? new Date(betaRow.granted_at as string).toISOString() : null,
      revokedAt: betaRow.revoked_at ? new Date(betaRow.revoked_at as string).toISOString() : null,
      revokedReason: betaRow.revoked_reason,
      referralAllowance: Number(betaRow.allowance ?? 0),
      referralsUsed: Number(betaRow.used ?? 0),
      referralCode: betaAccess?.referral.code ?? null,
      referralCodes: betaAccess?.referral.codes ?? [],
      admission: admissionRows[0] ? clean(admissionRows[0]) : null,
      referredUsers: Number(referrals[0]?.n ?? 0),
    } : null,
  };
}

/** Delete every per-user row for this wallet. Referrals by others are kept, unlinked. */
export async function deleteAccountData(db: Db, address: string, betaUserId: string): Promise<void> {
  const a = address.toLowerCase();
  await db.tx(async (tx) => {
    await eraseRewardsAccount(tx, a, 'deleted_account_data');
    await tx.query('delete from user_prefs where address = $1', [a]);
    await tx.query('delete from venue_scan where address = $1', [a]);
    await tx.query('delete from activity_events where address = $1', [a]);
    await tx.query('delete from wallet_notes where address = $1', [a]);
    await tx.query('delete from email_sends where address = $1', [a]);
    await tx.query('delete from email_subscriptions where address = $1', [a]);
    const users = await tx.query<{ id: string }>('select id from beta_users where id = $1 and erased_at is null for update', [betaUserId]);
    if (users.length) {
      // Invalidate referral access while preserving pseudonymous redemption
      // receipts and their aggregate counts for reconciliation.
      await tx.query('update beta_redemptions set referred_by_user_id = null where referred_by_user_id = $1', [betaUserId]);
      const ownedCodes = await tx.query<{ id: number }>("select id from beta_invite_codes where owner_user_id = $1 and kind = 'referral' for update", [betaUserId]);
      for (const code of ownedCodes) {
        await tx.query(
          `update beta_invite_codes set code_hash = $2, code_ciphertext = null, owner_user_id = null, disabled_at = coalesce(disabled_at, now())
           where id = $1`, [code.id, randomBytes(32).toString('hex')]);
      }
      await tx.query('delete from beta_entitlements where user_id = $1', [betaUserId]);
      await tx.query('delete from beta_referral_allowances where user_id = $1', [betaUserId]);
      await tx.query('update beta_users set privy_subject = null, erased_at = now() where id = $1', [betaUserId]);
    }
  });
}
