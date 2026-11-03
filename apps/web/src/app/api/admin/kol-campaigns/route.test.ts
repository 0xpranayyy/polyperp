import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  gateAdmin: vi.fn(), rewardsDb: vi.fn(), builderAnalyticsReadDb: vi.fn(),
  readBuilderFee: vi.fn(), builderAnalytics: vi.fn(), kolReceiptMappingHealth: vi.fn(),
  listKolCampaigns: vi.fn(), listKolCreatorAnalytics: vi.fn(), listKolCreators: vi.fn(),
}));
vi.mock('@/lib/server/admin/auth', () => ({ gateAdmin: mocks.gateAdmin }));
vi.mock('@/lib/server/rewards/postgres', () => ({ rewardsDb: mocks.rewardsDb, builderAnalyticsReadDb: mocks.builderAnalyticsReadDb }));
vi.mock('@/lib/server/builder-fee', () => ({ readBuilderFee: mocks.readBuilderFee }));
vi.mock('@/lib/server/builder-analytics', () => ({ builderAnalytics: mocks.builderAnalytics }));
vi.mock('@/lib/server/kol-attribution', () => ({
  createKolCampaign: vi.fn(), isKolPeriod: () => true, kolAttributionReady: () => true,
  kolReceiptMappingHealth: mocks.kolReceiptMappingHealth, listKolCampaigns: mocks.listKolCampaigns,
  listKolCreatorAnalytics: mocks.listKolCreatorAnalytics, listKolCreators: mocks.listKolCreators,
}));

import { GET } from './route';

beforeEach(() => {
  mocks.gateAdmin.mockReset();
  mocks.rewardsDb.mockReset();
  mocks.builderAnalyticsReadDb.mockReset();
  mocks.readBuilderFee.mockReset();
  mocks.builderAnalytics.mockReset();
  mocks.kolReceiptMappingHealth.mockReset();
  mocks.listKolCampaigns.mockReset();
  mocks.listKolCreatorAnalytics.mockReset();
  mocks.listKolCreators.mockReset();
  mocks.gateAdmin.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'forbidden' }, { status: 403 }) });
});

describe('KOL campaign analytics authorization', () => {
  it('requires an operator before loading campaign analytics', async () => {
    const request = new NextRequest('https://perpsx.example/api/admin/kol-campaigns');
    const response = await GET(request);
    expect(response.status).toBe(403);
    expect(mocks.gateAdmin).toHaveBeenCalledWith(request, 'operator');
    expect(mocks.rewardsDb).not.toHaveBeenCalled();
  });

  it('keeps KOL funnel analytics available when the optional fee-status source fails', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://test.invalid/db');
    const window = { from: null, to: '2026-11-03T00:00:00.000Z', timezone: 'UTC', includesCurrentPartialDay: true };
    mocks.gateAdmin.mockResolvedValue({ ok: true, address: '0xoperator' });
    mocks.rewardsDb.mockResolvedValue({});
    mocks.readBuilderFee.mockRejectedValue(new Error('private provider details'));
    mocks.builderAnalyticsReadDb.mockRejectedValue(new Error('not configured'));
    mocks.listKolCampaigns.mockResolvedValue({ campaigns: [], total: 0, page: 1, pageSize: 25, period: '30d', window });
    mocks.listKolCreatorAnalytics.mockResolvedValue({ period: '30d', window, sources: {}, kols: [] });
    mocks.listKolCreators.mockResolvedValue([]);

    const request = new NextRequest('https://perpsx.example/api/admin/kol-campaigns');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.available).toBe(true);
    expect(body.receiptMetrics.available).toBe(false);
    expect(mocks.listKolCampaigns).toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('returns a sanitized diagnostic response when campaign database queries fail', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://test.invalid/db');
    mocks.gateAdmin.mockResolvedValue({ ok: true, address: '0xoperator' });
    mocks.rewardsDb.mockRejectedValue(Object.assign(new Error('do not expose this'), { code: '08006' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const request = new NextRequest('https://perpsx.example/api/admin/kol-campaigns');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({ error: 'kol_analytics_temporarily_unavailable', stage: 'rewards_database' });
    expect(JSON.stringify(body)).not.toContain('do not expose this');
    expect(log).toHaveBeenCalledWith('[admin kol analytics]', expect.objectContaining({ stage: 'rewards_database', sqlState: '08006' }));
    log.mockRestore();
    vi.unstubAllEnvs();
  });
});
