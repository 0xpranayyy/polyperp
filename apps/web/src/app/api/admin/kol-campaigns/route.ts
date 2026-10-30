import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { audit } from '@/lib/server/admin/controls';
import { noStore, readJson } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { RewardsError } from '@/lib/server/rewards/service';
import { builderAnalytics } from '@/lib/server/builder-analytics';
import { readBuilderFee } from '@/lib/server/builder-fee';
import { createKolCampaign, isKolPeriod, kolAttributionReady, kolReceiptMappingHealth, listKolCampaigns, listKolCreators, type KolCreateInput, type KolPeriod } from '@/lib/server/kol-attribution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  const params = req.nextUrl.searchParams;
  const page = Math.max(1, Math.min(10_000, Number(params.get('page')) || 1));
  const pageSize = Math.max(1, Math.min(50, Number(params.get('pageSize')) || 25));
  const candidatePeriod = params.get('period');
  const period: KolPeriod = isKolPeriod(candidatePeriod) ? candidatePeriod : '30d';
  const search = (params.get('q') ?? '').trim().slice(0, 80);
  const db = await rewardsDb();
  const fee = await readBuilderFee();
  const [analytics, mappingHealth] = await Promise.all([
    builderAnalytics(db, '7d', Date.now(), fee.active !== null), kolReceiptMappingHealth(db),
  ]);
  const receiptMetricsAvailable = analytics.receiptMetricsAvailable && mappingHealth.available;
  return NextResponse.json({ available: true, trackingReady: kolAttributionReady(),
    receiptMetrics: { available: receiptMetricsAvailable, syncedAt: mappingHealth.syncedAt, coverageFrom: mappingHealth.receiptCoverageFrom,
      reason: receiptMetricsAvailable ? null : analytics.receiptUnavailableReason ?? mappingHealth.reason },
    ...await listKolCampaigns(db, { page, pageSize, search, period, receiptMetricsAvailable }), creators: await listKolCreators(db) }, { headers: noStore });
}

export async function POST(req: NextRequest) {
  const gate = await gateAdmin(req, 'operator');
  if (!gate.ok) return gate.response;
  try {
    const db = await rewardsDb();
    const result = await createKolCampaign(db, await readJson(req) as unknown as KolCreateInput, gate.address);
    await audit(db, gate.address, 'kol_campaign_created', { ...result });
    return NextResponse.json(result, { status: 201, headers: noStore });
  } catch (e) {
    if (e instanceof RewardsError) return NextResponse.json({ error: e.code }, { status: e.status, headers: noStore });
    if ((e as { code?: string })?.code === '23505') return NextResponse.json({ error: 'slug_or_code_in_use' }, { status: 409, headers: noStore });
    console.error('[admin kol create]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: noStore });
  }
}
