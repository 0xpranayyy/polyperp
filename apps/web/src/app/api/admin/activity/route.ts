import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { gateAdmin } from '@/lib/server/admin/auth';
import { activityOverview, PERIODS, type Period } from '@/lib/server/activity/metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** PerpsX activity for the team dashboard: KPIs vs the previous period, series, funnel, retention, feed. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  const p = req.nextUrl.searchParams.get('period');
  const period: Period = p && p in PERIODS ? (p as Period) : '7d';
  return NextResponse.json({ available: true, ...(await activityOverview(await rewardsDb(), period)) }, { headers: noStore });
}
