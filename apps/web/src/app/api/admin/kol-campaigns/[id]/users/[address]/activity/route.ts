import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { builderAnalytics } from '@/lib/server/builder-analytics';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { isKolPeriod, kolReceiptMappingHealth, listKolUserActivity } from '@/lib/server/kol-attribution';
import { noStore } from '@/lib/server/rewards/http';
import { builderAnalyticsReadDb, rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; address: string }> }) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  const params = await ctx.params;
  const campaignId = Number(params.id);
  const address = params.address.toLowerCase();
  if (!Number.isSafeInteger(campaignId) || campaignId < 1 || !/^0x[0-9a-f]{40}$/.test(address)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  }
  try {
    const periodParam = req.nextUrl.searchParams.get('period');
    const period = isKolPeriod(periodParam) ? periodParam : '30d';
    const db = await rewardsDb();
    const fee = await readBuilderFee();
    let receiptDb: Awaited<ReturnType<typeof builderAnalyticsReadDb>> | undefined;
    let analytics: Awaited<ReturnType<typeof builderAnalytics>> | null = null;
    let mappingHealth: Awaited<ReturnType<typeof kolReceiptMappingHealth>> = { available: false, syncedAt: null, receiptCoverageFrom: null, reason: 'Dedicated builder analytics read access is not configured.' };
    try { receiptDb = await builderAnalyticsReadDb(); analytics = await builderAnalytics(receiptDb, '7d', Date.now(), fee.active !== null); mappingHealth = await kolReceiptMappingHealth(receiptDb); } catch { /* The operator can still inspect reported activity. */ }
    const receiptMetricsAvailable = Boolean(analytics?.receiptMetricsAvailable && mappingHealth.available);
    const activity = await listKolUserActivity(db, campaignId, address, period, receiptMetricsAvailable, Date.now(), receiptDb);
    if (!activity) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
    return NextResponse.json({ available: true, receiptMetrics: { available: receiptMetricsAvailable,
      syncedAt: mappingHealth.syncedAt, coverageFrom: mappingHealth.receiptCoverageFrom,
      reason: receiptMetricsAvailable ? null : analytics?.receiptUnavailableReason ?? mappingHealth.reason }, ...activity }, { headers: noStore });
  } catch (error) {
    console.error('[admin kol user activity]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'kol_analytics_unavailable' }, { status: 503, headers: noStore });
  }
}
