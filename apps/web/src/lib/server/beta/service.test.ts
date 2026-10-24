import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import {
  betaAccess, betaProfile, createAdminInvite, currentBetaMode, disableAdminInvite, ensureBetaUser,
  grantUserAccess, redeemBetaCode, revokeUserAccess, setLaunchMode, setReferralAllowance,
} from './service';

const OP = `0x${'a'.repeat(40)}`;
process.env.BETA_SESSION_SECRET ??= 'test-beta-session-secret-0123456789abcdef';
let db: Db;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
beforeEach(async () => {
  await resetTestDb(db);
  await db.query("insert into beta_launch_mode (singleton, mode) values (true, 'INVITE_ONLY')");
});

async function user(id: string) { return ensureBetaUser(db, `did:privy:${id}`); }

describe('beta invitations and entitlements', () => {
  it('keeps uninvited accounts in recovery mode while allowing them to redeem an invite', async () => {
    const account = await user('legacy-trader');
    expect(await betaAccess(db, account)).toMatchObject({
      mode: 'INVITE_ONLY', entitled: false, recoveryOnly: true, inviteRequired: true, revoked: false,
    });
    const invite = await createAdminInvite(db, OP, { maxRedemptions: 1, expiresAt: null });
    expect(await redeemBetaCode(db, account, invite.code)).toEqual({ status: 'admitted' });
    expect(await betaAccess(db, account)).toMatchObject({ entitled: true, recoveryOnly: false, inviteRequired: false, revoked: false });
  });

  it('defaults to invite-only, admits once, and repeated redemption consumes no extra use', async () => {
    const account = await user('one');
    expect(await currentBetaMode(db)).toBe('INVITE_ONLY');
    const invite = await createAdminInvite(db, OP, { maxRedemptions: 1, expiresAt: null });
    expect(await redeemBetaCode(db, account, invite.code)).toEqual({ status: 'admitted' });
    expect(await redeemBetaCode(db, account, invite.code)).toEqual({ status: 'already_admitted' });
    await expect(redeemBetaCode(db, await user('two'), invite.code)).rejects.toMatchObject({ code: 'invite_exhausted', status: 410 });
    expect(await betaAccess(db, account)).toMatchObject({ entitled: true, recoveryOnly: false, source: 'invite' });
  });

  it('reports invalid, expired, and disabled invitations without granting access', async () => {
    const account = await user('guest');
    await expect(redeemBetaCode(db, account, 'PX-NOT-A-CODE')).rejects.toMatchObject({ code: 'invite_invalid' });
    const expired = await createAdminInvite(db, OP, { maxRedemptions: 1, expiresAt: null });
    const expiredRows = await db.query<{ id: number }>("select id from beta_invite_codes where kind = 'admin'");
    await db.query('update beta_invite_codes set expires_at = $2 where id = $1', [expiredRows[0].id, new Date(Date.now() - 60_000).toISOString()]);
    await expect(redeemBetaCode(db, account, expired.code)).rejects.toMatchObject({ code: 'invite_expired', status: 410 });
    const disabled = await createAdminInvite(db, OP, { maxRedemptions: 1, expiresAt: null });
    const rows = await db.query<{ id: number }>("select id from beta_invite_codes where kind = 'admin' order by id desc limit 1");
    await disableAdminInvite(db, Number(rows[0].id));
    await expect(redeemBetaCode(db, account, disabled.code)).rejects.toMatchObject({ code: 'invite_disabled', status: 410 });
  });

  it('consumes a referrer allowance atomically and prevents self-referrals', async () => {
    const referrer = await user('referrer');
    await grantUserAccess(db, OP, referrer);
    const { code } = await setReferralAllowance(db, OP, referrer, 1);
    expect(code).toBeTruthy();
    const [a, b] = await Promise.all([user('a'), user('b')]);
    const results = await Promise.allSettled([redeemBetaCode(db, a, code!), redeemBetaCode(db, b, code!)]);
    expect(results.filter((r) => r.status === 'fulfilled' && r.value.status === 'admitted')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await betaProfile(db, referrer)).toMatchObject({ referral: { allowance: 1, used: 1, remaining: 0, code: null } });
    expect(await redeemBetaCode(db, referrer, code!)).toEqual({ status: 'already_admitted' });
    const selfLinks = await db.query('select 1 from beta_redemptions where user_id = $1 and referred_by_user_id = $1', [referrer]);
    expect(selfLinks).toHaveLength(0);
  });

  it('blocks referrals from users without active access or an explicit allowance', async () => {
    const referrer = await user('no-allowance');
    await grantUserAccess(db, OP, referrer);
    await expect(setReferralAllowance(db, OP, referrer, -1)).rejects.toMatchObject({ code: 'invalid_allowance' });
    await expect(setReferralAllowance(db, OP, referrer, 101)).rejects.toMatchObject({ code: 'invalid_allowance' });
    const [row] = await db.query('select 1 from beta_referral_allowances where user_id = $1', [referrer]);
    expect(row).toBeUndefined();
  });

  it('keeps revoked users revoked in public mode and preserves entitlements on rollback', async () => {
    const account = await user('revoked');
    await grantUserAccess(db, OP, account);
    await revokeUserAccess(db, OP, account, 'beta terms');
    expect(await betaAccess(db, account)).toMatchObject({ entitled: false, recoveryOnly: true, inviteRequired: false, revoked: true });
    await setLaunchMode(db, OP, 'PUBLIC');
    expect(await betaAccess(db, account)).toMatchObject({ mode: 'PUBLIC', entitled: false, recoveryOnly: true });
    const publicUser = await user('public');
    expect(await betaAccess(db, publicUser)).toMatchObject({ mode: 'PUBLIC', entitled: true, recoveryOnly: false, inviteRequired: false, revoked: false });
    await setLaunchMode(db, OP, 'INVITE_ONLY');
    expect(await betaAccess(db, account)).toMatchObject({ mode: 'INVITE_ONLY', entitled: false, recoveryOnly: true });
    await expect(redeemBetaCode(db, account, 'PX-NOT-A-CODE-123')).rejects.toMatchObject({ code: 'access_revoked' });
  });
});
