import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { attributeKolSignup, createKolCampaign, createKolLink, kolReceiptMappingHealth, kolUtcWindow, listKolCampaignUsers, listKolCampaigns, listKolUserActivity, makeKolCookie, recordKolRegistration, updateKolCampaign, updateKolCreator, updateKolLink } from './kol-attribution';
import { builderTraderFingerprint } from './builder-trader-fingerprint';
import { createKolInviteBatch, ensureBetaUser, redeemBetaCode } from './beta/service';

describe('KOL campaign reporting', () => {
  let db: Db;
  let analyticsDb: Db;

  beforeAll(async () => {
    process.env.REWARDS_JWT_SECRET = 'kol-attribution-test-secret-0123456789abcdef';
    process.env.BETA_SESSION_SECRET ??= 'test-beta-session-secret-0123456789abcdef';
    db = await createTestDb();
    analyticsDb = await createTestDb();
    // The receipt store is a separate database in production. Keep the test
    // boundary explicit even though both test databases use the same fixture
    // schema.
    await analyticsDb.exec(`create table if not exists kol_builder_attribution_fingerprints (
      attribution_id uuid primary key,
      creator_id bigint not null,
      campaign_id bigint not null,
      link_id bigint not null,
      attributed_at timestamptz not null,
      trader_fingerprint text not null unique,
      synced_at timestamptz not null default now()
    )`);
  }, 60_000);

  it('lists campaigns and their links for the selected reporting period', async () => {
    const created = await createKolCampaign(db, {
      creatorName: 'Test Creator',
      creatorSlug: 'test-creator',
      campaignName: 'Launch post',
      platform: 'x',
      linkCode: 'test-launch-post',
      linkLabel: 'Launch post link',
      destinationPath: '/trade/6',
    }, '0x' + 'a'.repeat(40));

    const result = await listKolCampaigns(db, { page: 1, pageSize: 25, search: '', period: '30d' });

    expect(result.total).toBe(1);
    expect(result.campaigns).toHaveLength(1);
    expect(result.campaigns[0]).toMatchObject({
      id: created.campaignId,
      creatorId: created.creatorId,
      creatorName: 'Test Creator',
      name: 'Launch post',
      clicks: 0,
      signups: 0,
      links: [{ id: created.linkId, code: 'test-launch-post', clicks: 0 }],
    });
    await expect(createKolLink(db, created.campaignId, { code: 'test-launch-post', label: 'Duplicate', platform: 'x', destinationPath: '/markets' }, 'operator'))
      .rejects.toMatchObject({ code: '23505' });
    const batch = await db.tx((tx) => createKolInviteBatch(tx, '0x' + 'a'.repeat(40), {
      campaignId: created.campaignId, linkId: created.linkId, count: 1, expiresAt: null, reason: 'campaign test',
    }));
    const invited = await ensureBetaUser(db, 'did:privy:kol-attribution-test');
    await redeemBetaCode(db, invited, batch.codes[0]);
    const afterAdmission = await listKolCampaigns(db, { page: 1, pageSize: 25, search: '', period: '30d', now: Date.now() + 60_000 });
    expect(afterAdmission.campaigns[0]).toMatchObject({ betaAdmissions: 1, links: [{ betaAdmissions: 1 }] });
  }, 60_000);

  it('preserves branded display case while enforcing unique case insensitive codes', async () => {
    const created = await createKolCampaign(db, {
      creatorName: 'HeyZing', creatorSlug: 'heyzing-test', campaignName: 'Launch',
      platform: 'x', linkCode: 'HeyZing', linkLabel: 'Main link',
    }, '0x' + 'a'.repeat(40));
    const [link] = await db.query<{ code: string; display_code: string }>(
      'select code, display_code from kol_links where id = $1', [created.linkId],
    );
    expect(link).toEqual({ code: 'heyzing', display_code: 'HeyZing' });
    await expect(createKolLink(db, created.campaignId, {
      code: 'HEYzing', label: 'Duplicate', platform: 'x',
    }, 'operator')).rejects.toMatchObject({ code: '23505' });
  }, 60_000);

  it('uses inclusive UTC day starts and exclusive event ends', () => {
    expect(kolUtcWindow('7d', Date.parse('2026-10-30T12:34:56.000Z'))).toEqual({
      from: '2026-10-24T00:00:00.000Z', to: '2026-10-30T12:34:56.000Z',
      fromDay: '2026-10-24', throughDay: '2026-10-30', timezone: 'UTC', includesCurrentPartialDay: true,
    });
    expect(kolUtcWindow('all', Date.parse('2026-10-30T12:34:56.000Z')).from).toBeNull();
  });

  it('only enables receipt matching when health is fresh and the read role can select both receipt tables', async () => {
    const syncedAt = '2026-11-03T10:00:00.000Z';
    const health = await kolReceiptMappingHealth({ query: async <T,>() => [{
      kol_mapping_synced_at: syncedAt,
      kol_mapping_error: null,
      receipt_coverage_start: '2026-08-01T00:00:00.000Z',
      can_read_mapping: false,
      can_read_earnings: true,
    } as T] }, Date.parse(syncedAt) + 1_000);

    expect(health).toMatchObject({
      available: false,
      reason: 'The builder analytics read role cannot read the tables required for KOL receipt matching; verified receipt metrics are unavailable.',
    });
  });

  it('does not advertise receipt metrics when no worker health row exists', async () => {
    const health = await kolReceiptMappingHealth({ query: async <T,>() => [] as T[] });
    expect(health).toMatchObject({
      available: false,
      reason: 'Builder ingestion health is unavailable; verified receipt metrics are unavailable.',
    });
  });

  it('records first touch only while link, campaign, and creator are active; codes cannot be reassigned', async () => {
    const address = `0x${'b'.repeat(40)}`;
    const now = Date.now();
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [address, 'kol-user-b', now]);
    const campaign = await createKolCampaign(db, { creatorName: 'Eligibility Creator', creatorSlug: 'eligibility-creator', campaignName: 'Eligibility', platform: 'x', linkCode: 'eligibility-link', linkLabel: 'Eligibility link' }, address);
    const cookie = makeKolCookie(campaign.linkId, now - 1_000);
    expect(await attributeKolSignup(db, address, cookie, now)).toBe(true);
    expect(await attributeKolSignup(db, address, cookie, now)).toBe(false);

    const paused = await createKolCampaign(db, { creatorName: 'Paused Creator', creatorSlug: 'paused-creator', campaignName: 'Paused', platform: 'x', linkCode: 'paused-link', linkLabel: 'Paused link' }, address);
    await updateKolCampaign(db, paused.campaignId, { name: 'Paused', platform: 'x', status: 'paused', startsAt: null, endsAt: null });
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [`0x${'c'.repeat(40)}`, 'kol-user-c', now]);
    expect(await attributeKolSignup(db, `0x${'c'.repeat(40)}`, makeKolCookie(paused.linkId, now - 1_000), now)).toBe(false);

    const expired = await createKolCampaign(db, { creatorName: 'Expired Creator', creatorSlug: 'expired-creator', campaignName: 'Expired', platform: 'x', linkCode: 'expired-link', linkLabel: 'Expired link' }, address);
    await updateKolCampaign(db, expired.campaignId, { name: 'Expired', platform: 'x', status: 'active', startsAt: null, endsAt: new Date(now - 1).toISOString() });
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [`0x${'f'.repeat(40)}`, 'kol-user-f', now]);
    expect(await attributeKolSignup(db, `0x${'f'.repeat(40)}`, makeKolCookie(expired.linkId, now - 1_000), now)).toBe(false);

    const inactive = await createKolCampaign(db, { creatorName: 'Inactive Link Creator', creatorSlug: 'inactive-link-creator', campaignName: 'Inactive link', platform: 'x', linkCode: 'inactive-link', linkLabel: 'Inactive link' }, address);
    await updateKolLink(db, inactive.linkId, { code: 'inactive-link', label: 'Inactive link', platform: 'x', destinationPath: '/markets', active: false });
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [`0x${'9'.repeat(40)}`, 'kol-user-nine', now]);
    expect(await attributeKolSignup(db, `0x${'9'.repeat(40)}`, makeKolCookie(inactive.linkId, now - 1_000), now)).toBe(false);

    await updateKolCreator(db, campaign.creatorId, { name: 'Eligibility Creator', status: 'paused' });
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [`0x${'d'.repeat(40)}`, 'kol-user-d', now]);
    expect(await attributeKolSignup(db, `0x${'d'.repeat(40)}`, cookie, now)).toBe(false);
    await expect(updateKolLink(db, campaign.linkId, { code: 'different-link', label: 'Eligibility link', platform: 'x', destinationPath: '/markets', active: true })).rejects.toMatchObject({ code: 'link_code_immutable' });
  });

  it('records a newly authenticated PerpsX account once from an eligible signed first-touch link', async () => {
    const now = Date.now();
    const creatorWallet = `0x${'7'.repeat(40)}`;
    const campaign = await createKolCampaign(db, {
      creatorName: 'Registration Creator', creatorSlug: 'registration-creator',
      campaignName: 'Registration campaign', platform: 'x', linkCode: 'registration-link', linkLabel: 'Registration link',
    }, creatorWallet);
    const userId = await ensureBetaUser(db, `did:privy:kol-registration-${now}`);
    const cookie = makeKolCookie(campaign.linkId, now - 1_000);

    expect(await recordKolRegistration(db, userId, cookie, now)).toBe(true);
    expect(await recordKolRegistration(db, userId, cookie, now)).toBe(false);
    const entitlement = await db.query<{ status: string; source: string }>(
      'select status, source from beta_entitlements where user_id = $1', [userId],
    );
    expect(entitlement).toEqual([{ status: 'active', source: 'invite' }]);
    const report = await listKolCampaigns(db, { page: 1, pageSize: 25, search: 'Registration campaign', period: 'all', now: now + 60_000 });
    expect(report.campaigns[0]).toMatchObject({ authenticatedAccounts: 1, betaAdmissions: 1, links: [{ authenticatedAccounts: 1, betaAdmissions: 1 }] });
    expect(await db.query<{ beta_admitted_at: Date | null }>('select beta_admitted_at from kol_registrations where user_id = $1', [userId]))
      .toEqual([{ beta_admitted_at: expect.any(Date) }]);
  }, 60_000);

  it('does not reactivate a revoked beta entitlement while recording KOL attribution', async () => {
    const now = Date.now();
    const creatorWallet = `0x${'8'.repeat(40)}`;
    const campaign = await createKolCampaign(db, {
      creatorName: 'Revoked Registration Creator', creatorSlug: 'revoked-registration-creator',
      campaignName: 'Revoked registration campaign', platform: 'x', linkCode: 'revoked-registration-link', linkLabel: 'Revoked registration link',
    }, creatorWallet);
    const userId = await ensureBetaUser(db, `did:privy:kol-registration-revoked-${now}`);
    await db.query(
      `insert into beta_entitlements (user_id, status, source, revoked_at, revoked_reason)
       values ($1, 'revoked', 'operator', now(), 'test revocation')`, [userId],
    );
    const cookie = makeKolCookie(campaign.linkId, now - 1_000);

    expect(await recordKolRegistration(db, userId, cookie, now)).toBe(true);
    expect(await db.query<{ status: string; source: string }>(
      'select status, source from beta_entitlements where user_id = $1', [userId],
    )).toEqual([{ status: 'revoked', source: 'operator' }]);
    expect(await db.query<{ beta_admitted_at: Date | null }>('select beta_admitted_at from kol_registrations where user_id = $1', [userId]))
      .toEqual([{ beta_admitted_at: null }]);
  }, 60_000);

  it('keeps browser reports reported and only matches deduplicated Polymarket receipts by worker fingerprint', async () => {
    const address = `0x${'e'.repeat(40)}`;
    const now = Date.now();
    await db.query('insert into rewards_accounts (address, referral_code, joined_at) values ($1, $2, to_timestamp($3 / 1000.0))', [address, 'kol-user-e', now]);
    const campaign = await createKolCampaign(db, { creatorName: 'Receipt Creator', creatorSlug: 'receipt-creator', campaignName: 'Receipt campaign', platform: 'x', linkCode: 'receipt-link', linkLabel: 'Receipt link' }, address);
    expect(await attributeKolSignup(db, address, makeKolCookie(campaign.linkId, now - 2_000), now)).toBe(true);
    await db.query('update kol_attributions set attributed_at = to_timestamp($2 / 1000.0) where address = $1', [address, now - 2_000]);
    const [attribution] = await db.query<{ attribution_id: string; creator_id: number; campaign_id: number; link_id: number; attributed_at: string }>(
      'select attribution_id, creator_id, campaign_id, link_id, attributed_at from kol_attributions where address = $1', [address],
    );
    const fingerprint = builderTraderFingerprint(address, 'worker-only-test-hash-secret-0123456789');
    await analyticsDb.query(`insert into kol_builder_attribution_fingerprints
      (attribution_id, creator_id, campaign_id, link_id, attributed_at, trader_fingerprint)
      values ($1, $2, $3, $4, $5, $6)`, [attribution.attribution_id, attribution.creator_id,
      attribution.campaign_id, attribution.link_id, attribution.attributed_at, fingerprint]);
    const occurredAt = new Date(now - 500).toISOString();
    await analyticsDb.query(`insert into perps_builder_earnings (earning_id, trade_id, order_id, instrument_id, trader_fingerprint, buy, liquidity_side, notional, builder_fee, fee, total_fee, fee_rate, fee_asset, price, quantity, sequence, occurred_at)
      values ('earning-kol-1', 'trade-1', 'order-1', 1, $1, true, 'taker', 25, 0.01, 0.01, 0.01, 0.0004, 'pUSD', 100, 0.25, 1, $2)
      on conflict (earning_id) do nothing`, [fingerprint, occurredAt]);
    // A second receipt from the same trade stays a separate execution receipt,
    // with independent side and liquidity-side metrics.
    await analyticsDb.query(`insert into perps_builder_earnings (earning_id, trade_id, order_id, instrument_id, trader_fingerprint, buy, liquidity_side, notional, builder_fee, fee, total_fee, fee_rate, fee_asset, price, quantity, sequence, occurred_at)
      values ('earning-kol-2', 'trade-1', 'order-2', 1, $1, false, 'maker', 15, 0.02, 0.02, 0.02, 0.0004, 'pUSD', 100, 0.15, 2, $2)
      on conflict (earning_id) do nothing`, [fingerprint, occurredAt]);
    // The worker's stable earning_id primary key makes replayed REST/stream rows idempotent.
    await analyticsDb.query(`insert into perps_builder_earnings (earning_id, trade_id, order_id, instrument_id, trader_fingerprint, buy, liquidity_side, notional, builder_fee, fee, total_fee, fee_rate, fee_asset, price, quantity, sequence, occurred_at)
      values ('earning-kol-1', 'trade-1', 'order-1', 1, $1, true, 'taker', 25, 0.01, 0.01, 0.01, 0.0004, 'pUSD', 100, 0.25, 1, $2)
      on conflict (earning_id) do nothing`, [fingerprint, occurredAt]);
    await db.query(`insert into activity_events (at, day, type, address, verified, notional_usd, event_id, source, identity_kind)
      values ($1, $2, 'order_filled', $3, true, 999, 'reported-kol-fill', 'browser_reported', 'wallet_matched')`,
    [occurredAt, occurredAt.slice(0, 10), address]);
    const upperBound = new Date(now + 60_000).toISOString();
    await db.query(`insert into activity_events (at, day, type, address, verified, notional_usd, event_id, source, identity_kind)
      values ($1, $2, 'order_filled', $3, true, 500, 'reported-kol-upper-bound', 'browser_reported', 'wallet_matched')`,
    [upperBound, upperBound.slice(0, 10), address]);

    const summary = await listKolCampaigns(db, { page: 1, pageSize: 25, search: 'Receipt campaign', period: 'all', receiptMetricsAvailable: true, now: now + 60_000 }, analyticsDb);
    expect(summary.campaigns[0]).toMatchObject({ reportedFills: 1, reportedVolume: 999, attributedReceiptFills: 2, attributedReceiptVolume: 40, attributedReceiptTraders: 1, attributedReceiptBuyFills: 1, attributedReceiptSellFills: 1, attributedReceiptBuyNotional: 25, attributedReceiptSellNotional: 15, attributedReceiptMakerFills: 1, attributedReceiptTakerFills: 1 });
    const users = await listKolCampaignUsers(db, campaign.campaignId, 'all', true, { now: now + 60_000 }, analyticsDb);
    expect(users.users[0]).toMatchObject({ wallet: address, reportedFills: 1, reportedVolume: 999, verifiedReceiptFills: 2, verifiedReceiptNotional: 40, verifiedReceiptBuyFills: 1, verifiedReceiptSellFills: 1, verifiedReceiptBuyNotional: 25, verifiedReceiptSellNotional: 15, verifiedReceiptMakerFills: 1, verifiedReceiptTakerFills: 1, creditedDeposits: null, completedWithdrawals: null });
    const activity = await listKolUserActivity(db, campaign.campaignId, address, 'all', true, now + 60_000, analyticsDb);
    expect(activity?.verifiedExecutions).toHaveLength(2);
    expect(activity?.verifiedExecutions?.map((receipt) => [receipt.side, receipt.liquiditySide, receipt.tradeId])).toEqual([
      ['sell', 'maker', 'trade-1'], ['buy', 'taker', 'trade-1'],
    ]);
    const unavailable = await listKolCampaignUsers(db, campaign.campaignId, 'all', false, { now: now + 60_000 });
    expect(unavailable.users[0].verifiedReceiptFills).toBeNull();
    expect(unavailable.source.deposits).toBeNull();
  }, 60_000);
});
