import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { builderAnalytics } from '@/lib/server/builder-analytics';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { isKolPeriod, kolReceiptMappingHealth, listKolCampaignUsers } from '@/lib/server/kol-attribution';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';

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
    const [analytics, mappingHealth] = await Promise.all([
      builderAnalytics(db, '7d', Date.now(), fee.active !== null), kolReceiptMappingHealth(db),
    ]);
    const receiptMetricsAvailable = analytics.receiptMetricsAvailable && mappingHealth.available;
    const result = await listKolCampaignUsers(db, id, period, receiptMetricsAvailable);
    return NextResponse.json({ available: true, receiptMetrics: {
      available: receiptMetricsAvailable,
      syncedAt: mappingHealth.syncedAt,
      coverageFrom: mappingHealth.receiptCoverageFrom,
      reason: receiptMetricsAvailable ? null : analytics.receiptUnavailableReason ?? mappingHealth.reason,
    }, ...result }, { headers: noStore });
  } catch (error) {
    console.error('[admin kol users]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'kol_analytics_unavailable' }, { status: 503, headers: noStore });
  }
}
