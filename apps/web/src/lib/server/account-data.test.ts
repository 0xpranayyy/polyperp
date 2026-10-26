import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { deleteAccountData, exportAccountData } from './account-data';
import { startVerification, DEFAULT_PREFS } from './email/subscriptions';
import { putPref } from './sync/prefs';
import { createAdminInvite, ensureBetaUser, redeemBetaCode, setReferralAllowance } from './beta/service';

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);

describe('account data', () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 60_000);

  it('exports and deletes everything stored for one wallet, leaving others intact', async () => {
    process.env.BETA_SESSION_SECRET = 'test-only-beta-secret-long-enough-for-tests-123';
    const betaUser = await ensureBetaUser(db, 'did:privy:test-export-user');
    const adminInvite = await createAdminInvite(db, 'operator', { maxRedemptions: 1, expiresAt: null });
    await redeemBetaCode(db, betaUser, adminInvite.code);
    const allowance = await setReferralAllowance(db, 'operator', betaUser, 2);
    const referredUser = await ensureBetaUser(db, 'did:privy:test-referred-user');
    await redeemBetaCode(db, referredUser, allowance.code!);

    await db.query("insert into rewards_accounts (address, referral_code) values ($1, 'AAAAAAA'), ($2, 'BBBBBBB')", [A, B]);
    await db.query('update rewards_accounts set referred_by = $1 where address = $2', [A, B]);
    await db.query("insert into rewards_fills (trade_id, side, address, instrument_id, price, quantity, notional_usd, is_maker, ts, day, points) values ('t1','buy',$1,6,100,1,100,false,now(),'2026-10-10',1)", [A]);
    await putPref(db, A, 'alerts', [{ id: 'x' }], 1);
    await startVerification(db, A, 'a@example.com', DEFAULT_PREFS);

    const exp = await exportAccountData(db, A.toUpperCase().replace('0X', '0x'), betaUser);
    expect(exp.rewards.account?.referral_code).toBe('AAAAAAA');
    expect(exp.rewards.fills).toHaveLength(1);
    expect(exp.email?.email).toBe('a@example.com');
    expect(exp.syncedPreferences.alerts.value).toEqual([{ id: 'x' }]);
    expect(exp.beta).toMatchObject({ privySubject: 'did:privy:test-export-user', status: 'active', source: 'invite', referralAllowance: 2, referralsUsed: 1, referredUsers: 1 });
    // The first of the two single-use codes has already been redeemed, so export
    // should expose the remaining usable code rather than the consumed one.
    expect(exp.beta?.referralCode).toMatch(/^[A-Z0-9]{12}$/);
    expect(exp.beta?.referralCode).not.toBe(allowance.code);
    expect(exp.beta?.admission).toMatchObject({ invite_kind: 'admin', used_referral: false });
    expect(JSON.stringify(exp)).not.toContain('verify_token_hash');

    const ownerCodes = await db.query<{ id: number }>("select id from beta_invite_codes where owner_user_id = $1 and kind = 'referral'", [betaUser]);
    await deleteAccountData(db, A, betaUser);
    const after = await exportAccountData(db, A, betaUser);
    expect(after).toMatchObject({ rewards: { account: null, fills: [] }, email: null, syncedPreferences: {} });
    const [b] = await db.query<{ referred_by: string | null }>('select referred_by from rewards_accounts where address = $1', [B]);
    expect(b.referred_by).toBeNull();
    expect(after.beta).toBeNull();
    const [betaIdentity] = await db.query<{ privy_subject: string | null; erased_at: string | null }>('select privy_subject, erased_at from beta_users where id = $1', [betaUser]);
    expect(betaIdentity.privy_subject).toBeNull();
    expect(betaIdentity.erased_at).toBeTruthy();
    const [receipt] = await db.query<{ referred_by_user_id: string | null }>('select referred_by_user_id from beta_redemptions where user_id = $1', [referredUser]);
    expect(receipt.referred_by_user_id).toBeNull();
    const referralCodes = await db.query<{ owner_user_id: string | null; code_ciphertext: string | null; disabled_at: string | null }>("select owner_user_id, code_ciphertext, disabled_at from beta_invite_codes where id = any($1::bigint[])", [ownerCodes.map((code) => code.id)]);
    expect(referralCodes.length).toBe(ownerCodes.length);
    expect(referralCodes.every((code) => code.owner_user_id === null && code.code_ciphertext === null && !!code.disabled_at)).toBe(true);
    await expect((await import('./beta/service')).betaAccess(db, betaUser)).rejects.toMatchObject({ code: 'beta_identity_unavailable', status: 401 });
  });
});
