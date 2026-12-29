import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from '../rewards/db';
import {
  betaAccess, betaProfile, createAdminInvite, currentBetaMode, disableAdminInvite, ensureBetaUser,
  createKolInviteBatch, disableKolInviteBatch, grantUserAccess, listKolInviteBatches, redeemBetaCode, revokeUserAccess, setLaunchMode, setReferralAllowance,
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
    expect(invite.code).toMatch(/^[A-Z0-9]{12}$/);
    expect(await redeemBetaCode(db, account, invite.code)).toEqual({ status: 'admitted' });
    expect(await betaAccess(db, account)).toMatchObject({ entitled: true, recoveryOnly: false, inviteRequired: false, revoked: false });
    const profile = await betaProfile(db, account);
    expect(profile.referral).toMatchObject({ allowance: 3, used: 0, remaining: 3 });
    expect(profile.referral.codes).toHaveLength(3);
    expect(profile.referral.codes.every((entry) => entry.code?.length === 12)).toBe(true);
    expect(new Set(profile.referral.codes.map((entry) => entry.code)).size).toBe(3);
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

  it('disables the invite gate when the public-launch override is enabled and keeps revocations intact', async () => {
    const account = await user('no-invite-needed');
    const revoked = await user('still-revoked');
    await grantUserAccess(db, OP, revoked);
    await revokeUserAccess(db, OP, revoked, 'Existing explicit restriction');
    const previous = process.env.BETA_INVITES_DISABLED;
    process.env.BETA_INVITES_DISABLED = 'true';
    try {
      expect(await currentBetaMode(db)).toBe('PUBLIC');
      expect(await betaAccess(db, account)).toMatchObject({ entitled: true, recoveryOnly: false, inviteRequired: false, revoked: false });
      expect(await betaAccess(db, revoked)).toMatchObject({ entitled: false, recoveryOnly: true, inviteRequired: false, revoked: true });
      await expect(setLaunchMode(db, OP, 'INVITE_ONLY')).rejects.toMatchObject({ code: 'invite_gate_retired', status: 409 });
    } finally {
      if (previous === undefined) delete process.env.BETA_INVITES_DISABLED;
      else process.env.BETA_INVITES_DISABLED = previous;
    }
  });

  it('continues to redeem a previously issued long-format code', async () => {
    const account = await user('legacy-code');
    const legacyCode = 'PX-01234567-89ABCDEF-01234567-89ABCDEF';
    const normalized = legacyCode.replace(/[^A-Z0-9]/g, '');
    await db.query(`insert into beta_invite_codes (code_hash, kind, max_redemptions, created_by)
      values ($1, 'admin', 1, $2)`, [createHash('sha256').update(normalized).digest('hex'), OP]);
    expect(await redeemBetaCode(db, account, legacyCode)).toEqual({ status: 'admitted' });
  });

  it('does not accept a Rewards referral code as beta access', async () => {
    const account = await user('rewards-code-is-not-access');
    await expect(redeemBetaCode(db, account, 'ABCDEFG')).rejects.toMatchObject({ code: 'invite_invalid', status: 400 });
    expect(await betaAccess(db, account)).toMatchObject({ entitled: false, inviteRequired: true });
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
    const [row] = await db.query<{ allowance: number }>('select allowance from beta_referral_allowances where user_id = $1', [referrer]);
    expect(Number(row.allowance)).toBe(3);
  });

  it('creates KOL batches of distinct one-use codes without treating tracking clicks as access', async () => {
    const [creator] = await db.query<{ id: number }>("insert into kol_creators (name, slug, created_by) values ('KOL', 'kol-test', $1) returning id", [OP]);
    const [campaign] = await db.query<{ id: number }>("insert into kol_campaigns (creator_id, name, platform, created_by) values ($1, 'Beta cohort', 'x', $2) returning id", [creator.id, OP]);
    const [link] = await db.query<{ id: number }>("insert into kol_links (campaign_id, code, label, platform, created_by) values ($1, 'kol-beta-link', 'Announcement', 'x', $2) returning id", [campaign.id, OP]);
    const batch = await db.tx((tx) => createKolInviteBatch(tx, OP, { campaignId: Number(campaign.id), linkId: Number(link.id), count: 3, expiresAt: null, reason: 'beta cohort' }));
    expect(new Set(batch.codes).size).toBe(3);
    expect(batch.codes.every((code) => /^[A-Z0-9]{12}$/.test(code))).toBe(true);
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([{ id: batch.batchId, count: 3, redeemed: 0, available: 3, linkId: Number(link.id) }]);
    const invited = await user('kol-admit');
    await redeemBetaCode(db, invited, batch.codes[0]);
    const reused = await user('kol-reuse');
    await expect(redeemBetaCode(db, reused, batch.codes[0])).rejects.toMatchObject({ code: 'invite_exhausted' });
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([{ id: batch.batchId, redeemed: 1, available: 2 }]);
    await db.tx(async (tx) => {
      const disabled = await disableKolInviteBatch(tx, batch.batchId);
      expect(disabled).toBe(2);
    });
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([{ id: batch.batchId, redeemed: 1, available: 0 }]);
    const afterDisable = await user('kol-disabled-code');
    await expect(redeemBetaCode(db, afterDisable, batch.codes[1])).rejects.toMatchObject({ code: 'invite_disabled' });
  });

  it('creates one capped, campaign-tracked KOL onboarding code and preserves admission counts', async () => {
    const [creator] = await db.query<{ id: number }>("insert into kol_creators (name, slug, created_by) values ('Cohort KOL', 'cohort-kol', $1) returning id", [OP]);
    const [campaign] = await db.query<{ id: number }>("insert into kol_campaigns (creator_id, name, platform, created_by) values ($1, 'Launch cohort', 'x', $2) returning id", [creator.id, OP]);
    const [link] = await db.query<{ id: number }>("insert into kol_links (campaign_id, code, label, platform, created_by) values ($1, 'cohort-kol-main', 'Main', 'x', $2) returning id", [campaign.id, OP]);
    const batch = await db.tx((tx) => createKolInviteBatch(tx, OP, {
      campaignId: Number(campaign.id), linkId: Number(link.id), count: 3, expiresAt: null, reason: 'KOL cohort', mode: 'shared',
    }));

    expect(batch).toMatchObject({ mode: 'shared', count: 3, codeCount: 1, maxRedemptions: 3, linkId: Number(link.id) });
    expect(batch.codes).toHaveLength(1);
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([
      { id: batch.batchId, mode: 'shared', count: 1, codeCount: 1, maxRedemptions: 3, redeemed: 0, available: 3, linkId: Number(link.id) },
    ]);

    for (const id of ['cohort-a', 'cohort-b']) await redeemBetaCode(db, await user(id), batch.codes[0]);
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([
      { id: batch.batchId, redeemed: 2, available: 1, maxRedemptions: 3 },
    ]);
    await db.tx((tx) => disableKolInviteBatch(tx, batch.batchId));
    expect(await listKolInviteBatches(db, Number(campaign.id))).toMatchObject([
      { id: batch.batchId, redeemed: 2, available: 0, maxRedemptions: 3 },
    ]);
    await expect(redeemBetaCode(db, await user('cohort-c'), batch.codes[0])).rejects.toMatchObject({ code: 'invite_disabled' });
  });

  it('rejects fractional KOL invite counts and paused tracking links', async () => {
    const [creator] = await db.query<{ id: number }>("insert into kol_creators (name, slug, created_by) values ('Paused KOL', 'paused-kol', $1) returning id", [OP]);
    const [campaign] = await db.query<{ id: number }>("insert into kol_campaigns (creator_id, name, platform, created_by) values ($1, 'Paused link cohort', 'x', $2) returning id", [creator.id, OP]);
    const [link] = await db.query<{ id: number }>("insert into kol_links (campaign_id, code, label, platform, active, created_by) values ($1, 'paused-kol-main', 'Main', 'x', false, $2) returning id", [campaign.id, OP]);
    await expect(db.tx((tx) => createKolInviteBatch(tx, OP, {
      campaignId: Number(campaign.id), linkId: Number(link.id), count: 1.5, expiresAt: null, reason: 'KOL cohort', mode: 'shared',
    }))).rejects.toMatchObject({ code: 'invalid_batch_size' });
    await expect(db.tx((tx) => createKolInviteBatch(tx, OP, {
      campaignId: Number(campaign.id), linkId: Number(link.id), count: 1, expiresAt: null, reason: 'KOL cohort', mode: 'shared',
    }))).rejects.toMatchObject({ code: 'kol_link_not_found' });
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
