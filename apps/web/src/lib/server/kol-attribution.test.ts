import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '@/test/pglite-db';
import type { Db } from './rewards/db';
import { createKolCampaign, listKolCampaigns } from './kol-attribution';
import { createKolInviteBatch, ensureBetaUser, redeemBetaCode } from './beta/service';

describe('KOL campaign reporting', () => {
  let db: Db;

  beforeAll(async () => {
    db = await createTestDb();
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
    process.env.BETA_SESSION_SECRET ??= 'test-beta-session-secret-0123456789abcdef';
    const batch = await db.tx((tx) => createKolInviteBatch(tx, '0x' + 'a'.repeat(40), {
      campaignId: created.campaignId, linkId: created.linkId, count: 1, expiresAt: null, reason: 'campaign test',
    }));
    const invited = await ensureBetaUser(db, 'did:privy:kol-attribution-test');
    await redeemBetaCode(db, invited, batch.codes[0]);
    const afterAdmission = await listKolCampaigns(db, { page: 1, pageSize: 25, search: '', period: '30d' });
    expect(afterAdmission.campaigns[0]).toMatchObject({ betaAdmissions: 1, links: [{ betaAdmissions: 1 }] });
  }, 60_000);
});
