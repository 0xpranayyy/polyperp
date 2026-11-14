import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { builderAnalytics } from '@/lib/server/builder-analytics';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { isKolPeriod, kolReceiptMappingHealth, listKolCampaignUsers } from '@/lib/server/kol-attribution';
import { noStore } from '@/lib/server/rewards/http';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ error: 'campaign_not_found' }, { status: 404, headers: noStore });
  try {
    const periodParam = req.nextUrl.searchParams.get('period');
    const period = isKolPeriod(periodParam) ? periodParam : '30d';
    const db = await rewardsDb();
    const fee = await readBuilderFee();
    let receiptDb: Awaited<ReturnType<typeof builderAnalyticsReadDb>> | undefined;
    let analytics: Awaited<ReturnType<typeof builderAnalytics>> | null = null;
    let mappingHealth: Awaited<ReturnType<typeof kolReceiptMappingHealth>> = { available: false, syncedAt: null, receiptCoverageFrom: null, reason: 'Dedicated builder analytics read access is not configured.' };
    try { receiptDb = await builderAnalyticsReadDb(); analytics = await builderAnalytics(receiptDb, '7d', Date.now(), fee.active !== null); mappingHealth = await kolReceiptMappingHealth(receiptDb); } catch { /* Keep referred-account funnel records visible without receipt storage. */ }
    const receiptMetricsAvailable = Boolean(analytics?.receiptMetricsAvailable && mappingHealth.available);
    const page = Math.min(10_000, Math.max(1, Number(req.nextUrl.searchParams.get('page')) || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('pageSize')) || 50));
    const search = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
    const result = await listKolCampaignUsers(db, id, period, receiptMetricsAvailable, { page, pageSize, search }, receiptDb);
    const window = result.window;
    return NextResponse.json({ available: true, metricCatalog: {
      rewardsAttribution: { definition: 'Immutable first-touch KOL attribution for a Rewards wallet.', source: 'kol_attributions', verificationStatus: 'database_first_touch_record', window },
      rewardsJoin: { definition: 'Rewards account joined for the referred wallet.', source: 'rewards_accounts', verificationStatus: 'database_join_record', window },
      authenticatedAccounts: { definition: 'New authenticated PerpsX accounts with an eligible signed KOL first-touch link, recorded on first account creation after this metric was introduced.', source: 'kol_registrations', verificationStatus: 'first_party_account_registration', reason: 'Does not count Polymarket account creation and has no historical backfill.', window },
      browserReportedOrders: { definition: 'Client-reported order events; not exchange-verified executions.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window },
      browserReportedFills: { definition: 'Client-reported fill events; not exchange-verified executions.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window },
      browserReportedVolume: { definition: 'Client-reported notional; not an authoritative financial total.', source: 'activity_events:browser_reported', verificationStatus: 'unverified', window },
      builderReceiptFills: { definition: 'Deduplicated matched Polymarket builder earning receipts only.', source: receiptMetricsAvailable ? 'perps_builder_earnings' : null, verificationStatus: receiptMetricsAvailable ? 'polymarket_builder_attributed_only' : 'unavailable', window, coverageFrom: mappingHealth.receiptCoverageFrom, freshness: { asOf: mappingHealth.syncedAt, status: receiptMetricsAvailable ? 'fresh' : 'stale_or_unavailable' } },
      builderReceiptNotional: { definition: 'Sum of notional on deduplicated matched Polymarket builder earning receipts only.', source: receiptMetricsAvailable ? 'perps_builder_earnings' : null, verificationStatus: receiptMetricsAvailable ? 'polymarket_builder_attributed_only' : 'unavailable', window, coverageFrom: mappingHealth.receiptCoverageFrom, freshness: { asOf: mappingHealth.syncedAt, status: receiptMetricsAvailable ? 'fresh' : 'stale_or_unavailable' } },
      deposits: { definition: 'Confirmed deposits for this referred account.', source: null, verificationStatus: 'unavailable', window },
      withdrawals: { definition: 'Confirmed withdrawals for this referred account.', source: null, verificationStatus: 'unavailable', window },
    }, receiptMetrics: {
      available: receiptMetricsAvailable,
      syncedAt: mappingHealth.syncedAt,
      coverageFrom: mappingHealth.receiptCoverageFrom,
      reason: receiptMetricsAvailable ? null : analytics?.receiptUnavailableReason ?? mappingHealth.reason,
    }, ...result }, { headers: noStore });
  } catch (error) {
    console.error('[admin kol users]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'kol_analytics_unavailable' }, { status: 503, headers: noStore });
  }
}
