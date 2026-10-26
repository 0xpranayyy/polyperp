import { NextResponse, type NextRequest } from 'next/server';
import { noStore } from '@/lib/server/rewards/http';
import { rewardsDb } from '@/lib/server/rewards/postgres';
import { dbStats } from '@/lib/server/admin/summary';
import { gateAdmin } from '@/lib/server/admin/auth';
import { growthMetrics } from '@/lib/server/admin/metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Database analytics are loaded only when an operator opens Rewards. */
export async function GET(req: NextRequest) {
  const gate = await gateAdmin(req);
  if (!gate.ok) return gate.response;
  if (!process.env.DATABASE_URL?.trim()) return NextResponse.json({ db: null, growth: null }, { headers: noStore });

  try {
    const db = await rewardsDb();
    const [stats, growth] = await Promise.all([dbStats(db), growthMetrics(db)]);
    return NextResponse.json({ db: stats, growth }, { headers: noStore });
  } catch {
    return NextResponse.json({ db: null, growth: null, error: 'metrics_unavailable' }, { status: 503, headers: noStore });
  }
}
