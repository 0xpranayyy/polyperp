import { NextResponse, type NextRequest } from 'next/server';
import { gateAdmin } from '@/lib/server/admin/auth';
import { builderAnalytics, parseBuilderAnalyticsPeriod } from '@/lib/server/builder-analytics';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Builder receipt analytics are private team data and remain behind the existing admin wallet gate. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ available: false }, { headers: noStore });
  const period = parseBuilderAnalyticsPeriod(req.nextUrl.searchParams.get('period'));
  return NextResponse.json(await builderAnalytics(await rewardsDb(), period), { headers: noStore });
}
