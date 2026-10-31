import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { builderAnalytics, parseBuilderAnalyticsPeriod } from '@/lib/server/builder-analytics';
import { noStore } from '@/lib/server/rewards/http';
import { builderAnalyticsReadDb } from '@/lib/server/rewards/postgres';
import { readBuilderFee } from '@/lib/server/builder-fee';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Builder receipt analytics are private team data and remain behind the existing admin wallet gate. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.BUILDER_ANALYTICS_READONLY_DATABASE_URL?.trim()) return NextResponse.json({
    available: false,
    reason: 'builder_analytics_database_not_configured',
    expectedBuilderAddress: process.env.PERPS_BUILDER_ADDRESS?.trim() || null,
  }, { headers: noStore });
  const period = parseBuilderAnalyticsPeriod(req.nextUrl.searchParams.get('period'));
  const [db, builderFee] = await Promise.all([builderAnalyticsReadDb(), readBuilderFee()]);
  const analytics = await builderAnalytics(db, period, Date.now(), builderFee.active !== null);
  return NextResponse.json({
    ...analytics,
    // Public account identifier only; never expose worker credentials here.
    expectedBuilderAddress: process.env.PERPS_BUILDER_ADDRESS?.trim() || null,
  }, { headers: noStore });
}
